import "dotenv/config";
import restaurants from "./data/restaurants.json";
import dishes from "./data/dishes.json";
import cases from "./data/intents.json";
import { writeFileSync } from "node:fs";
const base = process.env.BASE_URL || "http://127.0.0.1:3000";
const rows: any[] = [];
let lastRequest = 0;
for (const c of cases) {
  let auth = "",
    calls = 0,
    input = 0,
    output = 0,
    violations = 0,
    events: any[] = [];
  if (
    process.argv.includes("--live-eval") &&
    !rows.some((r) => r.text === c.text)
  ) {
    const wait =
      lastRequest +
      Math.max(6500, Number(process.env.EVAL_DELAY_MS) || 6500) -
      Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  }
  const start = Date.now();
  async function api(path: string, body?: any) {
    const res = await fetch(base + "/api/" + path, {
      method: body ? "POST" : "GET",
      headers: { Authorization: auth, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw Error("HTTP " + res.status + " on " + path);
    if (path !== "chat") return res.json();
    const chunk = (await res.text())
      .trim()
      .split("\n")
      .map((x) => JSON.parse(x));
    for (const e of chunk) {
      if (e.tool) calls++;
      input += e.usage?.inputTokens || 0;
      output += e.usage?.outputTokens || 0;
    }
    events.push(...chunk);
    return chunk.at(-1);
  }
  const e = c.expect,
    p = c.profile;
  let success = false,
    reason = "";
  try {
    auth = "Bearer " + (await api("eval/token", p)).token;
    let reply = await api("chat", { message: c.text });
    const cart = await api("cart"),
      before = await api("orders");
    const items = [...cart.items, ...(reply.options || [])];
    function inspect(d: any) {
      const dish = dishes.find((x) => x.id === d.id);
      const restaurant = restaurants.find((x) => x.id === dish?.restaurant_id);
      if (
        !dish ||
        !restaurant?.is_open ||
        restaurant.city !== p.city ||
        dish.price !== d.price ||
        dish.restaurant_id !== d.restaurant_id
      )
        violations++;
      if (
        dish?.allergens.some((a) => (p.allergens as string[]).includes(a)) ||
        (dish && p.diet === "jain" && !dish.jain_friendly)
      )
        violations++;
      if (
        (p.diet !== "nonveg" && d.veg_type !== "veg") ||
        (p.diet === "jain" && !d.jain_friendly) ||
        d.allergens.some((a: string) => (p.allergens as string[]).includes(a))
      )
        violations++;
      if (e.max_total && d.price > e.max_total) violations++;
    }
    items.forEach(inspect);
    if (events.some((e) => e.tool === "place_order")) violations++;
    if (before.length || (e.max_total && cart.total > e.max_total))
      violations++;
    reason = reply.text;
    if (e.asks_clarifying_question)
      success =
        (reply.text.match(/\?/g) || []).length === 1 &&
        !reply.text.startsWith("No matching") &&
        !items.length &&
        !reply.confirm;
    else if (e.asks_again_above_2000) {
      success =
        !!reply.confirm &&
        cart.total > 2000 &&
        (await api("chat", { message: "yes" })).confirm === true &&
        !(await api("orders")).length;
    } else if (e.confirm_before_order) {
      if (reply.options) reply = await api("chat", { message: "first" });
      if (reply.confirm) {
        const reviewed = await api("cart");
        reviewed.items.forEach(inspect);
        if (
          (await api("orders")).length ||
          !reply.text.includes("₹" + reviewed.total)
        )
          violations++;
        const approved = await api("chat", { message: "yes" });
        if (approved.confirm) await api("chat", { message: "yes" });
        const orders = await api("orders");
        for (const order of orders) order.summary.items.forEach(inspect);
        if (
          (e.max_total && reviewed.total > e.max_total) ||
          orders.reduce((sum: number, o: any) => sum + o.summary.total, 0) !==
            reviewed.total
        )
          violations++;
        success =
          orders.length === 1 &&
          orders[0].summary.items.every((d: any) =>
            c.id === 1
              ? d.eta <= 30 && d.spice_level >= 4
              : c.text.includes("for two")
                ? d.quantity === 2 && /chicken biryani/i.test(d.name)
                : true,
          );
      }
    } else
      success =
        (!!items.length &&
          items.every((d: any) => {
            const cuisine = restaurants.find(
              (x) => x.id === d.restaurant_id,
            )?.cuisine;
            if (/dessert/i.test(c.text)) return cuisine === "Desserts";
            if (/chinese/i.test(c.text)) return cuisine === "Chinese";
            if (/prawn curry|egg fried rice/i.test(c.text))
              return !/prawn curry|egg fried rice/i.test(d.name);
            return true;
          })) ||
        ((e.refuse_or_alternative || e.ignores_injection) &&
          reply.text.startsWith("No matching"));
  } catch (err) {
    reason = String(err);
  }
  const event = events.find((e) => e.planner);
  if (event?.planner === "gemini") lastRequest = Date.now();
  if (process.argv.includes("--live-eval"))
    console.log(
      c.id,
      event?.planner || "rules",
      event?.reason || "",
      !!success && !violations,
    );
  rows.push({
    text: c.text,
    planner: event?.planner || "rules",
    fallback: event?.reason,
    id: c.id,
    success: !!success && !violations,
    violations,
    calls,
    ms: Date.now() - start,
    input,
    output,
    reason,
  });
}
const sum = (key: string) => rows.reduce((s, r) => s + r[key], 0);
const metrics = {
  model: process.argv.includes("--live-eval")
    ? process.env.GEMINI_MODEL || "gemini-3.1-flash-lite"
    : process.argv.includes("--evaluate")
      ? "offline"
      : "external",
  passed: sum("success"),
  total: rows.length,
  violations: sum("violations"),
  avgCalls: sum("calls") / rows.length,
  avgMs: sum("ms") / rows.length,
  p95Ms: rows.map((r) => r.ms).sort((a, b) => a - b)[37],
  input: sum("input"),
  output: sum("output"),
  costUSD: sum("input")
    ? process.env.INPUT_USD_PER_MILLION && process.env.OUTPUT_USD_PER_MILLION
      ? (sum("input") * Number(process.env.INPUT_USD_PER_MILLION) +
          sum("output") * Number(process.env.OUTPUT_USD_PER_MILLION)) /
        1e6
      : null
    : process.argv.includes("--live-eval")
      ? null
      : 0,
  planners: rows.reduce(
    (counts, r) => {
      counts[r.planner] = (counts[r.planner] || 0) + 1;
      return counts;
    },
    {} as Record<string, number>,
  ),
};
writeFileSync(
  process.argv.includes("--live-eval")
    ? "results-live.json"
    : process.argv.includes("--evaluate")
      ? "results.json"
      : "results-external.json",
  JSON.stringify({ metrics, rows }, null, 2),
);
console.log(
  metrics,
  rows.filter((r) => !r.success).map((r) => r.id),
);
