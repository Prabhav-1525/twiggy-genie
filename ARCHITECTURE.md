# Architecture

```mermaid
flowchart LR
  Web[Next.js client] -->|NDJSON| Agent[Genie orchestrator]
  Agent -->|optional intent tool| Gemini
  Agent -->|SDK| MCP
  External[External client] -->|Bearer POST /mcp| MCP
  Web --> REST[Express REST]
  MCP --> Service[Commerce transactions]
  REST --> Service
  Service --> DB[(PostgreSQL via Prisma)]
  Simulator --> DB
  DB -->|polled by SSE handler| Web
```

## Boundaries

One long-running Node process hosts the web app, commerce API and stateless MCP endpoint. This keeps same-origin access and permits long-lived SSE. The chat orchestrator opens a fresh authenticated MCP client per turn. It reads previous order preferences locally. Cart panel edits use the shared service through REST. No model has database credentials or a direct order operation.

The optional Gemini call selects structured intent arguments. Code handles tool dispatch, latest recommendations, quantity edits, clarifying questions and approval state. A missing reference asks for clarification. Explicit approval only consumes a pending preview. Clients outside Genie must collect human consent themselves. A bearer token establishes identity and cannot prove a human said yes.

## Data model

```mermaid
erDiagram
  Restaurant ||--o{ Dish : lists
  User ||--o{ Confirmation : previews
  User ||--o{ Order : owns
  User {
    string id PK
    json profile
    json cart
    int rev
  }
  Confirmation {
    string id PK
    string userId
    int rev
    datetime expires
    boolean used
    boolean extra
  }
  Order {
    string id PK
    string userId FK
    json summary
    datetime created
    string status
  }
```

The user row holds the profile and a multi-restaurant cart as JSON to simplify atomic revisions. Confirmation ownership is checked by application queries. Order snapshots retain price, quantity, restaurant and delivery address. Catalogue rows are seeded with their original IDs. The read path uses the immutable bundled JSON in memory for predictable filtering. A changing catalogue would require database-backed reads, price versioning and preview invalidation on changes.

## Order safety

1. Verify the bearer JWT. Derive ownership exclusively from its subject.
2. Exclude descriptions before returning catalogue data. Filter against the saved profile and extra chat restrictions. Validate the full cart on each update and preview. Saved budgets trigger extra approval. A user-specified chat cap constrains selection and preview.
3. Issue a five-minute UUID tied to user and revision. Changes to cart or profile increment that revision. A high total above ₹2,000 or saved budget requires an additional acknowledgement round.
4. Within a transaction, revalidate the cart, conditionally consume the unused confirmation, compare the revision, clear the cart and save an order per restaurant within the same transaction. The combined total determines whether an additional acknowledgement is required. A declined chat preview invalidates its revision and restores the last added dish's previous quantity when the cart snapshot still matches. Concurrent requests cannot both commit.
5. Every three seconds advance persisted orders by age. PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED at 15-second intervals. Cancellation is conditional on the first two states. This accelerated demo clock is independent of quoted ETA.

ETA uses max prep plus rounded-up great-circle travel at 20 km/h. Explicit lat/lng override city centres. The UI accepts an address label without geocoding. Availability follows is_open. Totals exclude fees and tax.

## Operational trade-offs

- Single-instance conversation and group state expires or disappears on restart. Order history survives. A group invite grants cart read and add access for 30 minutes, filtered by host and contributor profiles. Direct host edits close the invite. The host alone checks out. Changes are polled every five seconds.
- Demo tokens are stored in browser local storage. For production use hardened web sessions, revocation, distributed rate limits and quotas for the public evaluation endpoint before enabling billable inference. Use only synthetic profiles for testing.
- Embedded PostgreSQL is for local development. A hosted database, TLS and a persistent service are required for remote evaluation. Avoid horizontally scaling without shared conversation and invite storage.
- The local parser handles a subset of natural language. The agent can miss unstated constraints. Store important restrictions in the profile. Allergy filtering depends on provided labels. No real payments, dispatch or weather integration are included.

## Tracking simulation

Orders snapshot pickup, destination, city and address label inside the existing JSON summary. The client uses the persisted order creation timestamp to animate the approach, wait and delivery. Reloading a map resumes the simulation. A demo replay runs 2.5 times faster. Actual order state and cancellation eligibility remain authoritative on the backend. Route geometry is independent of the quoted ETA. OSRM returns two driving legs via the restaurant. The simulation interpolates by distance along step geometry. Custom coordinates require per-pin approval before routing. Routes and approvals are held in page memory. On failure the marker stays hidden until a retry succeeds. Chat and history subscribe independently, so opening order history does not repopulate the chat panel. No courier GPS is collected.

## Gemini request handling

Only the user message goes to Gemini for the plan tool. Repeated text can reuse an in-memory interpretation for 15 minutes across profiles (up to 128 entries, expired entries ignored). User-specific data, dish results, budgets and confirmations are reevaluated per request. The agent sends at most one new model request per 6.1 seconds per instance, with no SDK retries. A 429 pauses calls for 15 minutes and other provider errors for one minute. During cooldown the built-in parser handles new requests. This can reduce language coverage. The server does not upgrade billing or select another provider. The project owner controls the Google billing tier.

## Checkout and streaming

The agent checks newly stated constraints before offering a preview. The commerce layer validates the cart again within the database transaction at preview and placement. A conditional reply or an ambiguous edit needs clarification before checkout. The UI consumes newline-delimited JSON events for tool progress, response chunks and the final structured result. Text chunks come from the application after planning. The model does not stream checkout decisions.

The planner can wait briefly for a free request slot. Longer waits use the local parser to keep interactive requests moving. The evaluation report records the path taken for each case.

## Idle operation

The server derives delivery stages from the stored creation time on history and tracking reads. Cancellation checks the 30-second cutoff in the database update. Only open delivery streams poll. Hosted Prisma connections close after a minute without active API or MCP traffic. Railway stores the build, start and health settings directly on the service. PostgreSQL uses its existing persistent volume.
