import { describe, expect, it } from "vitest";
import {
  buildAccessCompatibilityTarget,
  buildConsumedLoginIntentUrl,
  isLoginIntent,
  isPartialSignout,
} from "../src/components/public/login-route";

function paramsOf(url: string): URLSearchParams {
  const query = url.includes("?") ? url.slice(url.indexOf("?") + 1) : url;
  return new URLSearchParams(query);
}

describe("bounded pop-up login entry query contract", () => {
  it("opens only for the exact login=admin intent", () => {
    expect(isLoginIntent("?login=admin")).toBe(true);
    expect(isLoginIntent("login=admin")).toBe(true);
    expect(isLoginIntent("?login=admin&term=ay-2026-2027-first-semester")).toBe(true);
    expect(isLoginIntent("?login=other")).toBe(false);
    expect(isLoginIntent("?login=Admin")).toBe(false);
    expect(isLoginIntent("?login=administrator")).toBe(false);
    expect(isLoginIntent("?term=ay-2026-2027-first-semester")).toBe(false);
    expect(isLoginIntent("")).toBe(false);
  });

  it("flags only the exact signout=partial value", () => {
    expect(isPartialSignout("?signout=partial")).toBe(true);
    expect(isPartialSignout("?login=admin&signout=partial")).toBe(true);
    expect(isPartialSignout("?signout=other")).toBe(false);
    expect(isPartialSignout("?signout=Partial")).toBe(false);
    expect(isPartialSignout("")).toBe(false);
  });

  it("forwards /access to the fixed homepage intent while preserving term and signout", () => {
    expect(paramsOf(buildAccessCompatibilityTarget("")).get("login")).toBe("admin");
    const term = paramsOf(buildAccessCompatibilityTarget("?term=ay-2026-2027-first-semester"));
    expect(term.get("login")).toBe("admin");
    expect(term.get("term")).toBe("ay-2026-2027-first-semester");

    const partial = paramsOf(buildAccessCompatibilityTarget("?signout=partial"));
    expect(partial.get("login")).toBe("admin");
    expect(partial.get("signout")).toBe("partial");

    const both = paramsOf(
      buildAccessCompatibilityTarget("?term=ay-2026-2027-first-semester&signout=partial"),
    );
    expect(both.get("login")).toBe("admin");
    expect(both.get("term")).toBe("ay-2026-2027-first-semester");
    expect(both.get("signout")).toBe("partial");

    // Every target stays same-origin on the homepage: no next/external redirect.
    for (const search of ["", "?term=x", "?signout=partial", "?login=other"]) {
      const target = buildAccessCompatibilityTarget(search);
      expect(target.startsWith("/?")).toBe(true);
      expect(target).not.toContain("http");
      expect(target).not.toContain("next=");
    }
  });

  it("consumes only the login intent and keeps term and signout", () => {
    expect(buildConsumedLoginIntentUrl("/", "?login=admin")).toBe("/");
    expect(buildConsumedLoginIntentUrl("/", "login=admin")).toBe("/");
    expect(buildConsumedLoginIntentUrl("/", "?login=admin&term=t-1")).toBe("/?term=t-1");
    expect(buildConsumedLoginIntentUrl("/", "?login=admin&signout=partial")).toBe(
      "/?signout=partial",
    );
    expect(buildConsumedLoginIntentUrl("/", "?term=t-1&signout=partial")).toBe(
      "/?term=t-1&signout=partial",
    );
    expect(buildConsumedLoginIntentUrl("/", "")).toBe("/");
  });

  it("never reopens after consume: a consumed URL carries no intent", () => {
    for (const search of ["?term=t-1", "?login=admin&term=t-1", "?login=admin&signout=partial"]) {
      const target = buildAccessCompatibilityTarget(search);
      const consumed = buildConsumedLoginIntentUrl("/", target.slice(1));
      expect(isLoginIntent(consumed)).toBe(false);
    }
    // Term survives the full /access -> homepage -> consume round trip.
    const target = buildAccessCompatibilityTarget("?term=t-1");
    expect(buildConsumedLoginIntentUrl("/", target.slice(1))).toBe("/?term=t-1");
  });
});
