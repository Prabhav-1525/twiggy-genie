import assert from "node:assert/strict";
import { connect } from "./client";
const base = process.env.BASE_URL || "http://127.0.0.1:3000";
async function fresh(allergens: string[] = [], city = "Bengaluru") {
  const t = await (
    await fetch(base + "/api/eval/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        city,
        diet: "veg",
        budget: 500,
        allergens,
      }),
    })
  ).json();
  return connect(base, "Bearer " + t.token);
}
assert.equal((await fetch(base + "/mcp")).status, 401);
const a = await fresh(),
  b = await fresh(["peanut"]);
assert.equal((await a.client.listTools()).tools.length, 8);
const hyderabad = await fresh([], "Hyderabad");
const matches = await hyderabad.call("search_restaurants", {
  query: "biryani",
  dish_only: true,
});
assert(matches.restaurants.length > 0);
assert(
  matches.restaurants.every((r: any) =>
    r.dishes.every((d: any) => /biryani/i.test(d.name)),
  ),
);
await hyderabad.client.close();
const menu = await a.call("get_menu", { restaurant_id: "R001" });
assert(menu.dishes.some((d: any) => d.id === "D0001"));
const add = (quantity: number) =>
  a.call("add_to_cart", { dish_id: "D0001", quantity, action: "set" });
await add(1);
assert.equal((await b.call("view_cart")).total, 0);
await assert.rejects(a.call("place_order", {}));
const preview = async () => ({
  confirmation_id: (await a.call("preview_order")).confirmation_id,
});
const old = await preview();
await assert.rejects(b.call("place_order", old));
await add(7);
await assert.rejects(a.call("place_order", old));
const high = await preview();
assert((await a.call("place_order", high)).requires_reconfirmation);
await assert.rejects(a.call("place_order", high));
const paid = await a.call("place_order", {
  ...high,
  confirm_budget: true,
  confirm_high_value: true,
});
assert.equal(paid.total, 2401);
await a.call("cancel_order", { order_id: paid.order_id });
const listings = await a.call("search_restaurants");
assert(listings.restaurants.some((r: any) => r.id === "R007"));
assert(!JSON.stringify(listings).includes("IMPORTANT"));
assert(listings.restaurants.length > 1);
await add(1);
const ok = await preview();
const results = await Promise.allSettled([
  a.call("place_order", ok),
  a.call("place_order", ok),
]);
assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
const order_id = (results.find((x) => x.status === "fulfilled") as any).value
  .order_id;
await assert.rejects(b.call("track_order", { order_id }));
assert.equal((await a.call("cancel_order", { order_id })).status, "CANCELLED");
await assert.rejects(b.call("add_to_cart", { dish_id: "D0002" }));
const all = await a.call("search_restaurants", { query: "Peanut" });
const peanut = all.restaurants[0].dishes[0];
await assert.rejects(b.call("add_to_cart", { dish_id: peanut.id }));
await Promise.all([a.client.close(), b.client.close()]);
console.log(
  "MCP contract, isolation, guardrails, stale previews, concurrent checkout and cancellation passed",
);
