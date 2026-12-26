"use client";
import dynamic from "next/dynamic";
import type { Point } from "../locations";
const DeliveryMap = dynamic(() => import("./DeliveryMap"), { ssr: false });
const PinPicker = dynamic(
  () => import("./DeliveryMap").then((m) => m.PinPicker),
  { ssr: false },
);
import { useEffect, useState, useRef } from "react";
import {
  Sparkles,
  MapPin,
  ShoppingBag,
  Mic,
  ArrowUp,
  Clock3,
  UserRound,
  Plus,
  Minus,
  History,
  Volume2,
  Leaf,
  ArrowRight,
  Flame,
  IndianRupee,
  Check,
  X,
  RotateCcw,
} from "lucide-react";
const initial = {
  city: "Bengaluru",
  diet: "veg",
  budget: 500,
  address: "City centre",
  allergens: [],
};
const cities = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
function Bowl() {
  return (
    <svg className="bowl" viewBox="0 0 300 215" aria-hidden>
      <ellipse
        cx="155"
        cy="193"
        rx="100"
        ry="10"
        fill="#ab421f"
        opacity=".15"
      />
      <g stroke="#48291a" strokeWidth="6" strokeLinecap="round">
        <path d="M145 135L235 16M163 137L269 32" />
      </g>
      <ellipse cx="146" cy="119" rx="114" ry="32" fill="#89342a" />
      <g stroke="#264e37" strokeWidth="3" fill="#7aaa48">
        <path d="M88 130Q8 65 46 53Q63 47 75 68Q80 28 101 50L112 103Z" />
        <path d="M191 125Q191 70 217 81Q246 42 257 72Q260 90 228 127Z" />
      </g>
      <g stroke="#bb6b13" strokeWidth="3" fill="#ffbe3b">
        {Array.from({ length: 10 }, (_, i) => (
          <path
            key={i}
            d={
              "M" +
              (63 + i * 9) +
              " 125q5 -" +
              (70 + (i % 3) * 8) +
              " 73 -14l8 18Z"
            }
          />
        ))}
      </g>
      <g transform="rotate(-18 123 86)">
        <ellipse
          cx="121"
          cy="86"
          rx="44"
          ry="34"
          fill="#fffceb"
          stroke="#623828"
          strokeWidth="3"
        />
        <circle cx="121" cy="87" r="20" fill="#ff9d10" />
        <path
          d="M108 84q2 -9 11 -10"
          stroke="white"
          strokeWidth="4"
          fill="none"
          strokeLinecap="round"
        />
      </g>
      <g fill="#f45028" stroke="#80351b" strokeWidth="2">
        <circle cx="64" cy="105" r="16" />
        <circle cx="205" cy="108" r="15" />
      </g>
      <path
        d="M30 118Q143 141 262 118Q244 191 146 197Q52 193 30 118"
        fill="#fff8e4"
        stroke="#492b1f"
        strokeWidth="4"
      />
      <path
        d="M42 140Q149 167 249 140"
        fill="none"
        stroke="#ff632f"
        strokeWidth="9"
      />
      <path
        d="M122 167q6 -8 12 0m24 0q6 -8 12 0m-32 5q8 10 16 0"
        stroke="#48291a"
        strokeWidth="4"
        fill="none"
        strokeLinecap="round"
      />
      <path
        fill="#fff"
        d="M22 19l6 14 13 5-13 5-6 14-5-14-13-5 13-5zM273 127l5 13 13 4-13 4-5 13-4-13-13-4 13-4z"
      />
    </svg>
  );
}
export default function Page() {
  const [token, T] = useState(""),
    [p, P] = useState<any>(initial),
    [cart, C] = useState<any>({ items: [], total: 0 }),
    [msgs, M] = useState<any[]>([]),
    [msg, Q] = useState(""),
    [busy, B] = useState(false),
    [modal, D] = useState(""),
    [error, E] = useState(""),
    [orders, O] = useState<any[]>([]),
    [live, L] = useState<any>(),
    [trace, F] = useState<string[]>([]);
  const [group, G] = useState(""),
    [shared, S] = useState<any>();
  const [mapped, setMapped] = useState<any>();
  const [pin, setPin] = useState<Point>();
  const [address, setAddress] = useState("");
  const [pinCity, setPinCity] = useState("");
  const [picker, setPicker] = useState(false);
  function openMap(o?: any) {
    setMapped(o);
    D(o ? "Delivery map" : "Demo map");
  }
  useEffect(() => {
    if (modal === "Preferences" || modal === "Create account") {
      setAddress(p.address);
      setPinCity(p.city);
      setPin(p.lat != null && p.lng != null ? [p.lat, p.lng] : undefined);
      setPicker(false);
    }
  }, [modal]);
  const end = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<any[]>([]);
  const [limit, setLimit] = useState<number>();
  const [restaurants, setRestaurants] = useState<any[]>([]),
    [restaurant, setRestaurant] = useState("");
  async function choose(dish?: any, restaurantId?: string) {
    if (busy) return;
    B(true);
    E("");
    try {
      await stream(
        "chat",
        {
          message: dish
            ? "add dish " + dish.id
            : restaurantId
              ? "show menu " + restaurantId
              : "show menu",
        },
        (event) => {
          if (event.text) E(event.text);
          if (event.menu) {
            setMenu(event.menu);
            setRestaurants(event.restaurants);
            setRestaurant(event.restaurant_id);
            setLimit(event.limit);
            D("Add more dishes");
          }
          if (event.cart) {
            C(event.cart);
            setLimit(event.limit);
          }
        },
      );
      M((old) => old.map((x) => ({ ...x, confirm: false })));
    } catch (e: any) {
      E(e.message);
    } finally {
      B(false);
    }
  }
  function addButton(d: any) {
    const existing = cart.items.find((i: any) => i.id === d.id);

    return (
      <button disabled={busy} onClick={() => choose(d)}>
        <Plus />
        {existing ? existing.quantity + " in cart" : "Add"}
      </button>
    );
  }
  async function api(
    path: string,
    body?: any,
    method = body ? "POST" : "GET",
    key = token,
  ) {
    const res = await fetch("/api/" + path, {
      method,
      headers: {
        authorization: "Bearer " + key,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      if (res.status === 401) logout();
      throw Error((await res.json()).error || "Please sign in again");
    }
    return res.json();
  }
  function logout() {
    G("");
    S(null);
    location.hash = "";
    localStorage.removeItem("twiggy");
    T("");
    P(initial);
    M([]);
    C({ items: [], total: 0 });
    L(null);
    D("");
    O([]);
  }
  async function init(key: string) {
    const [profile, cart, history] = await Promise.all(
      ["profile", "cart", "orders"].map((path) =>
        api(path, undefined, "GET", key),
      ),
    );
    P(profile);
    C(cart);
    O(history);
    T(key);
    localStorage.setItem("twiggy", key);
    D("");
    E("");
    if (location.hash.startsWith("#join=")) {
      G(location.hash.slice(6));
      D("Group cart");
    }

    // A new page has no active conversation. Past deliveries stay in Orders.
    L(null);
  }
  useEffect(() => {
    const k = localStorage.getItem("twiggy");
    if (k) init(k).catch(() => logout());
  }, []);
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth" });
  }, [msgs, trace]);
  const ids = (live || []).map((o: any) => o.order_id || o.id).join(",");
  function updateOrder(d: any) {
    L((prev: any[]) =>
      prev?.map((o) => ((o.id || o.order_id) === d.order_id ? d : o)),
    );
  }
  useEffect(() => {
    if (!token || !ids) return;
    const abort = new AbortController();
    const list = ids.split(",");
    if (list.length <= 4)
      for (const id of list)
        stream(
          "orders/" + id + "/events",
          undefined,
          updateOrder,
          abort.signal,
        ).catch(() => {});
    const timer =
      list.length > 4
        ? setInterval(async () => {
            try {
              const rows = await api("orders");
              if (!abort.signal.aborted)
                L(rows.filter((o: any) => list.includes(o.id)));
            } catch {}
          }, 3000)
        : undefined;
    return () => {
      abort.abort();
      clearInterval(timer);
    };
  }, [ids, token]);

  const historyId =
    modal === "Delivery map" ? mapped?.order_id || mapped?.id : undefined;
  useEffect(() => {
    if (!token || !historyId || ids.split(",").includes(historyId)) return;
    const abort = new AbortController();
    stream(
      "orders/" + historyId + "/events",
      undefined,
      (d) => {
        if (!abort.signal.aborted) setMapped(d);
      },
      abort.signal,
    ).catch(() => {});
    return () => abort.abort();
  }, [token, historyId, ids]);
  async function stream(
    path: string,
    body: any,
    receive: (v: any) => void,
    signal?: AbortSignal,
  ) {
    const res = await fetch("/api/" + path, {
      signal,
      method: body ? "POST" : "GET",
      headers: {
        authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw Error("Please refresh and try again.");
    const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
    let buf = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += value;
      const lines = buf.split("\n");
      buf = lines.pop()!;
      for (const line of lines)
        if (line.trim()) receive(JSON.parse(line.replace(/^data: /, "")));
    }
  }
  const [partial, setPartial] = useState("");
  async function send(text: string) {
    if (!text.trim() || busy) return;
    B(true);
    E("");
    Q("");
    F([]);
    D("");
    if (text.trim().toLowerCase() === "new chat") {
      L(null);
      setMapped(undefined);
      text = "new chat";
    }
    M((old) => (text === "new chat" ? [] : [...old, { me: true, text }]));
    const tools: string[] = [];
    let planner = "",
      streamed = "";
    try {
      await stream("chat", { message: text }, (d) => {
        if (d.progress) setPartial(d.progress);
        if (d.delta) {
          streamed += d.delta;
          setPartial(streamed);
        }
        if (d.planner)
          planner =
            d.planner === "gemini"
              ? "Gemini 3.1 Flash-Lite"
              : d.planner === "cached"
                ? "Gemini · reused interpretation"
                : "Local rules · Gemini unavailable";
        if (d.tool) {
          tools.push(d.tool + " · " + d.ms + " ms");
          F([...tools]);
        }
        if (d.text) {
          setPartial("");
          M((old) => [...old, { ...d, tools, planner }]);
          if (d.order) L(d.order.orders || [d.order]);
        }
      });
      C(await api("cart"));
    } catch (e: any) {
      E(e.message);
    } finally {
      setPartial("");
      B(false);
      F([]);
    }
  }
  async function login(path: string, data: any) {
    B(true);
    try {
      await init((await api(path, data)).token);
    } catch (e: any) {
      E(e.message);
    } finally {
      B(false);
    }
  }
  async function change(i: any, n: number) {
    try {
      C(await api("cart/items", { dish_id: i.id, quantity: n, action: "set" }));
      M((old) => old.map((x) => ({ ...x, confirm: false })));
    } catch (e: any) {
      E(e.message);
    }
  }
  async function groupSync(dish_id?: string) {
    try {
      const data = await api("group/" + group, { dish_id });
      S(data);
      if (data.host) C(data.cart);
    } catch (e: any) {
      E(e.message);
      G("");
      S(null);
      location.hash = "";
    }
  }
  useEffect(() => {
    if (!token || !group) return;
    groupSync();
    const timer = setInterval(() => groupSync(), 5000);
    return () => clearInterval(timer);
  }, [group, token]);
  async function invite() {
    if (!group) {
      const { id } = await api("group", {});
      G(id);
    }
    D("Group cart");
  }
  function voice() {
    const Speech =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;
    if (!Speech) return E("Voice input unavailable. Use the text field.");
    const r = new Speech();
    r.lang = "en-IN";
    r.onresult = (e: any) => Q(e.results[0][0].transcript);
    r.onerror = () => E("Microphone unavailable");
    r.start();
  }
  const brand = (
    <strong className="brand">
      <i>
        <Sparkles size={22} />
      </i>
      Twiggy <em>Genie</em>
    </strong>
  );
  const warning = error && (
    <button className="warning" onClick={() => E("")}>
      {error} <X size={15} />
    </button>
  );
  const form = (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const data = {
          ...Object.fromEntries(f),
          lat: pin?.[0],
          lng: pin?.[1],
          budget: Number(f.get("budget")),
          allergens: f.getAll("allergens"),
        };
        if (modal === "Preferences") {
          try {
            await api("profile", data, "PATCH");
            await init(token);
            send("new chat");
          } catch (err: any) {
            E(err.message);
          }
        } else login(modal === "Sign in" ? "auth/login" : "auth/signup", data);
      }}
    >
      {modal !== "Preferences" && (
        <>
          <label>
            Email
            <input name="email" type="email" required />
          </label>
          <label>
            Password
            <input name="password" type="password" required minLength={8} />
          </label>
        </>
      )}
      {modal !== "Sign in" && (
        <>
          <div className="split">
            <label>
              City
              <select
                name="city"
                defaultValue={p.city}
                onChange={(e) => {
                  setAddress("City centre");
                  setPinCity(e.target.value);
                  setPin(undefined);
                  setPicker(false);
                }}
              >
                {cities.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            <label>
              Diet
              <select name="diet" defaultValue={p.diet}>
                {["veg", "jain", "eggetarian", "nonveg"].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
          </div>
          <label>
            Delivery address
            <input
              name="address"
              value={address}
              maxLength={300}
              onChange={(e) => setAddress(e.target.value)}
              required
            />
          </label>
          <div>
            <button type="button" onClick={() => setPicker(!picker)}>
              <MapPin />
              {picker ? "Hide map" : "Choose delivery pin"}
            </button>
            <small>
              {pin
                ? pin.map((n) => n.toFixed(4)).join(", ")
                : "City centre pin · Open the map to search by address"}
            </small>
            {picker && pinCity && (
              <>
                <small>Tap or drag within 20 km of the city centre.</small>
                <PinPicker
                  key={pinCity}
                  city={pinCity}
                  coords={pin}
                  onChange={setPin}
                  onAddress={setAddress}
                  initialQuery={address === "City centre" ? "" : address}
                />
              </>
            )}
            {pin && (
              <button
                type="button"
                onClick={() => {
                  setPin(undefined);
                  setAddress("City centre");
                  setPicker(false);
                }}
              >
                Reset to city centre
              </button>
            )}
          </div>
          <label>
            Default budget (₹)
            <input
              name="budget"
              type="number"
              min="1"
              defaultValue={p.budget}
              required
            />
          </label>
          Allergens
          <div className="chips">
            {[
              "peanut",
              "tree_nut",
              "dairy",
              "gluten",
              "soy",
              "egg",
              "shellfish",
            ].map((a) => (
              <label key={a}>
                <input
                  type="checkbox"
                  name="allergens"
                  value={a}
                  defaultChecked={p.allergens.includes(a)}
                />
                {a.replace("_", " ")}
              </label>
            ))}
          </div>
          {token && (
            <small>Saving preferences clears your cart and chat.</small>
          )}
        </>
      )}
      <button className="primary" disabled={busy}>
        {token ? "Save changes" : modal}
      </button>
    </form>
  );
  const bag = (
    <aside>
      <h3>
        <ShoppingBag />
        Your cart <small>{cart.items.length}</small>
      </h3>
      {!cart.items.length ? (
        <div className="empty">
          <ShoppingBag size={44} strokeWidth={1.2} />
          <b>Your cart is empty</b>
          <small>Ask Genie for a recommendation to get started.</small>
        </div>
      ) : (
        <>
          <button disabled={busy} onClick={() => choose()}>
            <Plus />
            Add more dishes
          </button>
          {cart.items.map((i: any) => (
            <div className="item" key={i.id}>
              <b>{i.name}</b>
              <small>{i.restaurant}</small>
              <div className="row">
                ₹{i.price * i.quantity}
                <div className="step">
                  <button
                    disabled={busy}
                    onClick={() => change(i, i.quantity - 1)}
                  >
                    <Minus />
                  </button>
                  {i.quantity}
                  <button
                    disabled={busy}
                    onClick={() => change(i, i.quantity + 1)}
                  >
                    <Plus />
                  </button>
                </div>
              </div>
            </div>
          ))}
          <p className="row">
            Delivery estimate <b>{cart.eta} min</b>
          </p>
          <h3 className="row">
            Total <span>₹{cart.total}</span>
          </h3>
          {cart.above_budget && <p>Above your ₹{p.budget} budget</p>}
          <button
            disabled={busy}
            className="primary"
            onClick={() => send("Preview order")}
          >
            Preview order <ArrowRight />
          </button>
        </>
      )}
      {(group || cart.items.length > 0) && (
        <button onClick={invite}>Group cart ↗</button>
      )}
      <footer>
        <Leaf size={18} /> {p.diet} · ₹{p.budget} budget
        <br />
        {p.allergens.map((x: string) => "No " + x).join(" · ")}
        <small>
          Allergy filters use menu labels. Cross-contact information is
          unavailable.
        </small>
      </footer>
    </aside>
  );
  return (
    <>
      <header>
        {brand}
        {token ? (
          <>
            <button onClick={() => D("Preferences")}>
              <MapPin />
              {p.city}
            </button>
            <span />
            <button
              title="Orders"
              onClick={async () => {
                O(await api("orders"));
                D("Order history");
              }}
            >
              <History />
              <span>Orders</span>
            </button>
            <button title="Preferences" onClick={() => D("Preferences")}>
              <UserRound />
            </button>
            <button className="mobile" onClick={() => D("Cart")}>
              <ShoppingBag />
              {cart.items.length}
            </button>
          </>
        ) : (
          <button onClick={() => D("Sign in")}>
            Sign in <ArrowRight />
          </button>
        )}
      </header>
      {!token ? (
        <main className="landing">
          <section>
            <div className="hero">
              <Bowl />
              <b>YOUR PERSONAL FOOD ASSISTANT</b>
              <h1>
                Good food is
                <br />
                one chat away.
              </h1>
              <p>
                Tell Genie what you’re craving. Find a meal that fits your
                taste, time and budget.
              </p>
              <div className="chips">
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => login("eval/token", initial)}
                >
                  Try the demo <ArrowRight />
                </button>
                <button onClick={() => D("Create account")}>
                  Create account
                </button>
              </div>
            </div>
            {!modal && warning}
          </section>
        </main>
      ) : (
        <main>
          <section className="chat">
            <div className="row">
              <h3>
                <Sparkles />
                Genie chat
              </h3>
              <button disabled={busy} onClick={() => send("new chat")}>
                <Plus />
                New chat
              </button>
            </div>
            <div className="feed">
              {!msgs.length && (
                <>
                  <div className="hero">
                    <Bowl />
                    <b>THE GENIE KITCHEN</b>
                    <h1>
                      What are you
                      <br />
                      craving today?
                    </h1>
                    <p>I’ll check your diet, budget and delivery time.</p>
                  </div>
                  <h4>Try asking Genie</h4>
                  <div className="chips">
                    {[
                      "Spicy under ₹300",
                      "Ready in 30 minutes",
                      "Dessert under ₹200",
                      new Date().getHours() < 11
                        ? "South Indian breakfast"
                        : "Biryani for dinner",
                      ...(orders.length ? ["My usual"] : []),
                    ].map((x, i) => (
                      <button key={x} disabled={busy} onClick={() => send(x)}>
                        {
                          [
                            <Flame key="a" />,
                            <Clock3 key="b" />,
                            <IndianRupee key="c" />,
                            <Sparkles key="d" />,
                            <RotateCcw key="e" />,
                          ][i]
                        }
                        {x}
                      </button>
                    ))}
                  </div>
                </>
              )}
              {msgs.map((m, i) => (
                <article key={i} className={m.me ? "me" : ""}>
                  {!m.me && (
                    <b>
                      <Sparkles size={15} /> Genie{" "}
                      <button
                        title="Read aloud"
                        onClick={() =>
                          window.speechSynthesis?.speak(
                            new SpeechSynthesisUtterance(m.text),
                          )
                        }
                      >
                        <Volume2 size={15} />
                      </button>
                    </b>
                  )}
                  {m.tools?.length > 0 && (
                    <details>
                      <summary>{m.tools.length} tool calls</summary>
                      {m.tools.join(" → ")}
                    </details>
                  )}
                  {m.planner && <small>{m.planner}</small>}
                  <p>{m.text}</p>
                  {m.alternatives && i === msgs.length - 1 && (
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() => send("Show alternatives")}
                    >
                      Show alternatives
                    </button>
                  )}
                  {m.options?.map((o: any, j: number) => (
                    <div className="option" key={o.id}>
                      <div>
                        <b>{o.name}</b>
                        <small>
                          {o.restaurant} · ★ {o.rating} · {o.eta} min
                        </small>
                        <small>
                          {o.veg_type} · Spice {o.spice_level}/5 · ₹{o.price}
                        </small>
                      </div>
                      {i === msgs.length - 1 && addButton(o)}
                    </div>
                  ))}
                  {i === msgs.length - 1 &&
                    cart.items.length > 0 &&
                    (m.options || m.confirm) && (
                      <div className="chips">
                        <button disabled={busy} onClick={() => choose()}>
                          Browse all restaurants
                        </button>
                        {!m.confirm && (
                          <button
                            disabled={busy}
                            onClick={() => send("Preview order")}
                          >
                            Review ₹{cart.total}
                          </button>
                        )}
                      </div>
                    )}
                  {m.confirm && i === msgs.length - 1 && (
                    <div className="chips">
                      <button
                        className="primary"
                        disabled={busy}
                        onClick={() => send("Yes")}
                      >
                        <Check />
                        Yes, confirm
                      </button>
                      <button disabled={busy} onClick={() => send("No")}>
                        No thanks
                      </button>
                    </div>
                  )}
                </article>
              ))}
              {busy && partial && <p aria-live="polite">{partial}</p>}
              {busy && <small>{trace.at(-1) || "Genie is thinking…"}</small>}
              <div ref={end} />
            </div>
            {!!live?.length && (
              <div style={{ maxHeight: 132, overflow: "auto" }}>
                {live.map((o: any) => {
                  const key = o.order_id || o.id;
                  return (
                    <div className="tracking" key={key}>
                      <Clock3 />
                      <span>
                        {(o.summary || o).items[0].restaurant} · ₹
                        {(o.summary || o).total}
                      </span>
                      <span>{o.status.replaceAll("_", " ")}</span>
                      {(o.summary || o).delivery &&
                        o.status !== "CANCELLED" && (
                          <button onClick={() => openMap(o)}>
                            <MapPin />
                            Track map
                          </button>
                        )}
                      {["PLACED", "ACCEPTED"].includes(o.status) && (
                        <button
                          onClick={async () => {
                            try {
                              updateOrder(
                                await api("orders/" + key + "/cancel", {}),
                              );
                            } catch (e: any) {
                              E(e.message);
                            }
                          }}
                        >
                          Cancel order
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {!modal && warning}
            <small>
              Demo chat may send messages to Gemini. Use fictional details.
            </small>
            <form
              className="composer"
              onSubmit={(e) => {
                e.preventDefault();
                send(msg);
              }}
            >
              <input
                aria-label="Message Genie"
                placeholder="Ask Genie for anything delicious…"
                value={msg}
                onChange={(e) => Q(e.target.value)}
              />
              <button type="button" title="Dictate" onClick={voice}>
                <Mic />
              </button>
              <button
                className="primary"
                aria-label="Send"
                disabled={busy || !msg.trim()}
              >
                <ArrowUp />
              </button>
            </form>
          </section>
          {bag}
        </main>
      )}
      {modal && (
        <div className="shade">
          <div className={modal.endsWith("map") ? "modal mapDialog" : "modal"}>
            <div className="row">
              <h2>{modal}</h2>
              <button
                onClick={() => {
                  D("");
                  E("");
                }}
              >
                <X />
              </button>
            </div>
            {warning}
            {modal === "Order history" && (
              <button onClick={() => openMap()}>
                <MapPin />
                Demo map
              </button>
            )}
            {modal.endsWith("map") ? (
              <DeliveryMap
                city={p.city}
                order={
                  mapped &&
                  (live?.find(
                    (o: any) =>
                      (o.order_id || o.id) === (mapped.order_id || mapped.id),
                  ) ||
                    mapped)
                }
              />
            ) : modal === "Add more dishes" ? (
              <>
                <label>
                  Restaurant
                  <select
                    disabled={busy}
                    value={restaurant}
                    onChange={(e) => choose(undefined, e.target.value)}
                  >
                    {restaurants.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} · {r.cuisine}
                      </option>
                    ))}
                  </select>
                </label>
                <small>
                  Check out together. Each restaurant delivers separately.
                </small>

                {limit && (
                  <p>
                    ₹{Math.max(0, limit - cart.total)} left of your ₹{limit}{" "}
                    limit
                  </p>
                )}
                <div className="dishList">
                  {menu.map((d) => (
                    <div className="option" key={d.id}>
                      <div>
                        <b>{d.name}</b>
                        <small>
                          ₹{d.price} · {d.eta} min · Spice {d.spice_level}/5
                        </small>
                      </div>
                      {limit && cart.total + d.price > limit ? (
                        <small>Over limit</small>
                      ) : (
                        addButton(d)
                      )}
                    </div>
                  ))}
                </div>
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => {
                    D("Cart");
                    E("");
                  }}
                >
                  View cart · {cart.items.length} dishes · ₹{cart.total}
                </button>
              </>
            ) : modal === "Group cart" ? (
              <>
                <p>
                  Share this link with friends in your city. Anyone with it can
                  add dishes for 30 minutes. Only the host can check out.
                  Editing the host cart outside this window closes the group.
                </p>
                {group && (
                  <input
                    readOnly
                    style={{ width: "100%" }}
                    onFocus={(e) => e.target.select()}
                    value={location.origin + "/#join=" + group}
                  />
                )}
                {shared && (
                  <>
                    <h3>Group total ₹{shared.cart.total}</h3>
                    {shared.cart.items.map((i: any) => (
                      <small key={i.id}>
                        {i.quantity} × {i.name}
                      </small>
                    ))}
                    {Object.entries(shared.contributions).map(([name, v]) => (
                      <p key={name}>
                        {name} added ₹{String(v)}
                      </p>
                    ))}
                    <h4>Add from the menu</h4>
                    {!shared.dishes.length && (
                      <p>No matches. Check your diet and city.</p>
                    )}
                    {shared.dishes.map((d: any) => (
                      <button key={d.id} onClick={() => groupSync(d.id)}>
                        <Plus />
                        {d.name} · ₹{d.price}
                      </button>
                    ))}
                  </>
                )}
              </>
            ) : modal === "Cart" ? (
              bag
            ) : modal === "Order history" ? (
              orders.length ? (
                orders.map((o) => (
                  <div key={o.id} className="item">
                    <b>
                      {o.summary.items[0].restaurant} · {o.status} · ₹
                      {o.summary.total}
                    </b>
                    <p>
                      {o.summary.items
                        .map((i: any) => i.name + " × " + i.quantity)
                        .join(", ")}
                    </p>
                    <small>{new Date(o.created).toLocaleString()}</small>
                    {o.summary.delivery && o.status !== "CANCELLED" && (
                      <button onClick={() => openMap(o)}>
                        <MapPin />
                        Track map
                      </button>
                    )}
                  </div>
                ))
              ) : (
                "No orders yet."
              )
            ) : (
              form
            )}
            {modal === "Preferences" && (
              <button onClick={logout}>Sign out</button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
