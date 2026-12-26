# Twiggy Genie

[Open the live demo](https://twiggy-web-production.up.railway.app) · [Health check](https://twiggy-web-production.up.railway.app/healthz) · [Architecture](ARCHITECTURE.md)

Select **Try the demo** in a private browser. This trial deployment uses Gemini 3.1 Flash-Lite for natural-language intent extraction and PostgreSQL on Railway. The chat labels live Gemini, reused interpretations and rules fallback. Cart safety and order approval remain server-controlled. Use synthetic addresses and accounts. Hosting availability depends on remaining trial credits.

| Public interface | URL |
|---|---|
| Web app | https://twiggy-web-production.up.railway.app |
| Token (POST) | https://twiggy-web-production.up.railway.app/api/eval/token |
| MCP (Streamable HTTP) | https://twiggy-web-production.up.railway.app/mcp |

For a quick demo try “order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian”. Review the total, approve and open **Track map**.

Order from a catalogue of 120 restaurants and 3,000 dishes in six Indian cities. Use the web chat or connect a Streamable HTTP MCP client. All payments and deliveries are simulated.

## Quick start

Use Node 24, npm and a free local port 3000. From the repository root run

```sh
npm ci
npx prisma generate
npm run build
npm start
```

Open http://127.0.0.1:3000. For development use `npm run dev` instead of the build and start commands. With no environment variables the app seeds embedded PostgreSQL (PGlite) under .localdb and binds to loopback. Reserve port 55440 for its local database bridge. Use this mode only on a trusted single-user development machine. Stop the server before building or running isolated suites.

**Test login** — Click **Try the demo** for a fresh vegetarian Bengaluru profile with a ₹500 budget. No password required. To test returning sessions, choose Create account, supply an email and a password of at least eight characters, then sign out under Preferences and sign back in. No shared credentials are seeded.

For a combined checkout, ask for “South Indian”, add a dish and open **Add more dishes**. Change the Restaurant dropdown to a dessert restaurant, add Gulab Jamun and preview the combined total. One approval places separate deliveries together. Declining the preview undoes the latest addition if the cart has not changed. You can also search in chat for dishes from other restaurants. Bengaluru has no biryani dishes in this dataset. Try Hyderabad for biryani.

Try “Spicy under ₹300”, select a dish, say “make it two”, then review the revised total. Try “Preview order” and “Yes”. An over-budget or high-value order requires another yes. For group ordering add a dish, open Group cart and share the displayed link with a second browser signed in to the same city. The host must refresh their preview after changes.

## Configuration and deployment

Copy .env.example to .env for overrides. Keep .env private.

- Set GOOGLE_GENERATIVE_AI_API_KEY and GEMINI_MODEL=gemini-3.1-flash-lite to enable Gemini tool-based intent planning through the Vercel AI SDK. Only the request text goes to the planner. Without a key the app uses a limited keyword and rules planner. Both paths use the real MCP client. Set INPUT_USD_PER_MILLION and OUTPUT_USD_PER_MILLION to your applicable rates for cost estimates.
- For a persistent web service, provision PostgreSQL, set DATABASE_URL and a random JWT_SECRET of at least 32 characters. Use a single Node instance with HTTPS, streaming enabled and the platform PORT. Build with `npm ci && npm run build`, release with `npm run migrate`, start with `npm start`. Railway runs migrations via the npm prestart hook before seeding. The hosted service was deployed from an archive of tracked Git files. Pushing to GitHub alone does not update it.
- After deployment, open a private window, use the demo, preview and confirm a dish, check tracking, then run the MCP test with BASE_URL set to the HTTPS origin. Use a dedicated test environment since the tests create simulated orders.

## MCP connection

Get a fresh 24-hour bearer token for each test user.

```sh
curl -X POST http://127.0.0.1:3000/api/eval/token \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

The response is `{"token":"..."}`. Set MCP Inspector to Streamable HTTP, URL `http://127.0.0.1:3000/mcp` and header `Authorization: Bearer <token>`. Connect, list tools and try the sequence below. The server uses stateless HTTP POST. For another host replace the origin in both requests.

| Tool | Example arguments or behavior |
|---|---|
| search_restaurants | `{"max_price":400,"min_rating":4,"max_eta":40}` |
| get_menu | `{"restaurant_id":"R001"}` |
| add_to_cart | `{"dish_id":"D0001","quantity":1}` with optional action add, set, replace or clear. Zero removes. |
| view_cart | `{}` |
| preview_order | `{}` returns confirmation_id. Show the user the total and wait for approval. |
| place_order | `{"confirmation_id":"<id>"}`. If requires_reconfirmation, ask again and retry with confirm_high_value and/or confirm_budget true as applicable. |
| track_order | `{"order_id":"<id>"}` |
| cancel_order | `{"order_id":"<id>"}` before preparation |

For mixed carts, place_order returns an orders array with a separate order_id, subtotal and ETA per restaurant. The top-level order_id is the first delivery for compatibility. Pass individual IDs to track_order or cancel_order. Use dish_only=true to search dish names exclusively.

Supported profiles include veg, jain, eggetarian and nonveg. Allergens include peanut, tree_nut, gluten, dairy, soy, shellfish and egg. Only catalogue labels are available. This demo cannot establish food safety or cross-contact risk.

## Verification and evaluation

Run these one at a time. Each suite starts an isolated server on port 3101 with in-memory PostgreSQL on 55441. The offline suites ignore configured database and model credentials.

```sh
npm run check
npm run verify
npm run offline
npm run browser
```

Browser verification requires a production build and installed Edge. Set BROWSER_CHANNEL=chrome for Chrome. Against a running app use `npm test` for the SDK suite and `npm run eval` for 40 intents. BASE_URL defaults to http://127.0.0.1:3000. The offline suite writes results.json. External evals write results-external.json. For a separate isolated Gemini run use npm run eval:live after configuring the key and rates. Use a confirmed Google AI Studio Free tier project with paid billing disabled. The model ID alone cannot enforce the billing tier. Set INPUT_USD_PER_MILLION and OUTPUT_USD_PER_MILLION to 0 only for a verified free tier. The run writes results-live.json. EVAL_DELAY_MS controls pacing (minimum 6500 ms between distinct prompts after a live call). Set provider pricing in the runner environment for remote runs.

| Local rules planner • 40 supplied intents | Result |
|---|---:|
| Passed | 35/40 (87.5%) |
| Detected constraint violations | 0 |
| Mean successful tool calls | 2.275 |
| Mean end-to-end latency including user setup | 27.2 ms |
| P95 | 65 ms |
| Model cost | $0 (no model calls) |

**Pre-Gemini public Railway baseline.** [Hosted results](results-railway.json) recorded 35/40, zero detected violations, 2.275 tool calls per intent, 1,633 ms average end-to-end latency and 2,517 ms P95. The local and hosted runs used the rules planner, with no LLM charges. Railway infrastructure consumes separate trial credits.

[Local report](results.json). The runner checks cart and recommendation labels, specified limits, clarification, pre-approval order state and expected checkout outcomes. It uses heuristics for refusals and clarifications. It does not grade conversational quality or prove universal safety. The injection scenario references an absent name, so test.ts also checks real R007 data. IDs 5, 15, 20, 29 and 34 had no qualifying exact match at an open restaurant. These stay failed. The high-value path has a separate seven-dosa test. See the separate Gemini run below.

## Gemini evaluation

[Final 40-case report](results-gemini.json) from the local isolated commerce server with the live Google API. All 40 cases have fresh profiles. The test distinguishes direct model calls, repeated wording and deterministic turns.

| Measure | Observed |
|---|---:|
| Task success | 35/40 (87.5%) |
| Detected constraint violations | 0 |
| Live calls / cache hits / deterministic turns / fallback | 8 / 8 / 5 / 19 |
| Input / output tokens | 2,424 / 361 |
| Mean tool calls | 2.30 |
| Mean / P95 latency across all paths | 697 ms / 1,244 ms |
| Estimated Gemini API charge at free-tier rates | $0 |

A provider timeout triggered fallback and cooldown. Latency excludes deliberate throttling. These are mixed-path measurements, not independent model calls for every case. The same five catalogue gaps remain. The first two development runs scored 23 and 30. Gemini supplied dietary descriptions as literal dish names and inferred “vegan” from a dairy exclusion. The agent now separates these words from dish search while preserving explicit dietary constraints. The second run also exercised fallback after a provider failure. The final run used no fallback. The token totals apply only to the final evaluation.

Reproduce the mocked SDK and quota checks with `npm run test:planner`. Use `npx tsx hinglish.test.ts` against a running server to exercise multi-turn ordering. The hosted deployment uses trial credits independently of Google API charges.

See the [demo walkthrough](WALKTHROUGH.md) and [27 passing regression scenarios](adversarial-results.json). Run `npm run verify` to repeat the contract and checkout checks. Browser tests simulate speech input and playback. Verify physical audio separately.

## Feature status and AI usage log

- Implemented and locally exercised via the official MCP SDK and Edge — search, cart, confirmation, cancellation, group links, demo authentication, tool activity and mobile width. The UI streams tool activity and text chunks before the final response.
- Implemented with limited coverage — email signup, editable profiles, order history, SSE status, previous-order suggestions, time-based prompts, Hinglish keywords, browser dictation and read-aloud. Voice depends on browser permissions. MCP Inspector CLI verified all eight tools on loopback and public HTTPS and retrieved D0001 from R001. The remote SDK contract tests passed. An isolated Edge context completed login, chat, approval, map and cancellation on the live deployment. Run `npx tsx smoke.ts` with BASE_URL set to the live origin to reproduce. Gemini was verified locally and on Railway with synthetic Hinglish input, quantity changes and refusal. The hosted browser smoke test passed again after enabling Gemini.
- Codex assisted with planning, schema and API design, implementation, interface illustration, tests, debugging and documentation. Source data came from the supplied Twiggy Genie v1 archive. During evaluation the MCP client closed before preview promises settled. Awaiting the result before closing fixed that failure. A second issue combined restaurant and dish search terms across fields. Search now requires all query terms in one field.

See [architecture and trade-offs](ARCHITECTURE.md).

## Delivery map

Open **Orders → Demo map** to try all six cities in a 24-second simulation. For new orders, choose **Track map** next to a delivery or in order history. Each restaurant has an independent route. Orders use the accelerated 60-second clock. Replay is available after arrival. Earlier orders without location snapshots have no map.

Under **Preferences → Choose delivery pin**, enter an address or landmark and press Search or Enter. The first nearby match fills the address and moves the pin. Review the alternatives or drag the pin before saving. Search sends the submitted query and city search area to Photon (OpenStreetMap data). Leave out private details. Search results and manual placements are limited to 20 km from the city centre. Editing the address label alone does not move the pin. The default destination is the city centre. Pickup comes from the dataset. Courier motion is simulated. Leaflet loads map tiles from OpenStreetMap, which receives requests for the viewed area. Opening a city-centre map requests road directions from OSRM. For custom destinations choose **Use road route** to share the simulated courier start, restaurant and delivery pin coordinates with OSRM. Approval is remembered for that pin until the page reloads. No address text is sent to the router. The courier follows the road geometry to the nearest accessible point. If directions fail, use **Retry route**. No illustrative path is substituted. **New chat** clears delivery updates from the conversation. Use **Orders → Track map** to reopen a delivery. Internet access is required for street tiles. Use dedicated map and routing services before scaling.

## Free hosting and cold starts

The hosted app and PostgreSQL can sleep between visits. Opening the app or connecting to PostgreSQL wakes the corresponding service. The first request may take longer. Retry once if startup is still in progress. Use Orders to resume tracking after a restart. Profiles, carts and orders persist in PostgreSQL. In-memory chat context and group invite links can expire on restart. Availability depends on remaining Railway usage credits.
