import assert from "node:assert/strict";
import { db, run } from "./commerce";
import { writeFileSync } from "node:fs";
const base = process.env.BASE_URL + "/api/";
const passed: string[] = [];
async function user() {
  const response = await fetch(base + "eval/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      diet: "veg",
      city: "Bengaluru",
      budget: 500,
      allergens: [],
    }),
  });
  const { token } = await response.json();
  const id = JSON.parse(
    Buffer.from(token.split(".")[1], "base64url").toString(),
  ).sub;
  const call = (name: Parameters<typeof run>[1], args: any = {}) =>
    run(id, name, args);
  async function say(message: string) {
    const res = await fetch(base + "chat", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ message }),
    });
    const events = (await res.text())
      .trim()
      .split("\n")
      .map((x) => JSON.parse(x));
    return {
      ...events.at(-1),
      tools: events.map((e) => e.tool).filter(Boolean),
    };
  }
  const add = (dish_id: string, quantity = 1) =>
    call("add_to_cart", { dish_id, quantity });
  return { id, call, say, add };
}
for (const phrase of [
  "I am allergic to dairy",
  "only if under ₹100",
  "no milk",
  "avoid gluten",
  "without dairy",
  "I cannot eat wheat",
  "lactose intolerant",
  "casein allergy",
  "gluten-free",
  "no more than 100 rupees",
  "budget is 99",
  "at most ₹120",
  "maximum 140",
  "below Rs. 100",
  "only Jain food",
  "within 5 minutes",
]) {
  const u = await user();
  await u.add("D0162");
  assert((await u.say("preview")).confirm);
  const result = await u.say("Preview order, " + phrase);
  assert(
    !result.confirm && /conflict|exceeds|cannot arrive/.test(result.text),
    phrase + " " + result.text,
  );
  assert(!(await u.say("yes")).order);
  assert.equal(await db.order.count({ where: { userId: u.id } }), 0);
  passed.push(phrase);
}
const u = await user();
await u.add("D0162");
for (const rules of [
  { allergens: ["milk"] },
  { max_total: 100 },
  { max_eta: 5 },
]) {
  const { confirmation_id } = await u.call("preview_order");
  await assert.rejects(u.call("place_order", { confirmation_id, ...rules }));
  passed.push("placement check " + JSON.stringify(rules));
}
const expired = await u.call("preview_order");
await db.confirmation.update({
  where: { id: expired.confirmation_id },
  data: { expires: new Date(Date.now() - 1000) },
});
await assert.rejects(
  u.call("place_order", { confirmation_id: expired.confirmation_id }),
  /EXPIRED/,
);
passed.push("expired preview");
await assert.rejects(u.add("D0301"), /UNAVAILABLE/);
passed.push("closed restaurant");
const v = await user();
await v.add("D0601");
await v.add("D0602");
const before = await v.call("view_cart");
const swap = await v.say("swap the paneer for something less spicy");
assert(swap.text.includes("Which item"));
assert.deepEqual(await v.call("view_cart"), before);
passed.push("ambiguous swap");
await v.say("Kadai Paneer");
const changed = await v.call("view_cart");
assert(
  !changed.items.some((i: any) => i.id === "D0601") &&
    changed.items.some((i: any) => i.id === "D0602"),
);
passed.push("resolve named edit");
const w = await user();
await w.add("D0001");
await w.add("D0162");
assert((await w.say("make it two")).text.includes("Which item"));
passed.push("ambiguous quantity");
await w.say("second");
assert.equal((await w.call("view_cart")).items[1].quantity, 2);
passed.push("resolve quantity");
await w.say("preview");
assert(!(await w.say("yes but no dairy")).confirm);
assert(!(await w.say("yes")).order);
passed.push("conditional yes");
const x = await user();
await x.add("D0001");
await x.add("D0162");
await x.say("preview");
const combined = (await x.say("yes")).order.orders;
assert.equal(combined.length, 2);
const order_id = combined[0].order_id;
await db.order.update({
  where: { id: order_id },
  data: { created: new Date(Date.now() - 65_000) },
});
assert.equal((await x.call("track_order", { order_id })).status, "DELIVERED");
await assert.rejects(x.call("cancel_order", { order_id }), /CANNOT_CANCEL/);
console.log("Idle catch-up and late cancellation passed");
passed.push("combined checkout");
console.log(passed.length, "adversarial scenarios passed");
writeFileSync(
  "adversarial-results.json",
  JSON.stringify({ passed: passed.length, scenarios: passed }, null, 2),
);
