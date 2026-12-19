import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@facevalue/ui/dialog";
import { Button } from "@facevalue/ui/button";
import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  createRouter,
  createRootRoute,
  createRoute,
  RouterProvider,
  Outlet,
  useNavigate,
} from "@tanstack/react-router";
import {
  ArrowUpRight,
  ArrowRight,
  Search,
  MapPin,
  CalendarDays,
  Bookmark,
  Music2,
  Ticket,
  ShieldCheck,
  SlidersHorizontal,
  Menu,
  ChevronDown,
  Mic2,
  Drama,
  PartyPopper,
  Palette,
  Music,
  Globe,
  UserRound,
} from "lucide-react";
import { motion } from "motion/react";
import { useForm } from "react-hook-form";
import "./style.css";
type Row = Record<string, any>;
async function api(path: string, body?: unknown) {
  const r = await fetch(
    "/api/v1" + path,
    body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  const j: any = await r.json();
  if (!r.ok) throw Error(j.error || "Request failed");
  return j;
}
const money = (n: number) => "£" + (n / 100).toFixed(2);
const date = (s: string) =>
  new Date(s).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "Europe/London",
  });
const cats = [
  ["All events", Globe],
  ["Live music", Music2],
  ["Theatre", Drama],
  ["Comedy", Mic2],
  ["Festivals", PartyPopper],
  ["Performing arts", Palette],
  ["Cultural events", Music],
] as const;
const client = new QueryClient();
function Shell() {
  const qc = useQueryClient(),
    navigate = useNavigate();
  const { data: user } = useQuery({
    queryKey: ["me"],
    queryFn: () => api("/auth/me"),
  });
  const [modal, setModal] = useState(false),
    [menu, setMenu] = useState(false),
    [error, setError] = useState("");
  async function login(account: string) {
    try {
      await api("/auth/login", { account });
      await qc.invalidateQueries();
      setModal(false);
      setMenu(false);
    } catch (e) {
      setError(String(e));
    }
  }
  return (
    <>
      <header>
        <div className="nav wrap">
          <a
            className="brand"
            href="/"
            onClick={(e) => {
              e.preventDefault();
              navigate({ to: "/" });
            }}
          >
            <span className="mark">
              <Ticket size={23} />
            </span>
            FaceValue<span className="branddot">.</span>
          </a>
          <nav>
            <button onClick={() => navigate({ to: "/" })}>
              Explore events
            </button>
            <button onClick={() => navigate({ to: "/transparency" })}>
              Transparency
            </button>
          </nav>
          <div className="navright">
            <span className="location">
              <MapPin size={15} /> London
            </span>
            <span className="divider" />
            {user ? (
              <button className="outline" onClick={() => setMenu(!menu)}>
                <UserRound size={16} />
                {user.name}
                <ChevronDown size={15} />
              </button>
            ) : (
              <button className="outline" onClick={() => setModal(true)}>
                Sign in <ArrowUpRight size={16} />
              </button>
            )}
            <button
              className="mobile"
              onClick={() => setMenu(!menu)}
              aria-label="Menu"
            >
              <Menu />
            </button>
          </div>
        </div>
        {menu && (
          <div className="dropdown">
            <button
              onClick={() => {
                navigate({ to: "/" });
                setMenu(false);
              }}
            >
              Explore events
            </button>
            <button
              onClick={() => {
                navigate({ to: "/transparency" });
                setMenu(false);
              }}
            >
              Transparency
            </button>
            {user ? (
              <>
                <button
                  onClick={() => {
                    navigate({ to: "/dashboard" });
                    setMenu(false);
                  }}
                >
                  My dashboard
                </button>
                {user.role === "admin" && (
                  <button
                    onClick={() => {
                      navigate({ to: "/admin" });
                      setMenu(false);
                    }}
                  >
                    Operations console
                  </button>
                )}
                <button
                  onClick={async () => {
                    await api("/auth/logout", {});
                    await qc.invalidateQueries();
                    setMenu(false);
                  }}
                >
                  Sign out
                </button>
              </>
            ) : (
              <button
                onClick={() => {
                  setModal(true);
                  setMenu(false);
                }}
              >
                Sign in
              </button>
            )}
          </div>
        )}
      </header>
      <Outlet />
      <footer className="wrap">
        <span>
          FaceValue<span className="branddot">.</span>{" "}
          <small>Tickets belong to fans.</small>
        </span>
        <button onClick={() => navigate({ to: "/dashboard" })}>
          My dashboard <ArrowRight size={15} />
        </button>
      </footer>
      <Dialog open={modal} onOpenChange={setModal}>
        <DialogContent className="fv-dialog">
          <DialogTitle>Enter the sandbox</DialogTitle>
          <DialogDescription>
            Choose a synthetic account to explore the exchange.
          </DialogDescription>
          {["buyer", "seller", "admin"].map((a) => (
            <Button
              variant="outline"
              className="wide"
              key={a}
              onClick={() => login(a)}
            >
              {a} account <ArrowRight size={16} />
            </Button>
          ))}
          {error && <p role="alert">{error}</p>}
        </DialogContent>
      </Dialog>
    </>
  );
}
function Home() {
  const [category, setCategory] = useState("All events"),
    [search, setSearch] = useState(""),
    [page, setPage] = useState(1),
    [filters, setFilters] = useState(false),
    [from, setFrom] = useState(""),
    [venue, setVenue] = useState(""),
    [available, setAvailable] = useState(false);
  const navigate = useNavigate();
  const {
    data: events = [],
    isLoading,
    error,
  } = useQuery<Row[]>({
    queryKey: ["events", category, search, page, from, venue, available],
    queryFn: () =>
      api(
        "/events?" +
          new URLSearchParams({
            category: category === "All events" ? "" : category,
            q: search,
            page: String(page),
            from,
            venue,
            available: available ? "1" : "",
          }),
      ),
  });
  const [notice, setNotice] = useState("");
  async function save(id: number) {
    try {
      await api("/saved/" + id, {});
      setNotice("Saved events updated");
    } catch {
      setNotice("Sign in to save events");
    }
  }
  return (
    <main className="wrap">
      <section
        className="hero"
        style={{
          backgroundImage:
            "linear-gradient(90deg,rgba(13,17,15,.96) 0%,rgba(13,17,15,.80) 35%,rgba(13,17,15,.13) 75%),linear-gradient(0deg,rgba(13,17,15,.55),transparent 60%),url('/art/3.jpg')",
        }}
      >
        <div className="heroText">
          <div className="eyebrow">
            <span className="pulse" /> THE FAN EXCHANGE
          </div>
          <h1>
            Tickets belong
            <br />
            to <em>fans.</em>
          </h1>
          <p>
            Discover unforgettable nights. Buy and sell tickets at a fair price,
            with every fee upfront.
          </p>
          <button
            className="primary"
            onClick={() =>
              document
                .getElementById("discover")
                ?.scrollIntoView({ behavior: "smooth" })
            }
          >
            Explore events <ArrowRight size={19} />
          </button>
        </div>
        <div className="heroTag">
          <ShieldCheck size={17} /> Fair-price exchange
        </div>
        <span className="heroIndex">LONDON / UK</span>
      </section>
      <div className="searchbar">
        <Search size={21} />
        <input
          aria-label="Search events"
          placeholder="Search events or venues"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        <span className="searchSep" />
        <button onClick={() => setFilters(!filters)}>
          <SlidersHorizontal size={18} /> Filters <ChevronDown size={15} />
        </button>
      </div>
      {filters && (
        <div className="filters">
          <label>
            From date{" "}
            <input
              type="date"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                setPage(1);
              }}
            />
          </label>
          <label>
            Venue{" "}
            <input
              placeholder="Exact venue name"
              value={venue}
              onChange={(e) => {
                setVenue(e.target.value);
                setPage(1);
              }}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={available}
              onChange={(e) => {
                setAvailable(e.target.checked);
                setPage(1);
              }}
            />{" "}
            Available only
          </label>
        </div>
      )}
      <section id="discover">
        <div className="sectionHead">
          <div>
            <div className="eyebrow muted">LONDON COLLECTION</div>
            <h2>Discover events</h2>
          </div>
          <span className="sandbox">
            <span className="pulse" /> Sandbox catalogue
          </span>
        </div>
        <div className="categories">
          {cats.map(([name, Icon]) => (
            <button
              key={name}
              className={category === name ? "active" : ""}
              onClick={() => {
                setCategory(name);
                setPage(1);
              }}
            >
              <Icon size={17} />
              {name}
            </button>
          ))}
        </div>
        {notice && (
          <p role="status" onClick={() => setNotice("")}>
            {notice}
          </p>
        )}
        {isLoading && <p>Loading events…</p>}
        {error && <p role="alert">Could not load events.</p>}
        <div className="grid">
          {events.map((e, i) => (
            <motion.article
              className="event"
              key={e.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: Math.min(i * 0.025, 0.2) }}
            >
              <div
                className="photo"
                style={{ backgroundImage: "url(" + e.art + ")" }}
              >
                <button
                  className="bookmark"
                  aria-label={"Save " + e.title}
                  onClick={() => save(e.id)}
                >
                  <Bookmark size={18} />
                </button>
                <span className="categoryLabel">{e.category}</span>
              </div>
              <button
                className="eventBody"
                onClick={() =>
                  navigate({ to: "/events/$id", params: { id: String(e.id) } })
                }
              >
                <span className="eventDate">
                  <CalendarDays size={15} /> {date(e.starts)} · 19:30
                </span>
                <strong>{e.title}</strong>
                <span className="venue">
                  <MapPin size={15} /> {e.venue}, London
                </span>
                <span className="cardBottom">
                  <span>
                    {e.available
                      ? "From " + money(e.price + e.fees)
                      : "Sold out · Waitlist"}
                  </span>
                  <ArrowUpRight size={18} />
                </span>
              </button>
            </motion.article>
          ))}
        </div>
        {!isLoading && !events.length && <p>No events match your filters.</p>}
        <div className="pagination">
          <button disabled={page === 1} onClick={() => setPage(page - 1)}>
            Previous
          </button>
          <span>Page {page}</span>
          <button
            disabled={events.length < 12}
            onClick={() => setPage(page + 1)}
          >
            Next
          </button>
        </div>
      </section>
    </main>
  );
}
function Detail() {
  const path = location.pathname.split("/").pop()!,
    { data, isLoading } = useQuery<Row>({
      queryKey: ["event", path],
      queryFn: () => api("/events/" + path),
    });
  const qc = useQueryClient(),
    [msg, setMsg] = useState("");
  async function act(p: string, b: unknown) {
    try {
      await api(p, b);
      setMsg("Sandbox action completed");
      await qc.invalidateQueries();
    } catch (e) {
      setMsg(String(e));
    }
  }
  if (isLoading || !data) return <main className="wrap">Loading event…</main>;
  const e = data.event;
  return (
    <main className="wrap inner">
      <a href="/">← Explore events</a>
      <div
        className="detailPhoto"
        style={{ backgroundImage: "url(" + e.art + ")" }}
      />
      <div className="eyebrow">{e.category}</div>
      <h1>{e.title}</h1>
      <p>
        <MapPin size={18} /> {e.venue}, London · {date(e.starts)} · 19:30
      </p>
      <p>{e.description}</p>
      <h2>Available tickets</h2>
      <p>
        General admission · Original price {money(e.price)} + mandatory fees{" "}
        {money(e.fees)}. Maximum one ticket per listing. Sandbox transfers only.
      </p>
      {msg && <p role="status">{msg}</p>}
      {data.listings.length ? (
        data.listings.map((l: Row) => (
          <div className="line" key={l.id}>
            <span>Verified · {money(l.price)} total</span>
            <button
              className="primary"
              onClick={() =>
                act("/checkout", { listingId: l.id, key: crypto.randomUUID() })
              }
            >
              Purchase <ArrowRight size={16} />
            </button>
          </div>
        ))
      ) : (
        <button
          className="primary"
          onClick={() => act("/waitlists", { typeId: e.type_id })}
        >
          Join FIFO waitlist
        </button>
      )}
    </main>
  );
}
function Dashboard() {
  const qc = useQueryClient(),
    { data, error } = useQuery<Row>({
      queryKey: ["dashboard"],
      queryFn: () => api("/dashboard"),
    });
  const [msg, setMsg] = useState("");
  async function act(path: string, b: unknown) {
    try {
      await api(path, b);
      setMsg("Saved");
      await qc.invalidateQueries();
    } catch (e) {
      setMsg(String(e));
    }
  }
  return (
    <main className="wrap inner">
      <div className="eyebrow">YOUR WORKSPACE</div>
      <h1>Dashboard</h1>
      {error && <p>Sign in using the header to access your dashboard.</p>}
      {msg && <p role="status">{msg}</p>}
      {data && (
        <>
          <h2>Transactions</h2>
          {data.orders.length ? (
            data.orders.map((o: Row) => (
              <div className="line" key={o.id}>
                <span>
                  {o.title} · {o.status.replaceAll("_", " ")} · {money(o.price)}
                </span>
                {[
                  ["transfer", "Initiate transfer"],
                  ["confirm", "Confirm receipt"],
                  ["dispute", "Report problem"],
                ].map(([action, label]) => (
                  <button
                    key={action}
                    onClick={() =>
                      act("/orders/" + o.id + "/action", { action })
                    }
                  >
                    {label}
                  </button>
                ))}
              </div>
            ))
          ) : (
            <p>No transactions yet.</p>
          )}
          <h2>Waitlists & offers</h2>
          {data.queue.map((w: Row) => (
            <div className="line" key={w.id}>
              {w.title} · {w.status}
              {w.listing_id && (
                <>
                  <button
                    onClick={() =>
                      act("/checkout", {
                        listingId: w.listing_id,
                        key: crypto.randomUUID(),
                      })
                    }
                  >
                    Accept offer
                  </button>
                  <button
                    onClick={() =>
                      act("/offers/" + w.offer_id + "/decline", {})
                    }
                  >
                    Decline
                  </button>
                </>
              )}
            </div>
          ))}
          <h2>Your listings</h2>
          {data.listings.map((l: Row) => (
            <div className="line" key={l.id}>
              {l.title} · {money(l.price)} · {l.status}
            </div>
          ))}
          <h2>Saved events</h2>
          {data.saved.length ? (
            data.saved.map((e: Row) => (
              <div className="line" key={e.id}>
                <a href={"/events/" + e.id}>
                  {e.title} <ArrowUpRight size={16} />
                </a>
                <button onClick={() => act("/saved/" + e.id, {})}>
                  Remove
                </button>
              </div>
            ))
          ) : (
            <p>No saved events yet.</p>
          )}
          <h2>List a ticket</h2>
          <ListingWizard
            inventory={data.inventory}
            publish={(v) => act("/listings", v)}
          />
        </>
      )}
    </main>
  );
}
function ListingWizard({
  inventory,
  publish,
}: {
  inventory: Row[];
  publish: (v: unknown) => Promise<void>;
}) {
  const [step, setStep] = useState(0),
    [selected, setSelected] = useState<Row | null>(null),
    [amount, setAmount] = useState("");
  const { register, handleSubmit } = useForm<{
    ticket: string;
    price: string;
  }>();
  const [query, setQuery] = useState(""),
    [uploadMessage, setUploadMessage] = useState("");
  async function upload(file: File) {
    if (!selected) return;
    const form = new FormData();
    form.append("file", file);
    try {
      const r = await fetch("/api/v1/tickets/" + selected.id + "/evidence", {
        method: "POST",
        body: form,
      });
      setUploadMessage(r.ok ? "Evidence stored privately" : "Upload rejected");
    } catch {
      setUploadMessage("Upload failed");
    }
  }
  const ceiling = selected ? selected.price + selected.fees : 0;
  async function submit(v: { ticket: string; price: string }) {
    if (step === 0) {
      setSelected(inventory.find((k) => k.id === v.ticket) || null);
      setStep(1);
    } else if (step === 1) {
      setAmount(v.price);
      setStep(2);
    } else if (selected) {
      await publish({
        typeId: selected.type_id,
        price: Math.round(Number(amount) * 100),
        reference: selected.reference,
      });
      setStep(0);
    }
  }
  return (
    <form className="form" onSubmit={handleSubmit(submit)}>
      <p>
        Step {step + 1} of 3 ·{" "}
        {
          ["Select verified ticket", "Set resale price", "Review publication"][
            step
          ]
        }
      </p>
      {step === 0 && (
        <>
          <label>
            Search inventory{" "}
            <input value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <label>
            Verified ticket{" "}
            <select required {...register("ticket")}>
              <option value="">Select a ticket</option>
              {inventory
                .filter((k) =>
                  k.title.toLowerCase().includes(query.toLowerCase()),
                )
                .map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.title} · {money(k.price + k.fees)}
                  </option>
                ))}
            </select>
          </label>
          {!inventory.length && (
            <p>No unlisted verified tickets in this account.</p>
          )}
        </>
      )}
      {step === 1 && (
        <>
          <p>{selected?.title} · General admission</p>
          <p>
            Original {money(selected?.price || 0)} +{" "}
            {money(selected?.fees || 0)} mandatory fees. Maximum{" "}
            {money(ceiling)}.
          </p>
          <label>
            Resale price (£){" "}
            <input
              required
              type="number"
              min="0"
              step=".01"
              max={ceiling / 100}
              {...register("price")}
            />
          </label>
        </>
      )}
      {step === 1 && (
        <>
          <label>
            Optional purchase evidence{" "}
            <input
              type="file"
              accept="application/pdf,image/jpeg,image/png"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void upload(f);
              }}
            />
          </label>
          {uploadMessage && <p role="status">{uploadMessage}</p>}
        </>
      )}
      {step === 2 && (
        <>
          <p>{selected?.title} · Verified sandbox ownership</p>
          <p>
            Resale {money(Math.round(Number(amount) * 100))} · Platform fee
            £0.00 · Seller proceeds {money(Math.round(Number(amount) * 100))}
          </p>
          <p>Policy uk-sandbox-v1</p>
        </>
      )}
      <button className="primary" disabled={step === 0 && !inventory.length}>
        {["Continue", "Review", "Publish listing"][step]}
      </button>
      {step > 0 && (
        <button type="button" onClick={() => setStep(step - 1)}>
          Back
        </button>
      )}
    </form>
  );
}
function Transparency() {
  const { data } = useQuery<Row>({
    queryKey: ["transparency"],
    queryFn: () => api("/transparency"),
  });
  return (
    <main className="wrap inner">
      <div className="eyebrow">MARKETPLACE REPORT</div>
      <h1>Transparency</h1>
      <p>
        All-time sandbox activity. Counts reflect persisted marketplace records.
      </p>
      <div className="metrics">
        {[
          ["completed", "Completed transfers"],
          ["blocked", "Blocked price attempts"],
          ["waitlist", "Waitlist entries"],
          ["disputes", "Open disputes"],
        ].map(([key, label]) => (
          <div className="line" key={key}>
            <strong>{data?.[key] ?? "—"}</strong>
            <span>{label}</span>
          </div>
        ))}
      </div>
    </main>
  );
}
function Admin() {
  const qc = useQueryClient(),
    { data, error } = useQuery<Row>({
      queryKey: ["admin"],
      queryFn: () => api("/admin"),
    });
  const [msg, setMsg] = useState("");
  async function resolve(id: string) {
    try {
      await api("/orders/" + id + "/action", { action: "resolve" });
      setMsg("Dispute refunded in sandbox");
      await qc.invalidateQueries();
    } catch (e) {
      setMsg(String(e));
    }
  }
  async function expire(offerId: string) {
    try {
      await api("/admin/expire-offer", { offerId });
      setMsg("Offer expired and queue advanced");
      await qc.invalidateQueries();
    } catch (e) {
      setMsg(String(e));
    }
  }
  return (
    <main className="wrap inner">
      <div className="eyebrow">MARKETPLACE OPERATIONS</div>
      <h1>Operations console</h1>
      {error && <p role="alert">Administrator access required.</p>}
      {msg && <p role="status">{msg}</p>}
      {data && (
        <>
          <h2>Transactions</h2>
          {data.orders.map((o: Row) => (
            <div className="line" key={o.id}>
              {o.title} · {o.status}
              {o.status === "disputed" && (
                <button onClick={() => resolve(o.id)}>
                  Resolve with sandbox refund
                </button>
              )}
            </div>
          ))}
          <h2>Sandbox controls</h2>
          <p>Simulate the expiration of an active offer.</p>
          {data.offers.map((f: Row) => (
            <div className="line" key={f.id}>
              {new Date(f.expires).toLocaleString()}
              <button onClick={() => expire(f.id)}>Expire offer</button>
            </div>
          ))}
          <h2>Audit trail</h2>
          {data.audit.map((a: Row) => (
            <div className="line" key={a.id}>
              {new Date(a.created).toLocaleString()} · {a.action} · {a.detail}
            </div>
          ))}
        </>
      )}
    </main>
  );
}
const root = createRootRoute({ component: Shell });
const routes = [
  createRoute({ getParentRoute: () => root, path: "/admin", component: Admin }),
  createRoute({ getParentRoute: () => root, path: "/", component: Home }),
  createRoute({
    getParentRoute: () => root,
    path: "/events/$id",
    component: Detail,
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/dashboard",
    component: Dashboard,
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/transparency",
    component: Transparency,
  }),
];
const router = createRouter({ routeTree: root.addChildren(routes) });
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
);
