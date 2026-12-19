import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
type Row = Record<string, any>;
async function request(path: string, body?: unknown) {
  const r = await fetch(
    "/api/v1/admin/" + path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  const data = (await r.json()) as Row[] & { error?: string };
  if (!r.ok) throw Error(data.error || "Request failed");
  return data;
}
function toPence(value: string) {
  if (!/^\d{1,9}(?:\.\d{0,2})?$/.test(value)) throw Error("Invalid amount");
  const [whole, fraction = ""] = value.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}
const collections = [
  "events",
  "venues",
  "listings",
  "evidence",
  "users",
  "waitlist",
  "ledger",
  "policies",
  "evaluations",
];
function download(rows: Row[], name: string) {
  if (!rows.length) return;
  const keys = Object.keys(rows[0]);
  const quote = (value: unknown) => {
    let s =
      typeof value === "object" ? JSON.stringify(value) : String(value ?? "");
    if (/^[=+@\-\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replaceAll('"', '""') + '"';
  };
  const blob = new Blob(
    [
      [
        keys.map(quote).join(","),
        ...rows.map((r) => keys.map((k) => quote(r[k])).join(",")),
      ].join("\n"),
    ],
    { type: "text/csv" },
  );
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = name + ".csv";
  a.click();
  URL.revokeObjectURL(url);
}
export function Operations() {
  const [collection, setCollection] = useState("events"),
    [page, setPage] = useState(1),
    [search, setSearch] = useState(""),
    [sort, setSort] = useState(""),
    [message, setMessage] = useState("");
  const qc = useQueryClient();
  const { data: rows = [], error } = useQuery<Row[]>({
    queryKey: ["ops", collection, page],
    queryFn: () => request(collection + "?page=" + page),
  });
  const { register, handleSubmit, reset } = useForm<Row>();
  const filtered = rows.filter((r) =>
    JSON.stringify(r).toLowerCase().includes(search.toLowerCase()),
  );
  if (sort)
    filtered.sort((a, b) =>
      String(a[sort] ?? "").localeCompare(String(b[sort] ?? ""), undefined, {
        numeric: true,
      }),
    );
  async function submit(v: Row) {
    try {
      if (collection === "policies") {
        if (
          v.status === "sandbox" &&
          !window.confirm(
            "Activate this policy in the sandbox on its effective date?",
          )
        )
          return;
        await request("policies", {
          id: v.policyId,
          effective: v.effective,
          status: v.status,
          config: {
            feePayer: "none",
            platformFeeLimit: 0,
            purchaseLimit: Number(v.limit),
            eligibleFeeCategories: v.includeFees ? ["mandatory"] : [],
            requireEvidence: true,
            transferMethod: "synthetic",
            refundRequiredOnFailure: true,
            sourceReferences: String(v.sources || "")
              .split("\n")
              .map((s: string) => s.trim())
              .filter(Boolean),
            assumptions: v.assumptions,
          },
        });
      } else if (collection === "venues")
        await request("venues", { name: v.name, city: v.city });
      else
        await request("events", {
          title: v.title,
          category: v.category,
          venueId: Number(v.venueId),
          starts: new Date(v.starts).toISOString(),
          art: v.art,
          description: v.description,
          price: toPence(v.price),
          fees: toPence(v.fees),
        });
      setMessage("Record created");
      reset();
      await qc.invalidateQueries({ queryKey: ["ops"] });
      await qc.invalidateQueries({ queryKey: ["events"] });
    } catch (e) {
      setMessage(String(e));
    }
  }
  return (
    <section>
      <h2>Marketplace records</h2>
      <div className="line">
        <label>
          Collection{" "}
          <select
            value={collection}
            onChange={(e) => {
              setCollection(e.target.value);
              setPage(1);
              setSort("");
              setSearch("");
              setMessage("");
            }}
          >
            {collections.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label>
          Filter this page{" "}
          <input value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <label>
          Sort{" "}
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="">Default</option>
            {Object.keys(rows[0] || {}).map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <button onClick={() => download(filtered, collection)}>
          Export CSV
        </button>
      </div>
      {error && <p role="alert">Could not load records.</p>}
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              {Object.keys(rows[0] || {}).map((k) => (
                <th key={k}>{k}</th>
              ))}
              {collection === "evidence" && <th>Document</th>}
            </tr>
          </thead>
          <tbody>
            {filtered.map((r, i) => (
              <tr key={r.id ?? i}>
                {Object.entries(r).map(([k, v]) => (
                  <td key={k}>
                    {typeof v === "object"
                      ? JSON.stringify(v)
                      : String(v ?? "")}
                  </td>
                ))}
                {collection === "evidence" && (
                  <td>
                    <a href={"/api/v1/evidence/" + r.id}>Download</a>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="pagination">
        <button disabled={page === 1} onClick={() => setPage(page - 1)}>
          Previous
        </button>{" "}
        Page {page}{" "}
        <button disabled={rows.length < 100} onClick={() => setPage(page + 1)}>
          Next
        </button>
      </div>
      {(collection === "venues" || collection === "events") && (
        <form className="form" onSubmit={handleSubmit(submit)}>
          <h3>Create {collection === "venues" ? "venue" : "event"}</h3>
          {collection === "venues" ? (
            <>
              <label>
                Name <input required {...register("name")} />
              </label>
              <label>
                City{" "}
                <input required defaultValue="London" {...register("city")} />
              </label>
            </>
          ) : (
            <>
              <label>
                Title <input required {...register("title")} />
              </label>
              <label>
                Category{" "}
                <select {...register("category")}>
                  {[
                    "Live music",
                    "Theatre",
                    "Comedy",
                    "Festivals",
                    "Performing arts",
                    "Cultural events",
                  ].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label>
                Venue ID{" "}
                <input
                  required
                  type="number"
                  min="1"
                  {...register("venueId")}
                />
              </label>
              <label>
                Start time{" "}
                <input required type="datetime-local" {...register("starts")} />
              </label>
              <label>
                Artwork{" "}
                <select {...register("art")}>
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <option key={n} value={"/art/" + n + ".jpg"}>
                      Artwork {n}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Original price (£)
                <input
                  required
                  type="number"
                  min="0"
                  step=".01"
                  {...register("price")}
                />
              </label>
              <label>
                Mandatory fees (£)
                <input
                  required
                  type="number"
                  min="0"
                  step=".01"
                  {...register("fees")}
                />
              </label>
              <label>
                Description{" "}
                <input required minLength={10} {...register("description")} />
              </label>
            </>
          )}
          <button className="primary">Create record</button>
        </form>
      )}
      {collection === "policies" && (
        <form className="form" onSubmit={handleSubmit(submit)}>
          <h3>Create policy version</h3>
          <label>
            Version ID{" "}
            <input
              required
              pattern="[a-z0-9-]{3,60}"
              {...register("policyId")}
            />
          </label>
          <label>
            Effective date{" "}
            <input required type="date" {...register("effective")} />
          </label>
          <label>
            Status{" "}
            <select {...register("status")}>
              <option value="proposed">Proposed</option>
              <option value="sandbox">Sandbox</option>
            </select>
          </label>
          <label>
            Purchase limit{" "}
            <input
              required
              type="number"
              min="1"
              max="100"
              defaultValue="4"
              {...register("limit")}
            />
          </label>
          <label>
            <input
              type="checkbox"
              defaultChecked
              {...register("includeFees")}
            />{" "}
            Include mandatory original fees
          </label>
          <label>
            Source URLs, one per line <textarea {...register("sources")} />
          </label>
          <label>
            Assumptions{" "}
            <textarea required minLength={10} {...register("assumptions")} />
          </label>
          <p>
            Sandbox policies use synthetic transfers and zero platform fees.
          </p>
          <button className="primary">Save version</button>
        </form>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
