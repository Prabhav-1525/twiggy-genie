import assert from "node:assert/strict";
const base = process.env.BASE_URL || "http://127.0.0.1:3000";
const profile = {
  city: "Bengaluru",
  diet: "veg",
  allergens: ["peanut"],
  budget: 500,
};
const auth = await fetch(base + "/api/eval/token", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(profile),
});
assert(auth.ok);
const headers = {
  Authorization: "Bearer " + (await auth.json()).token,
  "Content-Type": "application/json",
};
async function say(message: string) {
  const response = await fetch(base + "/api/chat", {
    method: "POST",
    headers,
    body: JSON.stringify({ message }),
  });
  assert(response.ok);
  const events = (await response.text())
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  console.log(
    message,
    events.find((e) => e.planner)?.planner || "rules",
    events.find((e) => e.reason)?.reason || "",
    events.map((e) => e.tool).filter(Boolean),
    events.at(-1).text,
  );
  return events;
}
const events = await say("Bhai ek masala dosa dikhao, peanuts nahi chahiye");
assert(
  events
    .at(-1)
    .options?.every(
      (d: any) =>
        /masala dosa/i.test(d.name) &&
        d.veg_type === "veg" &&
        !d.allergens.includes("peanut"),
    ),
);
assert((await say("first")).at(-1).confirm);
assert((await say("make it two")).at(-1).confirm);
const cart = await (await fetch(base + "/api/cart", { headers })).json();
assert.equal(cart.items[0].quantity, 2);
assert.equal(
  (await (await fetch(base + "/api/orders", { headers })).json()).length,
  0,
);
await say("no");
assert.equal(
  (await (await fetch(base + "/api/orders", { headers })).json()).length,
  0,
);
console.log("Hinglish, diet, allergen, quantity and refusal passed");
export {};
