import { writeFileSync } from "node:fs";
const q = (s) => "'" + String(s).replaceAll("'", "''") + "'";
let sql = "";
const add = (t, vals) => {
  sql +=
    "INSERT OR IGNORE INTO " +
    (t === "users" ? "users(id,email,name,role)" : t) +
    " VALUES (" +
    vals.map((v) => (typeof v === "number" ? v : q(v))).join(",") +
    ");\n";
};
for (const [id, role] of [
  ["buyer", "buyer"],
  ["seller", "seller"],
  ["admin", "admin"],
])
  add("users", [
    id,
    id + "@facevalue.test",
    id[0].toUpperCase() + id.slice(1),
    role,
  ]);
for (let i = 1; i <= 110; i++)
  add("users", [
    "user" + i,
    "fan" + i + "@facevalue.test",
    "Fan " + i,
    "buyer",
  ]);
const venues = [
  "The Glasshouse",
  "Eastbank Hall",
  "The Lantern Room",
  "Northstar Arena",
  "Riverside Theatre",
  "Cinder Works",
  "The Velvet Stage",
  "West Yard",
  "Meridian Pavilion",
  "The Assembly",
  "Copper Hall",
  "Southbank Studio",
];
venues.forEach((v, i) => add("venues", [i + 1, v, "London"]));
add("policies", [
  "uk-sandbox-v1",
  "2025-01-01",
  '{"currency":"GBP","feePayer":"none"}',
]);
const titles = [
  "Midnight Frequency",
  "The Velvet Hours",
  "Neon Fields Festival",
  "An Evening of Stand-Up",
  "Electric Reverie",
  "The Winter Assembly",
  "Echoes in Motion",
  "Afterglow Sessions",
  "City of Strings",
  "Laugh Lines",
  "The Paper Garden",
  "Northern Lights Live",
];
const cats = [
  "Live music",
  "Theatre",
  "Festivals",
  "Comedy",
  "Live music",
  "Cultural events",
  "Performing arts",
];
for (let i = 1; i <= 36; i++) {
  const title =
    titles[(i - 1) % 12] +
    (i > 12 ? " · Vol. " + (Math.floor((i - 1) / 12) + 1) : "");
  const date = new Date(Date.UTC(2027, 1, 5 + i * 3, 19, 30)).toISOString();
  add("events", [
    i,
    title,
    cats[(i - 1) % 7],
    ((i - 1) % 12) + 1,
    date,
    "/art/" + (((i - 1) % 6) + 1) + ".jpg",
    "An intimate London programme of " +
      cats[(i - 1) % 7].toLowerCase() +
      " featuring independent fictional performers.",
  ]);
  add("ticket_types", [
    i,
    i,
    "General admission",
    3500 + i * 100,
    350 + i * 10,
  ]);
  for (let j = 1; j <= 8; j++) {
    const id = "t" + i + "-" + j,
      owner = "user" + (((i + j) % 110) + 1);
    add("tickets", [id, i, owner, "ref-" + id, 3500 + i * 100, 350 + i * 10]);
    if (i % 7 !== 0)
      add("listings", [
        "l" + i + "-" + j,
        id,
        3850 + i * 110,
        "available",
        "uk-sandbox-v1",
      ]);
  }
}
writeFileSync("scripts/seed.sql", sql);
// Synthetic provider inventory assigned to the seller demo account.
for (let i = 1; i <= 12; i++)
  add("tickets", [
    "seller-ticket-" + i,
    i,
    "seller",
    "sandbox-order-" + i,
    3500 + i * 100,
    350 + i * 10,
  ]);
writeFileSync("scripts/seed.sql", sql);
sql += `
INSERT OR IGNORE INTO orders VALUES('demo-complete','l1-1','buyer','completed',0,'seed-complete','uk-sandbox-v1',1800000000000);
INSERT OR IGNORE INTO orders VALUES('demo-dispute','l1-2','buyer','disputed',0,'seed-dispute','uk-sandbox-v1',1800000000000);
INSERT OR IGNORE INTO orders VALUES('demo-transfer','l1-3','buyer','awaiting_transfer',0,'seed-transfer','uk-sandbox-v1',1800000000000);
UPDATE listings SET status='sold' WHERE id IN ('l1-1','l1-2','l1-3');
INSERT OR IGNORE INTO ledger VALUES('seed-ledger-1','demo-complete','payment_secured',3960);
INSERT OR IGNORE INTO ledger VALUES('seed-ledger-2','demo-complete','seller_payout',3960);
INSERT OR IGNORE INTO ledger VALUES('seed-ledger-3','demo-dispute','payment_secured',3960);
INSERT OR IGNORE INTO ledger VALUES('seed-ledger-4','demo-transfer','payment_secured',3960);
INSERT OR IGNORE INTO disputes VALUES('seed-dispute-record','demo-dispute','Synthetic transfer issue','open');
INSERT OR IGNORE INTO waitlist(user_id,type_id,joined) VALUES('user1',7,1800000000000),('user2',7,1800000000001);
`;
writeFileSync("scripts/seed.sql", sql);

import { readFileSync } from "node:fs";
sql += readFileSync("scripts/auth-seed.sql", "utf8");
writeFileSync("scripts/seed.sql", sql);
