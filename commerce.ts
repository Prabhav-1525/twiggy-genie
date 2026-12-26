import { PrismaClient } from "@prisma/client";
import { z } from "zod";
import raw from "./data/restaurants.json";
import menu from "./data/dishes.json";
import { localDb } from "./runtime";
export const db = new PrismaClient({
  datasourceUrl: process.env.DATABASE_URL || localDb,
});
import { cities } from "./locations";
export const diet = z.enum(["veg", "jain", "eggetarian", "nonveg"]);
export function norm(a: string) {
  let s = a.trim().toLowerCase().replaceAll(" ", "_");
  return (
    (
      {
        groundnut: "peanut",
        groundnuts: "peanut",
        moongfali: "peanut",
        mungfali: "peanut",
        lactose: "dairy",
        casein: "dairy",
        paneer: "dairy",
        wheat: "gluten",
        almond: "tree_nut",
        almonds: "tree_nut",
        cashew: "tree_nut",
        cashews: "tree_nut",
        prawn: "shellfish",
        prawns: "shellfish",
        shrimp: "shellfish",
        crab: "shellfish",
        anda: "egg",
        peanuts: "peanut",
        eggs: "egg",
        milk: "dairy",
        tree_nuts: "tree_nut",
        nuts: "tree_nut",
        soya: "soy",
      } as Record<string, string>
    )[s] || s
  );
}
export const allergies = z
  .array(
    z
      .string()
      .transform(norm)
      .pipe(
        z.enum([
          "egg",
          "peanut",
          "tree_nut",
          "gluten",
          "dairy",
          "soy",
          "shellfish",
        ]),
      ),
  )
  .max(20);
export const profile = z.object({
  city: z.string().refine((c) => Object.hasOwn(cities, c)),
  diet,
  allergens: allergies.default([]),
  budget: z.number().positive().default(500),
  address: z.string().max(300).default("City centre"),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});
const restaurants = raw.map(({ description, ...r }) => r);
const findR = (id: string) => restaurants.find((r) => r.id === id)!;
const findD = (id: string) => menu.find((d) => d.id === id)!;
export async function seed() {
  if ((await db.dish.count()) === menu.length) return;
  await db.restaurant.createMany({
    data: raw.map((r) => ({ id: r.id, city: r.city, info: r })),
    skipDuplicates: true,
  });
  await db.dish.createMany({
    data: menu.map((d) => ({
      id: d.id,
      restaurantId: d.restaurant_id,
      info: d,
    })),
    skipDuplicates: true,
  });
}
function eligible(d: (typeof menu)[number], p: any) {
  return (
    (p.diet === "nonveg" ||
      d.veg_type === "veg" ||
      (p.diet === "eggetarian" && d.veg_type === "egg")) &&
    (p.diet !== "jain" || d.jain_friendly) &&
    !d.allergens.some((a) => p.allergens.includes(a))
  );
}
function eta(d: (typeof menu)[number], p: any) {
  const r = findR(d.restaurant_id),
    [x, y] = cities[p.city],
    a = p.lat ?? x,
    b = p.lng ?? y,
    t = Math.PI / 180;
  return (
    d.prep_minutes +
    Math.ceil(
      38226 *
        Math.asin(
          Math.sqrt(
            Math.sin(((a - r.lat) * t) / 2) ** 2 +
              Math.cos(a * t) *
                Math.cos(r.lat * t) *
                Math.sin(((b - r.lng) * t) / 2) ** 2,
          ),
        ),
    )
  );
}
const filters = {
  query: z.string().optional(),
  dish_only: z.boolean().optional(),
  cuisine: z.string().optional(),
  veg: z.boolean().optional(),
  min_rating: z.number().optional(),
  max_price: z.number().optional(),
  max_eta: z.number().optional(),
  min_spice: z.number().optional(),
  max_spice: z.number().optional(),
  diet: diet.optional(),
  allergens: allergies.optional(),
};
const limits = {
  diet: diet.optional(),
  allergens: allergies.optional(),
  max_total: z.number().nonnegative().optional(),
  max_eta: z.number().nonnegative().optional(),
};
const order = { order_id: z.string() };
export const inputs = {
  search_restaurants: z.object(filters),
  get_menu: z.object({ ...filters, restaurant_id: z.string() }),
  add_to_cart: z.object({
    dish_id: z.string(),
    quantity: z.number().int().min(0).max(100).default(1),
    action: z.enum(["add", "set", "replace", "clear"]).default("add"),
    replace_id: z.string().optional(),
    max_total: z.number().positive().optional(),
    diet: diet.optional(),
    allergens: allergies.optional(),
  }),
  view_cart: z.object({}),
  preview_order: z.object(limits),
  place_order: z.object({
    ...limits,
    confirmation_id: z.string(),
    confirm_high_value: z.boolean().optional(),
    confirm_budget: z.boolean().optional(),
  }),
  track_order: z.object(order),
  cancel_order: z.object(order),
};
export type Tool = keyof typeof inputs;
function check(ok: unknown, msg: string) {
  if (!ok) throw Error(msg);
}
export function summary(u: any) {
  const items = Object.entries<number>(u.cart).map(([id, quantity]) => {
    const d = findD(id),
      r = findR(d.restaurant_id);
    check(r.is_open && r.city === u.profile.city, "RESTAURANT_UNAVAILABLE");
    check(eligible(d, u.profile), "DIET_OR_ALLERGEN_CONFLICT");
    return { ...d, quantity, restaurant: r.name, eta: eta(d, u.profile) };
  });
  const total = items.reduce((s, i) => s + i.price * i.quantity, 0);
  return {
    items,
    total,
    eta: Math.max(0, ...items.map((i) => i.eta)),
    above_budget: total > u.profile.budget,
    high_value: total > 2000,
  };
}
export async function run(
  uid: string,
  key: Tool,
  args: any = {},
  expectedRev?: number,
): Promise<any> {
  check(Object.hasOwn(inputs, key), "UNKNOWN_TOOL");
  const a: any = inputs[key].parse(args);
  return db.$transaction(async (tx) => {
    const u: any = await tx.user.findUniqueOrThrow({ where: { id: uid } }),
      p = u.profile;
    if (expectedRev !== undefined) check(u.rev === expectedRev, "GROUP_CLOSED");
    const allowed = (d: (typeof menu)[number]) =>
      eligible(d, p) &&
      eligible(d, { diet: a.diet || "nonveg", allergens: a.allergens || [] });
    if (key === "search_restaurants" || key === "get_menu") {
      const results = restaurants
        .filter(
          (r) =>
            r.city === p.city &&
            r.is_open &&
            (!a.restaurant_id || a.restaurant_id === r.id) &&
            r.rating >= (a.min_rating ?? 0) &&
            r.cuisine.toLowerCase().includes(a.cuisine?.toLowerCase() || ""),
        )
        .map((r) => {
          const dishes = menu
            .filter(
              (d) =>
                d.restaurant_id === r.id &&
                allowed(d) &&
                (!a.veg || d.veg_type === "veg") &&
                d.price <= (a.max_price ?? Infinity) &&
                d.spice_level >= (a.min_spice ?? 0) &&
                d.spice_level <= (a.max_spice ?? 5) &&
                eta(d, p) <= (a.max_eta ?? Infinity) &&
                (a.dish_only ? [d.name] : [d.name, r.name, r.cuisine]).some(
                  (field) =>
                    (a.query || "")
                      .toLowerCase()
                      .split(/\s+/)
                      .every((s: string) => field.toLowerCase().includes(s)),
                ),
            )
            .map((d) => ({ ...d, eta: eta(d, p) }))
            .sort((x, y) => y.rating - x.rating || x.price - y.price);
          return {
            ...r,
            dishes: key === "get_menu" ? dishes : dishes.slice(0, 3),
          };
        })
        .filter((r) => r.dishes.length)
        .sort((x, y) => y.rating - x.rating);
      return key === "get_menu"
        ? { dishes: results[0]?.dishes || [] }
        : { restaurants: results };
    }
    if (key === "add_to_cart") {
      const d = findD(a.dish_id),
        cart = u.cart;
      check(d, "UNKNOWN_DISH");
      if (a.action === "clear") u.cart = {};
      else {
        if (a.action === "replace") {
          check(cart[a.replace_id], "UNKNOWN_ITEM");
          delete cart[a.replace_id];
        }
        if (a.quantity) {
          check(allowed(d), "DIET_OR_ALLERGEN_CONFLICT");

          cart[d.id] = (a.action === "set" ? 0 : cart[d.id] || 0) + a.quantity;
          check(cart[d.id] <= 100, "INVALID_QUANTITY");
        } else delete cart[d.id];
      }
      const result = summary(u);
      check(result.total <= (a.max_total ?? Infinity), "LIMIT_EXCEEDED");
      await tx.user.update({
        where: { id: uid, rev: u.rev },
        data: { cart: u.cart, rev: { increment: 1 } },
      });
      return result;
    }
    if (key === "view_cart") return summary(u);
    function verifiedCart() {
      const s = summary(u);
      check(
        s.items.every((i) => allowed(findD(i.id))),
        "DIET_OR_ALLERGEN_CONFLICT",
      );
      check(s.total <= (a.max_total ?? Infinity), "LIMIT_EXCEEDED");
      check(s.eta <= (a.max_eta ?? Infinity), "ETA_EXCEEDED");
      return s;
    }
    if (key === "preview_order") {
      const s = verifiedCart();
      check(s.items.length, "EMPTY_CART");
      const c = await tx.confirmation.create({
        data: {
          userId: uid,
          rev: u.rev,
          expires: new Date(Date.now() + 300000),
        },
      });
      return { ...s, confirmation_id: c.id, expires: c.expires.toISOString() };
    }
    if (key === "place_order") {
      const c = await tx.confirmation.findFirst({
        where: {
          id: a.confirmation_id,
          userId: uid,
          used: false,
          rev: u.rev,
          expires: { gt: new Date() },
        },
      });
      if (!c) throw Error("INVALID_OR_EXPIRED_CONFIRMATION");
      const s = verifiedCart();
      check(s.items.length, "EMPTY_CART");
      if ((s.above_budget || s.high_value) && !c.extra) {
        await tx.confirmation.update({
          where: { id: c.id },
          data: { extra: true },
        });
        return { ...s, requires_reconfirmation: true };
      }
      check(!s.high_value || a.confirm_high_value, "CONFIRM_HIGH_VALUE");
      check(!s.above_budget || a.confirm_budget, "CONFIRM_BUDGET");
      await tx.confirmation.update({
        where: { id: c.id, used: false },
        data: { used: true },
      });
      await tx.user.update({
        where: { id: uid, rev: u.rev },
        data: { rev: { increment: 1 }, cart: {} },
      });
      const orders = [];
      for (const restaurant_id of new Set(
        s.items.map((i) => i.restaurant_id),
      )) {
        const items = s.items.filter((i) => i.restaurant_id === restaurant_id);
        const sub = summary({
          ...u,
          cart: Object.fromEntries(items.map((i) => [i.id, i.quantity])),
        });
        const restaurant = findR(restaurant_id);
        const delivery = {
          city: p.city,
          pickup: [restaurant.lat, restaurant.lng],
          destination: [p.lat ?? cities[p.city][0], p.lng ?? cities[p.city][1]],
          center: p.lat == null && p.lng == null,
          name: restaurant.name,
          address: p.address,
        };
        const o = await tx.order.create({
          data: {
            userId: uid,
            summary: {
              ...sub,
              delivery,
              address: p.address,
              checkout_id: c.id,
            },
          },
        });
        orders.push({
          order_id: o.id,
          status: o.status,
          delivery,
          created: o.created.toISOString(),
          ...sub,
        });
      }
      return {
        order_id: orders[0].order_id,
        status: orders[0].status,
        orders,
        ...s,
      };
    }
    const where = { id: a.order_id, userId: uid };
    if (key === "cancel_order")
      check(
        (
          await tx.order.updateMany({
            where: { ...where, ...cancellable() },
            data: { status: "CANCELLED" },
          })
        ).count,
        "CANNOT_CANCEL",
      );
    const o = await tx.order.findFirst({ where });
    if (!o) throw Error("ORDER_NOT_FOUND");
    return {
      order_id: o.id,
      status: deliveryStatus(o),
      created: o.created.toISOString(),
      ...(o.summary as any),
    };
  });
}
// A declined preview may roll back only the exact revision presented to this user.
export async function decline(
  uid: string,
  id: string,
  undo?: { id: string; quantity: number },
) {
  return db.$transaction(async (tx) => {
    const c = await tx.confirmation.findFirst({
      where: { userId: uid, id, used: false },
    });
    if (!c) return false;
    const u = await tx.user.findUniqueOrThrow({ where: { id: uid } });
    if (u.rev !== c.rev) return false;
    const cart = { ...(u.cart as Record<string, number>) };
    if (undo) {
      if (undo.quantity) cart[undo.id] = undo.quantity;
      else delete cart[undo.id];
    }
    const updated = await tx.user.updateMany({
      where: { id: uid, rev: c.rev },
      data: { cart, rev: { increment: 1 } },
    });
    return !!updated.count;
  });
}

// Keep cancellation atomic even when the service slept through the cutoff.
export function cancellable() {
  return {
    status: { in: ["PLACED", "ACCEPTED"] },
    created: { gt: new Date(Date.now() - 30_000) },
  };
}
export function deliveryStatus(order: { created: Date; status: string }) {
  if (order.status === "CANCELLED") return order.status;
  const stages = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
  const elapsed = Math.floor((Date.now() - order.created.getTime()) / 15_000);
  return stages[Math.min(4, Math.max(0, stages.indexOf(order.status), elapsed))];
}
