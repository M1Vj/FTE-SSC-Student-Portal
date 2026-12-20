// Demo seed scenarios can delete content. Validate addresses before entering the suite.
// These checks do not establish container ownership or freshness.
export function seedSandboxTargets({ disposable, dockerHost, container, restUrl }) {
  if (disposable !== "1") {
    throw new Error("Verify a fresh, run-owned database, then set FTE_SEED_DISPOSABLE=1.");
  }
  if (typeof dockerHost !== "string" || !/^unix:\/\/\/[A-Za-z0-9_./-]+\.sock$/.test(dockerHost)) {
    throw new Error("Seed tests require a local Docker Unix socket.");
  }
  if (typeof container !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(container)) {
    throw new Error("Specify the run-owned PostgreSQL container by name.");
  }
  if (restUrl === undefined || restUrl === "") {
    return { dockerHost, container, restOrigin: undefined };
  }
  if (
    typeof restUrl !== "string" ||
    !/^http:\/\/(?:127\.0\.0\.1|\[::1\]):[0-9]+\/?$/.test(restUrl)
  ) {
    throw new Error("Seed REST checks require a numeric loopback HTTP origin with a port.");
  }
  try {
    const target = new URL(restUrl);
    if (!target.port || target.port === "0") throw new Error();
    return { dockerHost, container, restOrigin: target.origin };
  } catch {
    throw new Error("Seed REST checks require a valid non-default loopback port.");
  }
}

// Input completeness only. This does not verify that either target belongs to the run.
export function seedRunInputs(input) {
  const targets = seedSandboxTargets(input);
  if (input.sqlOnly !== undefined && input.sqlOnly !== "1") {
    throw new Error("Unset FTE_SEED_SQL_ONLY for complete SEED; use 1 only for SQL diagnostics.");
  }
  if (input.sqlOnly === "1") {
    if (input.restUrl !== undefined || input.restTokenState !== "absent") {
      throw new Error("For SQL-only diagnostics, unset both SEED REST inputs.");
    }
    return { ...targets, mode: "sql-only" };
  }
  if (!targets.restOrigin || input.restTokenState !== "present") {
    throw new Error("Complete SEED requires both local REST inputs before any seed work.");
  }
  return { ...targets, mode: "complete" };
}

// Accept only documented refusals, not unrelated authentication or routing errors.
export function isExpectedSeedRestRefusal(status, body) {
  if (
    body === null ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    !Object.hasOwn(body, "code")
  ) {
    return false;
  }
  return (
    ((status === 401 || status === 403) && body.code === "42501") ||
    (status === 404 && body.code === "PGRST205")
  );
}

// Accept only structured PostgreSQL 42501 permission-denial evidence for RPC calls
// (explicitly rejecting 404/PGRST202 missing-RPC and 401/PGRST301 bad-auth responses).
export function isExpectedSeedRpcRefusal(status, body) {
  if (
    body === null ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    !Object.hasOwn(body, "code")
  ) {
    return false;
  }
  return (status === 401 || status === 403) && body.code === "42501";
}

// psql -f - with ON_ERROR_STOP and VERBOSITY=verbose reports the primary SQL error on stderr.
export function isExpectedSeedSqlRefusal(status, stderr, expectedMessage) {
  if (status !== 3 || typeof stderr !== "string" || !expectedMessage) return false;
  const diagnostics = stderr
    .split(/\r?\n/)
    .map((line) => line.match(/^(?:psql:<stdin>:\d+:[ \t]*)?(ERROR|FATAL|PANIC):[ \t]*(.*)$/))
    .filter(Boolean);
  if (diagnostics.length !== 1) return false;
  const [, severity, detail] = diagnostics[0];
  const match = detail.match(/^P0001:[ \t]+(.+)$/);
  return severity === "ERROR" && match?.[1].startsWith(expectedMessage) === true;
}

export function withSeedCleanup(check, cleanup, warn = (message) => console.warn(message)) {
  let checkPassed = true;
  let checkError;
  try {
    check();
  } catch (error) {
    checkPassed = false;
    checkError = error;
  }

  try {
    cleanup();
  } catch {
    if (checkPassed) {
      throw new Error("Disposable seed cleanup failed; discard this database.");
    }
    // Keep the original failure and do not print cleanup SQL or process output.
    try {
      warn("Disposable seed cleanup also failed; discard this database.");
    } catch {
      // A failed diagnostics sink must not replace the original failure.
    }
  }

  if (!checkPassed) throw checkError;
}
