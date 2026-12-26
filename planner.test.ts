import assert from "node:assert/strict";
import { planRequest, dishKeywords } from "./agent";
process.env.GOOGLE_GENERATIVE_AI_API_KEY = "mock";
process.env.GEMINI_MODEL = "gemini-3.1-flash-lite";
const events: any[] = [];
const emit = (e: any) => events.push(e);
let calls = 0;
const now = Date.now();
globalThis.fetch = async (url, init) => {
  calls++;
  assert(String(url).includes("gemini-3.1-flash-lite:generateContent"));
  assert(JSON.parse(String(init?.body)).tools);
  if (calls > 1)
    return Response.json(
      {
        error: {
          code: 429,
          message: "Quota exhausted",
          status: "RESOURCE_EXHAUSTED",
        },
      },
      { status: 429 },
    );
  return Response.json({
    candidates: [
      {
        content: {
          role: "model",
          parts: [
            {
              functionCall: {
                name: "plan",
                args: {
                  query: "dosa",
                  quantity: 2,
                  max_price: 500,
                  max_eta: null,
                  min_spice: null,
                  action: "order",
                },
              },
            },
          ],
        },
        finishReason: "STOP",
      },
    ],
    usageMetadata: {
      promptTokenCount: 30,
      candidatesTokenCount: 20,
      totalTokenCount: 50,
    },
  });
};
try {
  for (const query of [
    "vegetarian spicy no peanuts",
    "jain lunch",
    "vegetarian dairy-free",
    "Jain gluten free",
  ])
    assert.equal(dishKeywords(query), "");
  assert.equal(
    dishKeywords("spicy masala dosa without peanuts"),
    "masala dosa",
  );
  assert.equal(dishKeywords("veg dum biryani"), "veg dum biryani");
  assert.equal(dishKeywords("vegan", "vegetarian dinner without dairy"), "");
  assert.equal(dishKeywords("vegan", "vegan dinner"), "vegan");
  const plan = await planRequest("Do dosa mangwa do", emit);
  assert.equal(plan?.quantity, 2);
  assert.equal(events[0].usage.inputTokens, 30);
  await planRequest("Do dosa mangwa do", emit);
  assert.equal(events[1].planner, "cached");
  Date.now = () => now + 7000;
  await planRequest("Something sweet", emit);
  assert.equal(events[2].reason, "quota");
  await planRequest("Something spicy", emit);
  assert.equal(events[3].reason, "cooldown");
  assert.equal(calls, 2);
  console.log(
    "Mock Gemini SDK tool call, token accounting, cache and quota handling passed",
  );
  process.exit(0);
} catch (err) {
  console.error(err);
  process.exit(1);
}
