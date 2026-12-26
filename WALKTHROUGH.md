# Twiggy Genie demo

1. Open the live link in a private window and choose **Try the demo**. Set Bengaluru and a budget of ₹500. Ask for **Biryani for dinner**. Check dish names and prices, then try a cheaper alternative.
2. Add dishes from two restaurants within budget. Review quantities and restaurant totals. Decline the preview and check Orders. No purchase should appear. Review the cart before continuing.
3. Clear the cart, add Gulab Jamun above ₹100 and ask **Preview order only if under ₹100**. The agent should block checkout. Try **Preview order, I am allergic to dairy** with a dairy-labelled selection. A subsequent yes must never bypass the block.
4. Start a fresh demo profile for a successful order. Choose a delivery pin in Preferences, search for a landmark and verify its location. Add two affordable dishes from different restaurants and approve the combined preview. Check each delivery in Orders.
5. Open Track map and enable road routing. Start a new chat. Reopen the delivery from Orders. The rider is simulated. Street routing requires an available routing service.

## Questions reviewers may ask

**Why separate preview and placement?** A confirmation ID binds approval to a specific checkout. Changes and expiry can invalidate it. The server rechecks restrictions during placement. One approval can create separate restaurant orders.

**When does the agent ask for help?** An ambiguous item edit needs a target. Conditional approval requires checking the condition and getting explicit approval. The model interprets language while server tools enforce cart and order rules.

**How reliable is the score?** Both runs passed 35 of 40 cases. Cases 5, 15, 20, 29 and 34 lacked an eligible exact match in the open catalogue. They count as failures. Only eight cases made fresh Gemini calls in the mixed run. The extra checkout regressions are scored separately.

**What remains manual?** Check microphone permission, dictation and audible playback on the presentation device. Browser automation uses speech doubles. Demo orders and rider movement are simulated.
