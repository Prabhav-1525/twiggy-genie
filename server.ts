import { dbPort, isolated, localDb } from "./runtime";
import express from "express";
import next from "next";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { db, inputs, profile, run, seed, deliveryStatus, type Tool } from "./commerce";
import { chat } from "./agent";
const app = express(),
  port = Number(process.env.PORT || 3000),
  local = !process.env.DATABASE_URL;
if (local) {
  const pg = await PGlite.create(isolated ? "memory://" : ".localdb");
  if (
    !(
      await pg.query(
        "select 1 from information_schema.tables where table_name='User'",
      )
    ).rows.length
  )
    await pg.exec(
      readFileSync("prisma/migrations/001_init/migration.sql", "utf8"),
    );
  await new PGLiteSocketServer({
    db: pg,
    host: "127.0.0.1",
    port: dbPort,
  }).start();
  process.env.DATABASE_URL = localDb;
  if (!isolated && !existsSync(".localkey"))
    writeFileSync(".localkey", randomBytes(48).toString("hex"));
}
const secret =
  process.env.JWT_SECRET || (local ? readFileSync(".localkey", "utf8") : "");
if (secret.length < 32)
  throw Error("Provide JWT_SECRET of at least 32 characters");
await seed();
console.log("Seeded", await db.dish.count());
const web = process.argv.includes("--api")
  ? null
  : next({ dev: !process.argv.includes("--prod"), webpack: true } as any);
await web?.prepare();
const sign = (id: string) => ({
  token: jwt.sign({ sub: id }, secret, { expiresIn: "24h" }),
});
app.use(["/api", "/mcp"], express.json({ limit: "32kb" }));
// Release pooled connections between visits so both Railway services can sleep.
if (!local) {
  let active = 0;
  const release = () => db.$disconnect().catch(() => console.warn("Idle disconnect failed"));
  let idle = setTimeout(release, 60_000);
  app.use(["/api", "/mcp"], (_, res, next) => {
    clearTimeout(idle);
    active++;
    res.once("close", () => {
      if (--active === 0) idle = setTimeout(release, 60_000);
    });
    next();
  });
}
const attempts = new Map<string, number>();
setInterval(() => attempts.clear(), 60000);
app.use("/api", (req, res, next) => {
  const ip = req.ip || "",
    n = (attempts.get(ip) || 0) + 1;
  attempts.set(ip, n);
  if (n > 500) return void res.sendStatus(429);
  next();
});
app.post("/api/eval/token", async (req, res) => {
  res.json(
    sign(
      (await db.user.create({ data: { profile: profile.parse(req.body) } })).id,
    ),
  );
});
app.post(["/api/auth/login", "/api/auth/signup"], async (req, res) => {
  const { email, password } = z
    .object({
      email: z.string().email().toLowerCase(),
      password: z.string().min(8).max(72),
    })
    .parse(req.body);
  if (req.path.endsWith("signup")) {
    const u = await db.user.create({
      data: {
        email,
        password: await bcrypt.hash(password, 11),
        profile: profile.parse(req.body),
      },
    });
    res.json(sign(u.id));
    return;
  }
  const u = await db.user.findUnique({ where: { email } });
  if (!u?.password || !(await bcrypt.compare(password, u.password)))
    throw Error("INVALID_LOGIN");
  res.json(sign(u.id));
});
app.use(["/api", "/mcp"], (req, res, next) => {
  try {
    const auth = req.headers.authorization || "";
    if (!auth.startsWith("Bearer ")) throw Error();
    res.locals.uid = jwt.verify(auth.slice(7), secret).sub;
    next();
  } catch {
    res.status(401).json({ error: "Unauthorized" });
  }
});
const descriptions = {
  search_restaurants:
    "Find open restaurants in your city with up to three matching dishes each. Use singular search terms.",
  get_menu:
    "List matching dishes at one restaurant. Restrictions are always applied.",
  add_to_cart:
    "Add a dish or set its quantity. Zero removes it. Use replace_id for replace. Clear with an existing dish ID only on user request.",
  view_cart: "See items, total INR and ETA in minutes.",
  preview_order:
    "Show final cart and issue a five minute confirmation_id. Wait for explicit approval.",
  place_order:
    "Only after approval of preview. If requires_reconfirmation ask again before retrying with applicable confirm_budget or confirm_high_value.",
  track_order: "Show your order status.",
  cancel_order: "Cancel your placed or accepted order.",
};
const dish = z
  .object({
    id: z.string(),
    name: z.string(),
    price: z.number(),
    eta: z.number(),
    restaurant_id: z.string(),
    allergens: z.array(z.string()),
    veg_type: z.string(),
    spice_level: z.number(),
    jain_friendly: z.boolean(),
  })
  .passthrough();
const cart = z.object({
  items: z.array(dish.extend({ quantity: z.number() })),
  total: z.number(),
  eta: z.number(),
  above_budget: z.boolean(),
  high_value: z.boolean(),
});
const status = cart
  .extend({ order_id: z.string(), status: z.string() })
  .passthrough();
const outputs = {
  search_restaurants: z.object({
    restaurants: z.array(
      z
        .object({ id: z.string(), name: z.string(), dishes: z.array(dish) })
        .passthrough(),
    ),
  }),
  get_menu: z.object({ dishes: z.array(dish) }),
  add_to_cart: cart,
  view_cart: cart,
  preview_order: cart.extend({
    confirmation_id: z.string(),
    expires: z.string(),
  }),
  place_order: cart.extend({
    orders: z.array(status).optional(),
    order_id: z.string().optional(),
    status: z.string().optional(),
    requires_reconfirmation: z.boolean().optional(),
  }),
  track_order: status,
  cancel_order: status,
};
app.post("/mcp", async (req, res) => {
  const server = new McpServer({ name: "twiggy", version: "1.0.0" });
  for (const k of Object.keys(inputs) as Tool[]) {
    server.registerTool(
      k,
      {
        description: descriptions[k],
        inputSchema: inputs[k] as any,
        outputSchema: outputs[k] as any,
      },
      async (a: any) => {
        try {
          const value = await run(res.locals.uid, k, a);
          return {
            structuredContent: value,
            content: [{ type: "text" as const, text: JSON.stringify(value) }],
          };
        } catch (e) {
          return {
            isError: true,
            content: [{ type: "text" as const, text: safe(e) }],
          };
        }
      },
    );
  }
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });
  res.on("close", () => void server.close());
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
});
app.all("/mcp", (_, res) => {
  res.sendStatus(405);
});
const groups = new Map<
  string,
  {
    host: string;
    expires: number;
    restaurant: string;
    rev: number;
    contributions: Record<string, number>;
  }
>();
setInterval(() => {
  for (const [id, g] of groups) if (g.expires < Date.now()) groups.delete(id);
}, 60000);
app.post("/api/group", async (_, res) => {
  const host = res.locals.uid,
    u = await db.user.findUniqueOrThrow({ where: { id: host } });
  const cart = await run(host, "view_cart");
  if (!cart.items.length) throw Error("ADD_A_DISH_FIRST");
  const id = randomBytes(24).toString("hex");
  groups.set(id, {
    host,
    restaurant: cart.items[0].restaurant_id,
    rev: u.rev,
    expires: Date.now() + 1800000,
    contributions: {},
  });
  res.json({ id });
});
app.post("/api/group/:id", async (req, res) => {
  const group = groups.get(req.params.id);
  if (!group || group.expires < Date.now()) throw Error("GROUP_EXPIRED");
  const guest = res.locals.uid,
    host = group.host;
  const owner = await db.user.findUniqueOrThrow({ where: { id: host } });
  if (owner.rev !== group.rev) throw Error("GROUP_CLOSED");
  const menu = await run(host, "get_menu", { restaurant_id: group.restaurant });
  const other = await run(guest, "get_menu", {
    restaurant_id: group.restaurant,
  });
  const dishes = menu.dishes.filter((d: any) =>
    other.dishes.some((x: any) => x.id === d.id),
  );
  if (req.body.dish_id) {
    const dish = dishes.find((d: any) => d.id === req.body.dish_id);
    if (!dish) throw Error("DISH_UNAVAILABLE");
    await run(host, "add_to_cart", { dish_id: dish.id }, group.rev);
    group.rev++;
    const label = guest === host ? "Host" : "Guest " + guest.slice(-5);
    group.contributions[label] = (group.contributions[label] || 0) + dish.price;
  }
  const cart = await run(host, "view_cart");
  res.json({
    cart,
    dishes,
    contributions: group.contributions,
    host: guest === host,
  });
});
app.get("/api/profile", async (_, res) => {
  res.json(
    (await db.user.findUniqueOrThrow({ where: { id: res.locals.uid } }))
      .profile,
  );
});
app.patch("/api/profile", async (req, res) => {
  const profileData = profile.parse(req.body);
  await db.user.update({
    where: { id: res.locals.uid },
    data: { profile: profileData, rev: { increment: 1 }, cart: {} },
  });
  res.json(profileData);
});
app.get("/api/orders", async (_, res) => {
  res.json(
    (await db.order.findMany({
      where: { userId: res.locals.uid },
      orderBy: { created: "desc" },
      take: 20,
    })).map(order => ({ ...order, status: deliveryStatus(order) })),
  );
});
app.get("/api/orders/:id/events", async (req, res) => {
  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    "X-Accel-Buffering": "no",
  });
  const send = async () => {
    const o = await run(res.locals.uid, "track_order", {
      order_id: req.params.id,
    });
    res.write("data: " + JSON.stringify(o) + "\n\n");
    if (["DELIVERED", "CANCELLED"].includes(o.status)) res.end();
  };
  await send();
  if (!res.writableEnded) {
    const t = setInterval(() => send().catch(() => res.end()), 3000);
    res.on("close", () => clearInterval(t));
  }
});
for (const [path, key] of Object.entries({
  restaurants: "search_restaurants",
  "restaurants/:id/menu": "get_menu",
  cart: "view_cart",
  "cart/items": "add_to_cart",
  "orders/preview": "preview_order",
  orders: "place_order",
  "orders/:id": "track_order",
  "orders/:id/cancel": "cancel_order",
})) {
  const method = [
    "search_restaurants",
    "get_menu",
    "view_cart",
    "track_order",
  ].includes(key)
    ? "get"
    : "post";
  app[method]("/api/" + path, async (req, res) => {
    const query = Object.fromEntries(
      Object.entries(req.query).map(([k, v]) => [
        k,
        [
          "max_price",
          "min_rating",
          "min_spice",
          "max_spice",
          "max_eta",
        ].includes(k)
          ? Number(v)
          : k === "veg"
            ? v === "true"
            : v,
      ]),
    );
    res.json(
      await run(res.locals.uid, key as Tool, {
        ...query,
        ...req.body,
        ...(req.params.id
          ? {
              [key === "get_menu" ? "restaurant_id" : "order_id"]:
                req.params.id,
            }
          : {}),
      }),
    );
  });
}
app.post("/api/chat", async (req, res) => {
  const message = z.string().trim().min(1).max(1200).parse(req.body.message);
  res.set({
    "Content-Type": "application/x-ndjson",
    "Cache-Control": "no-store",
    "X-Accel-Buffering": "no",
  });
  const emit = (data: any) => res.write(JSON.stringify(data) + "\n");
  try {
    await chat(res.locals.uid, req.headers.authorization!, port, message, emit);
  } catch (e) {
    emit({ text: safe(e) });
  }
  res.end();
});
function safe(e: any) {
  return e instanceof z.ZodError
    ? "Invalid input. Check the fields."
    : /^[A-Z_]+$/.test(e.message)
      ? e.message
      : "Request failed. Check your details or try again.";
}
app.use((e: any, _: any, res: any, _next: any) =>
  res.status(400).json({ error: safe(e) }),
);
app.get("/healthz", (_, res) => {
  res.json({ ready: true });
});
if (web) app.use((req, res) => void web.getRequestHandler()(req, res));
app.listen(port, local ? "127.0.0.1" : "0.0.0.0", () =>
  console.log("Ready http://127.0.0.1:" + port),
);

if (
  process.argv.includes("--evaluate") ||
  process.argv.includes("--live-eval")
) {
  await import("./eval");
  process.exit(0);
}
if (process.argv.includes("--verify")) {
  await import("./test");
  await import("./adversarial");
  process.exit(0);
}

if (process.argv.includes("--browser")) {
  try {
    await import("./browser");
  } catch (error) {
    console.error(error);
    process.exit(1);
  }
  process.exit(0);
}
