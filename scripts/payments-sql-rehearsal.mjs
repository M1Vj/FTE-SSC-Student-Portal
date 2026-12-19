import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { probePayerAllowance } from "./payments-sql-payer-probe.mjs";
import { probeClosedPayable } from "./payments-sql-close-probe.mjs";

// Opt-in only, against an explicitly dedicated LOCAL database with the complete
// migration chain already applied by its owner. This script applies no migration.
// Fixtures remain in that disposable database for inspection; discard the database
// through its owning workflow afterward. Never point this at an operational store.
const [container, database] = process.argv.slice(2);
if (
  !/^supabase_db_[a-z0-9_-]+$/.test(container ?? "") ||
  !/^pay_disposable_[a-z0-9_]+$/.test(database ?? "")
)
  throw new Error("Supply a local supabase_db_* container and pay_disposable_* database.");
if (process.env.DOCKER_HOST && !process.env.DOCKER_HOST.startsWith("unix://"))
  throw new Error("Only a local Unix Docker socket is allowed.");
const env = {
  PATH: process.env.PATH,
  DOCKER_HOST: process.env.DOCKER_HOST,
  DOCKER_CONFIG: process.env.DOCKER_CONFIG,
};
const sql = (query) =>
  new Promise((resolve, reject) => {
    const child = spawn(
      "docker",
      [
        "exec",
        "-i",
        container,
        "psql",
        "-U",
        "postgres",
        "-d",
        database,
        "-v",
        "ON_ERROR_STOP=1",
        "-tAq",
      ],
      { env, stdio: ["pipe", "pipe", "pipe"], timeout: 30000 },
    );
    let output = "",
      error = "";
    child.stdout.on("data", (bytes) => (output += bytes));
    child.stderr.on("data", (bytes) => (error += bytes));
    child.on("error", reject);
    child.on("exit", (code) => (code === 0 ? resolve(output.trim()) : reject(new Error(error))));
    child.stdin.end(query);
  });
const literal = (value) => `'${JSON.stringify(value).replaceAll("'", "''")}'::jsonb`;
const stockId = randomUUID(),
  payerId = randomUUID();
const config = (id, stock, perPayerLimit) => ({
  id,
  slug: `sql-${id}`,
  version: 1,
  status: "open",
  opensAt: "",
  closesAt: "",
  pricing: "variants",
  maxQuantity: 2,
  perPayerLimit,
  variants: [{ id: "shirt", stock }],
});
await sql(
  `select public.council_payment_save_payable(${literal(config(stockId, 1, 10))},0,'synthetic-sql'); select public.council_payment_save_payable(${literal(config(payerId, 100, 2))},0,'synthetic-sql');`,
);
const order = (payableId, studentId) => ({
  id: randomUUID(),
  reference: `SQL-${randomUUID()}`,
  payableId,
  payableVersion: 1,
  identity: { studentId },
  method: { kind: "cash", accountNumber: "SQL-TEST" },
  transactionReference: randomUUID(),
  quantity: 1,
  totalCents: 45000,
  paymentStatus: "pending",
  version: 1,
  lines: [{ variantId: "shirt", quantity: 1 }],
  goods: true,
  fulfilmentStatus: "not_released",
});
const submit = (data) =>
  sql(
    `begin; set local role service_role; select public.council_payment_submit(${literal(data)},'synthetic-sql'); commit;`,
  );
// Two independent psql processes/connections compete for the final unit.
const race = await Promise.allSettled([
  submit(order(stockId, "SQL-A")),
  submit(order(stockId, "SQL-B")),
]);
if (
  race.filter((r) => r.status === "fulfilled").length !== 1 ||
  !race.some((r) => r.status === "rejected" && /insufficient stock/.test(String(r.reason)))
)
  throw new Error("Stock race did not accept exactly one and reject one for stock.");
if (
  (await sql(
    `select count(*) from public.council_payment_submissions where payable_id='${stockId}';`,
  )) !== "1"
)
  throw new Error("Stock race stored more than one row.");
const winner = JSON.parse(
  await sql(
    `select data::text from public.council_payment_submissions where payable_id='${stockId}';`,
  ),
);
await sql(
  `update public.council_payment_submissions set created_at=now()-interval '10 days' where id='${winner.id}';`,
);
let oldHoldReserved = false;
try {
  await submit(order(stockId, "SQL-AFTER-WAIT"));
} catch (error) {
  oldHoldReserved = /insufficient stock/.test(String(error));
}
if (!oldHoldReserved) throw new Error("An old pending claim lost its reservation.");
await sql(
  `set role service_role; select public.council_payment_release_stale('${stockId}',3,${literal([{ id: winner.id, version: 1 }])},'Stale hold released after contact','synthetic-sql');`,
);
await submit(order(stockId, "SQL-AFTER-RELEASE"));
await probePayerAllowance({
  submit,
  order: (studentId) => order(payerId, studentId),
  counts: () =>
    sql(
      `select json_build_array((select count(*) from public.council_payment_submissions where payable_id='${payerId}'),(select count(*) from public.council_payment_audit where payable_id='${payerId}'))::text;`,
    ),
});
// PAY UP1: the owning workflow must have applied the upgrade migration too.
const closedId = randomUUID();
await sql(`set role service_role;
  select public.council_payment_save_payable(${literal(config(closedId, 100, 2))},0,'synthetic-sql');
  select public.council_payment_collection_change('${closedId}',1,'remittance',${literal({ from: "Synthetic treasurer", to: "Synthetic council", amountCents: 100, notes: "Disposable close probe", at: "2026-10-01T00:00:00Z" })},'synthetic-sql');
  select public.council_payment_collection_change('${closedId}',2,'close','"Disposable collection complete"'::jsonb,'synthetic-sql');`);
const closedSnapshot = async () =>
  JSON.parse(
    await sql(
      `select json_build_object('config',config,'version',version,'auditCount',(select count(*) from public.council_payment_audit where payable_id='${closedId}'))::text from public.council_payables where id='${closedId}';`,
    ),
  );
const closed = await closedSnapshot();
await probeClosedPayable({
  snapshot: closedSnapshot,
  reopen: () =>
    sql(
      `set role service_role; select public.council_payment_save_payable(${literal({ ...closed.config, status: "open", closedOutAt: "", version: closed.version + 1 })},${closed.version},'synthetic-sql');`,
    ),
});
await sql(
  await readFile(new URL("../tests/sql/payments-audit-prefix.sql", import.meta.url), "utf8"),
);
const rateClient = randomUUID().replaceAll("-", "").padEnd(64, "0");
const rateOther = randomUUID().replaceAll("-", "").padEnd(64, "0");
await sql(`delete from public.council_payment_rate_buckets;`);
for (let i = 0; i < 8; i++) {
  if (
    (await sql(
      `set role service_role; select public.council_payment_rate('submit','${rateClient}');`,
    )) !== "t"
  )
    throw new Error("Early shared limit rejection.");
}
for (let i = 0; i < 112; i++) {
  if (
    (await sql(
      `set role service_role; select public.council_payment_rate('submit','${rateClient}');`,
    )) !== "f"
  )
    throw new Error("Shared limit lost across connections.");
}
if (
  (await sql(
    `set role service_role; select public.council_payment_rate('submit','${rateOther}');`,
  )) !== "t"
)
  throw new Error("Rejected requests consumed global budget.");
console.log(
  "PASS: stock race, permanent pending hold / officer release, cumulative student limit, closed-payable reopen refusal, historical audit prefix preservation with unchanged rejected state, cross-connection rate budget and rejection isolation.",
);
