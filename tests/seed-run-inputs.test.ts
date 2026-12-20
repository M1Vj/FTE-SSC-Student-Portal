import assert from "node:assert/strict";
import { it } from "vitest";
import { seedRunInputs } from "../scripts/seed-sandbox-targets.mjs";

const local = {
  disposable: "1",
  dockerHost: "unix:///tmp/fixture.sock",
  container: "seed-fixture-this-run",
};

const rest = "http://127.0.0.1:3999";

it("accepts both verified-shaped complete inputs", () => {
  assert.deepEqual(seedRunInputs({ ...local, restUrl: rest, restTokenState: "present" }), {
    dockerHost: local.dockerHost,
    container: local.container,
    restOrigin: rest,
    mode: "complete",
  });
});

it("accepts explicit SQL-only with both REST inputs absent", () => {
  assert.deepEqual(seedRunInputs({ ...local, sqlOnly: "1", restTokenState: "absent" }), {
    dockerHost: local.dockerHost,
    container: local.container,
    restOrigin: undefined,
    mode: "sql-only",
  });
});

it("rejects omitted complete-mode REST inputs", () => {
  assert.throws(() => seedRunInputs({ ...local, restTokenState: "absent" }), /both local REST/);
});

it("rejects a complete-mode origin with no anonymous input", () => {
  assert.throws(
    () => seedRunInputs({ ...local, restUrl: rest, restTokenState: "absent" }),
    /both local REST/,
  );
});

it("rejects an anonymous input without a complete-mode origin", () => {
  assert.throws(() => seedRunInputs({ ...local, restTokenState: "present" }), /both local REST/);
});

it("rejects invalid token metadata and an empty origin", () => {
  assert.throws(
    () => seedRunInputs({ ...local, restUrl: rest, restTokenState: "invalid" }),
    /both local REST/,
  );
  assert.throws(
    () => seedRunInputs({ ...local, restUrl: "", restTokenState: "present" }),
    /both local REST/,
  );
});

it("rejects a prefixed gateway instead of accepting the wrong API path", () => {
  assert.throws(
    () => seedRunInputs({ ...local, restUrl: rest + "/rest/v1", restTokenState: "present" }),
    /loopback/,
  );
});

it("rejects SQL-only with either or both REST inputs still present", () => {
  assert.throws(
    () => seedRunInputs({ ...local, sqlOnly: "1", restUrl: rest, restTokenState: "absent" }),
    /unset both/,
  );
  assert.throws(
    () => seedRunInputs({ ...local, sqlOnly: "1", restTokenState: "present" }),
    /unset both/,
  );
  assert.throws(
    () => seedRunInputs({ ...local, sqlOnly: "1", restUrl: rest, restTokenState: "present" }),
    /unset both/,
  );
});

it("refuses unsupported or blank diagnostic switches", () => {
  for (const sqlOnly of ["", "0", "true"]) {
    assert.throws(() => seedRunInputs({ ...local, sqlOnly, restTokenState: "absent" }), /Unset/);
  }
});

it("does not waive the disposable target check in either mode", () => {
  assert.throws(
    () =>
      seedRunInputs({ ...local, disposable: undefined, restUrl: rest, restTokenState: "present" }),
    /fresh, run-owned database/,
  );
  assert.throws(
    () =>
      seedRunInputs({ ...local, disposable: undefined, sqlOnly: "1", restTokenState: "absent" }),
    /fresh, run-owned database/,
  );
});
