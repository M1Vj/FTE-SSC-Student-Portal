/**
 * Bounded pop-up login entry: fixed homepage intent query contract.
 *
 * The login pop-up is the normal sign-in entry. Old /access links and
 * signed-out /admin visits (which still land on /access for the no-JS
 * fallback) forward with JS to the fixed homepage intent `?login=admin`.
 * There is no user-controlled `next` or external redirect: these helpers
 * only build same-origin paths, preserve unrelated query such as `term`,
 * and consume the exact allowlisted `login=admin` value.
 */

export const LOGIN_INTENT_PARAM = "login";
export const LOGIN_INTENT_VALUE = "admin";
export const SIGNOUT_PARAM = "signout";
export const SIGNOUT_PARTIAL_VALUE = "partial";

function toQuery(search: string): URLSearchParams {
  const query = search.startsWith("?") ? search.slice(1) : search;
  return new URLSearchParams(query);
}

/**
 * True only for the exact allowlisted intent `login=admin`. Any other
 * value (including different casing) never opens the dialog.
 */
export function isLoginIntent(search: string): boolean {
  try {
    return toQuery(search).get(LOGIN_INTENT_PARAM) === LOGIN_INTENT_VALUE;
  } catch {
    return false;
  }
}

/** True only for the exact durable-signout flag `signout=partial`. */
export function isPartialSignout(search: string): boolean {
  try {
    return toQuery(search).get(SIGNOUT_PARAM) === SIGNOUT_PARTIAL_VALUE;
  } catch {
    return false;
  }
}

/**
 * /access compatibility target: same-origin homepage intent that keeps
 * every existing query value (such as `term` and `signout=partial`) and
 * sets the fixed `login=admin` intent.
 */
export function buildAccessCompatibilityTarget(search: string): string {
  const params = toQuery(search);
  params.set(LOGIN_INTENT_PARAM, LOGIN_INTENT_VALUE);
  const query = params.toString();
  return query ? `/?${query}` : "/?login=admin";
}

/**
 * Consumes the login intent after the dialog opens: removes every `login`
 * value and keeps the other query values (such as `term` and
 * `signout=partial`), so close/refresh/back never reopens the pop-up.
 */
export function buildConsumedLoginIntentUrl(pathname: string, search: string): string {
  const params = toQuery(search);
  params.delete(LOGIN_INTENT_PARAM);
  const query = params.toString();
  const base = pathname && pathname.length > 0 ? pathname : "/";
  return query ? `${base}?${query}` : base;
}
