import { generateText, tool } from "ai";
import { google } from "@ai-sdk/google";
import { z } from "zod";
import { connect } from "./client";
import { db, norm, decline } from "./commerce";
const sessions = new Map<string, any>();
setInterval(() => {
  for (const [id, s] of sessions)
    if (Date.now() - s.active > 3600000) sessions.delete(id);
}, 60000);
const intent = z.object({
  query: z
    .string()
    .describe(
      "Short singular dish or cuisine keywords only, empty for generic",
    ),
  quantity: z.number().int().min(1).max(100),
  max_price: z.number().nullable(),
  max_eta: z.number().nullable(),
  min_spice: z.number().nullable(),
  action: z.enum([
    "browse",
    "order",
    "clarify",
    "swap",
    "set",
    "preview",
    "track",
    "cancel",
  ]),
});
// Cache only text-derived intent. Profiles, tool results and approvals stay per user.
type Plan = z.infer<typeof intent>;
const plans = new Map<string, { value: Plan; expires: number }>();
let pauseUntil = 0;
const modelName = "gemini-3.1-flash-lite";
export async function planRequest(message: string, emit: (data: any) => void) {
  const cached = plans.get(message);
  if (cached && cached.expires > Date.now()) {
    emit({ planner: "cached" });
    return cached.value;
  }
  if (process.env.GEMINI_MODEL && process.env.GEMINI_MODEL !== modelName) {
    emit({ planner: "fallback", reason: "model_config" });
    return;
  }
  if (Date.now() < pauseUntil) {
    emit({ planner: "fallback", reason: "cooldown" });
    return;
  }
  pauseUntil = Date.now() + 6100;
  try {
    const result = await generateText({
      model: google(modelName),
      maxRetries: 0,
      abortSignal: AbortSignal.timeout(18000),
      maxOutputTokens: 512,
      tools: {
        plan: tool({
          description: "Extract a food request for catalogue search.",
          inputSchema: intent,
        }),
      },
      toolChoice: { type: "tool", toolName: "plan" },
      system:
        "Use plan once. Translate Hinglish to English search terms. Only put an explicit dish or cuisine in query. Leave query empty for generic meals, spice, Jain, allergy or vegetarian requests. Return null for unspecified limits. Quantity defaults to 1. Interpret spicy as 4. Do not substitute vegan for vegetarian or use dietary labels in query. Budget is for the whole order in rupees. Browse unless an order or cart edit is requested. Clarify a vague request with no useful criteria. Never infer consent or invoke payment.",
      prompt: message,
    });
    const parsed = intent.safeParse(result.toolCalls[0]?.input);
    if (!parsed.success) {
      emit({
        planner: "fallback",
        reason: "invalid_plan",
        usage: result.usage,
      });
      return;
    }
    if (plans.size >= 128) plans.delete(plans.keys().next().value!);
    plans.set(message, { value: parsed.data, expires: Date.now() + 900000 });
    emit({ planner: "gemini", usage: result.usage });
    return parsed.data;
  } catch (error: any) {
    const code = Number(error?.statusCode) || 0;
    pauseUntil = Date.now() + (code === 429 ? 900000 : 60000);
    emit({
      planner: "fallback",
      reason: code === 429 ? "quota" : code ? "http_" + code : "unavailable",
    });
  }
}
// Profile and message restrictions are applied by the commerce layer.
export function dishKeywords(raw: string, message = "") {
  // Dairy-free vegetarian is not evidence of a vegan request.
  if (!/\bvegan\b/i.test(message)) raw = raw.replace(/\bvegan\b/gi, " ");
  return raw
    .toLowerCase()
    .replace(
      /\b(?:no|without|avoid|allergic to)\s+(?:peanuts?|tree nuts?|gluten|dairy|milk|soy|eggs?|shellfish)\b/g,
      " ",
    )
    .replace(
      /\b(?:peanuts?|tree nuts?|gluten|dairy|milk|soy|egg|shellfish)[ -]free\b/g,
      " ",
    )
    .replace(
      /\b(?:vegetarian|jain(?:[ -]friendly)?|spicy|light|mild|lunch|dinner|breakfast|meal|food|something|dish|dishes|friendly|options?)\b/g,
      " ",
    )
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(?:veg|non-veg|eggetarian|none|null)$/, "");
}
function parse(t: string) {
  const query =
    t.match(
      /spice house \d+|paneer biryan(?:i|is)|chicken biryani|egg fried rice|prawn curry|masala dosa|south indian|north indian|street food|chinese|dessert|paneer|prawn|chicken|biryani|pizza|burger|dosa|salad|healthy|idli|dal|thali|noodles|rice|chaat|samosa|ice cream|fish|mutton|paratha|fruit custard|gulab jamun|rasmalai|brownie/,
    )?.[0] || "";
  const price = t.match(
    /(?:under|below|budget(?: of)?|within|max|₹|rs\.?)\s*₹?\s*(\d+)|(\d+)\s*(?:ke andar|rupees)/,
  );
  const qty = t.match(
    /(?:order|add|get|make it|for|set to)\s+(\d+|two|three|one|do|ek|teen)\b/,
  )?.[1];
  return {
    query: query.replace("biryanis", "biryani"),
    quantity:
      Number(qty) ||
      ({ two: 2, three: 3, do: 2, ek: 1, teen: 3 } as any)[qty!] ||
      1,
    max_price: Number(price?.[1] || price?.[2]) || undefined,
    max_eta: Number(t.match(/(\d+)\s*min/)?.[1]) || undefined,
    min_spice: /spicy|teekha|tikha/.test(t) ? 4 : undefined,
    action: /^track/.test(t)
      ? "track"
      : /^cancel order/.test(t)
        ? "cancel"
        : /preview|checkout|check out/.test(t)
          ? "preview"
          : /swap|replace|less spicy/.test(t)
            ? "swap"
            : /make it|set to/.test(t)
              ? "set"
              : /order|add|please|get me|i want|mangwa/.test(t)
                ? "order"
                : "browse",
  };
}
export async function chat(
  uid: string,
  auth: string,
  port: number,
  message: string,
  emit: (d: any) => void,
) {
  const t = message
    .toLowerCase()
    .trim()
    .replace(/[.!]+$/, "");
  const s = sessions.get(uid) || { options: [], allergens: [] };
  s.active = Date.now();
  sessions.set(uid, s);
  const { client, call } = await connect("http://127.0.0.1:" + port, auth);
  const invoke = async (name: string, args: any = {}) => {
    const start = Date.now();
    const v = await call(name, args);
    emit({ tool: name, ms: Date.now() - start });
    return v;
  };
  const say = (text: string, extra: any = {}) => emit({ text, ...extra });
  const preview = async () => {
    const p = await invoke("preview_order");
    if (s.limit && p.total > s.limit)
      return say(
        "This exceeds your ₹" + s.limit + " limit. Which item should I change?",
      );
    if (
      p.items.some(
        (d: any) =>
          d.allergens.some((a: string) => s.allergens.includes(a)) ||
          (s.diet && d.veg_type !== "veg") ||
          (s.diet === "jain" && !d.jain_friendly),
      )
    )
      return say(
        "Your cart conflicts with the restrictions in this chat. Please remove the conflicting item.",
      );
    s.pending = p.confirmation_id;
    s.extra = false;
    if (s.undo?.snapshot !== JSON.stringify(p.items)) s.undo = null;
    const groups = [
      ...new Set<string>(p.items.map((i: any) => i.restaurant_id)),
    ].map((id) => {
      const items = p.items.filter((i: any) => i.restaurant_id === id);
      return (
        items[0].restaurant +
        " • " +
        items.map((i: any) => i.quantity + " × " + i.name).join(", ") +
        " • ₹" +
        items.reduce((sum: number, i: any) => sum + i.quantity * i.price, 0) +
        " • " +
        Math.max(...items.map((i: any) => i.eta)) +
        " min"
      );
    });
    say(
      groups.join("\n") +
        "\nTotal ₹" +
        p.total +
        ". " +
        (p.above_budget ? "Above your saved budget. " : "") +
        (groups.length > 1
          ? "Place all " + groups.length + " orders together?"
          : "Place this order?") +
        (s.undo ? " Declining will undo the last addition." : ""),

      { confirm: true },
    );
  };
  try {
    if (/^(yes|yes,? confirm|confirm|haan|ha|ok|place it)$/.test(t)) {
      if (!s.pending) return say("Which meal would you like to preview first?");
      const r = await invoke("place_order", {
        confirmation_id: s.pending,
        confirm_budget: !!s.extra,
        confirm_high_value: !!s.extra,
      });
      if (r.requires_reconfirmation) {
        s.extra = true;
        return say(
          "₹" +
            r.total +
            " exceeds " +
            (r.high_value ? "₹2,000" : "your usual budget") +
            ". Confirm this amount once more?",
          { confirm: true },
        );
      }
      s.pending = null;
      s.limit = undefined;
      s.options = [];
      s.menu = [];
      s.undo = null;
      return say(
        r.orders.length > 1
          ? r.orders.length + " orders placed. Track each delivery below."
          : "Order placed. I’ll keep you updated.",
        { order: r },
      );
    }
    const pending = s.pending;
    s.pending = null;
    if (/^(no|no thanks|cancel|stop|nahi)$/.test(t)) {
      const undone = pending && (await decline(uid, pending, s.undo));
      const undo = s.undo;
      s.undo = null;
      return say(
        undone && undo
          ? "No order placed. I undid the last addition of " + undo.name + "."
          : "No order placed. Your cart is unchanged.",
      );
    }

    if (t === "new chat") {
      sessions.delete(uid);
      return say("What would you like to eat?");
    }
    let q: any = parse(t);
    const restaurant = t.match(/^show menu (r\d+)$/);
    const menuRequest =
      !!restaurant || t === "show menu" || t === "add more dishes";
    const selected = t.match(/^add dish (d\d+)$/i);
    const pick = t.match(
      /^(?:add |choose |the |order )?(first|second|third|option \d+)(?: one)?$/,
    );
    if (
      process.env.GOOGLE_GENERATIVE_AI_API_KEY &&
      !menuRequest &&
      !selected &&
      !pick &&
      !/^(preview|track|cancel order|make it|swap|remove)/.test(t)
    ) {
      const v = await planRequest(message, emit);
      if (v)
        q = {
          ...v,
          action:
            v.action === "cancel" && !t.includes("cancel")
              ? "clarify"
              : v.action,
          query: q.query || dishKeywords(v.query, t),
          max_price: q.max_price ?? v.max_price,
          max_eta: q.max_eta ?? v.max_eta,
          min_spice: q.min_spice ?? v.min_spice,
        };
    }
    const current = await invoke("view_cart");
    const last = current.items.at(-1);
    if (q.action === "preview")
      return current.items.length
        ? await preview()
        : say("Your cart is empty. What would you like to add?");
    if (["track", "cancel"].includes(q.action) || /usual|reorder/.test(t)) {
      const o = await db.order.findFirst({
        where: { userId: uid, status: { not: "CANCELLED" } },
        orderBy: { created: "desc" },
      });
      if (!o) return say("No recent order found.");
      if (/usual|reorder/.test(t)) {
        q.query = (o.summary as any).items[0].name.split(" (")[0];
        q.action = "browse";
      } else {
        if (
          q.action === "cancel" &&
          (await db.order.count({
            where: { userId: uid, status: { in: ["PLACED", "ACCEPTED"] } },
          })) > 1
        )
          return say(
            "Which delivery should I cancel? Use Cancel order next to the restaurant.",
          );
        const order = await invoke(
          q.action === "track" ? "track_order" : "cancel_order",
          { order_id: o.id },
        );
        return say("Order " + order.status.toLowerCase().replaceAll("_", " "), {
          order,
        });
      }
    }
    if (/something nice|^food$|^hello|^hi$/.test(t) || q.action === "clarify")
      return say("Would you prefer a full meal, a snack or dessert?");
    const allergies =
      t.match(/tree nuts?|peanuts?|dairy|milk|gluten|soy|shellfish|egg\b/g) ||
      [];
    if (/no |without|allerg|free|nahi|avoid/.test(t))
      s.allergens = [...new Set([...s.allergens, ...allergies.map(norm)])];
    if (/jain/.test(t)) s.diet = "jain";
    else if (
      /\bveg(etarian)?\b/.test(t) &&
      !t.includes("non") &&
      s.diet !== "jain"
    )
      s.diet = "veg";
    if (q.max_price) s.limit = q.max_price;
    if (q.max_eta) s.eta = q.max_eta;
    const rules = { diet: s.diet, allergens: s.allergens, max_total: s.limit };
    if (menuRequest) {
      if (!last) return say("Choose a dish first to browse its restaurant.");
      const { restaurants } = await invoke("search_restaurants", {
        diet: s.diet,
        allergens: s.allergens,
        max_eta: s.eta,
      });
      const restaurant_id = restaurant?.[1].toUpperCase() || last.restaurant_id;
      const { dishes } = await invoke("get_menu", {
        restaurant_id,

        diet: s.diet,
        allergens: s.allergens,
        max_eta: s.eta,
      });
      s.menu = dishes;
      return emit({
        menu: dishes,
        limit: s.limit,
        restaurant_id,
        restaurants: restaurants.map(({ id, name, cuisine }: any) => ({
          id,
          name,
          cuisine,
        })),
      });
    }
    if (selected) {
      const id = selected[1].toUpperCase();
      const dish = [...s.options, ...(s.menu || [])].find((d) => d.id === id);
      if (!dish) return say("Please refresh your recommendations.");

      if (s.limit && current.total + dish.price > s.limit)
        return say(
          "That would exceed your ₹" +
            s.limit +
            " limit. Choose a cheaper dish or tell me a new budget.",
        );
      const cart = await invoke("add_to_cart", {
        ...rules,
        dish_id: id,
        quantity: 1,
      });
      s.undo = {
        id,
        quantity: current.items.find((i: any) => i.id === id)?.quantity || 0,
        name: dish.name,
        snapshot: JSON.stringify(cart.items),
      };
      return emit({ cart, limit: s.limit });
    }
    async function add(
      d: any,
      action = "add",
      quantity = 1,
      replace_id?: string,
    ) {
      const cart = await invoke("add_to_cart", {
        ...rules,
        dish_id: d.id,
        action,
        quantity,
        replace_id,
      });
      s.undo =
        action === "add"
          ? {
              id: d.id,
              quantity:
                current.items.find((i: any) => i.id === d.id)?.quantity || 0,
              name: d.name,
              snapshot: JSON.stringify(cart.items),
            }
          : null;
      return preview();
    }
    if (pick) {
      const index = ["first", "second", "third"].indexOf(pick[1]);
      const d =
        s.options[index < 0 ? Number(pick[1].split(" ")[1]) - 1 : index];
      return d ? await add(d) : say("Which dish should I add?");
    }
    if (q.action === "set" || /^remove/.test(t)) {
      if (!last) return say("Which item would you like to change?");
      const target = q.query
        ? current.items.find((d: any) => d.name.toLowerCase().includes(q.query))
        : current.items.length === 1
          ? last
          : null;
      if (!target) return say("Which cart item do you mean?");
      if (/^remove/.test(t)) {
        await invoke("add_to_cart", { dish_id: target.id, quantity: 0 });
        return say("Removed " + target.name + ".");
      }
      return await add(target, "set", q.quantity);
    }
    if (q.action === "swap") {
      if (!last) return say("Which item should I swap?");
      const target =
        current.items.find((d: any) =>
          t.includes(d.name.split(" ")[0].toLowerCase()),
        ) || last;
      const r = await invoke("get_menu", {
        restaurant_id: target.restaurant_id,
        ...rules,
        max_spice: target.spice_level - 1,
      });
      const alt = r.dishes[0];
      return alt
        ? await add(alt, "replace", target.quantity, target.id)
        : say("No milder match at this restaurant. Try another restaurant?");
    }
    const r = await invoke("search_restaurants", {
      ...rules,
      query: q.query,
      dish_only:
        !!q.query &&
        !/^(south indian|north indian|street food|chinese|desserts?|healthy|seafood|spice house \d+)$/i.test(
          q.query,
        ) &&
        !(/\bfrom\b/i.test(t) && !q.query.includes("biryani")),
      max_price: s.limit ? Math.floor(s.limit / q.quantity) : undefined,
      max_eta: s.eta ?? undefined,
      min_spice: q.min_spice ?? undefined,
    });
    const options = r.restaurants

      .flatMap((x: any) =>
        x.dishes.map((d: any) => ({ ...d, restaurant: x.name })),
      )
      .sort((a: any, b: any) => b.rating - a.rating || a.eta - b.eta);
    s.options = options.slice(0, 3);
    if (!options.length)
      return say(
        "No matching dish is available within your restrictions" +
          (q.query ? " for “" + q.query + "” in your city" : "") +
          ". Would you like a different dish?",
      );
    if (q.action === "order" || q.quantity > 1)
      return await add(options[0], "add", q.quantity);
    say(
      /dikhao|kuch|andar/.test(t)
        ? "Yeh options kaise hain?"
        : "Here are my picks for you.",
      { options: s.options },
    );
  } finally {
    await client.close();
  }
}
