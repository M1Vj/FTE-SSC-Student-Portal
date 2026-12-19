"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { requestAdminLoginDialog } from "./admin-login-dialog";
import {
  buildAccessCompatibilityTarget,
  buildConsumedLoginIntentUrl,
  isLoginIntent,
  isPartialSignout,
} from "./login-route";

const subscribeHydrated = () => () => undefined;

/**
 * /access compatibility bridge (bounded pop-up login entry).
 *
 * SSR renders nothing here so the server HTML stays the working no-JS
 * form from `AccessEntry`. After hydration a short "Opening sign in…"
 * status shows while a single `router.replace` forwards to the fixed
 * homepage intent, preserving `term` and `signout=partial`. `replace`
 * (never `push`, never `window.location`) keeps framework state and
 * avoids adding a history entry that would reopen the pop-up on Back.
 */
export function AccessCompatibilityBridge() {
  const router = useRouter();
  const hydrated = useSyncExternalStore(
    subscribeHydrated,
    () => true,
    () => false,
  );
  const replacedRef = useRef(false);

  useEffect(() => {
    if (!hydrated || replacedRef.current) return;
    replacedRef.current = true;
    router.replace(buildAccessCompatibilityTarget(window.location.search), { scroll: false });
  }, [hydrated, router]);

  if (!hydrated) return null;
  return (
    <p className="public-access-form-notice" role="status">
      Opening sign in…
    </p>
  );
}

/**
 * Homepage login-intent opener. Mounted once inside `PublicShell` under a
 * `Suspense` boundary (the `useSearchParams` contract), it opens the
 * existing single `AdminLoginDialogHost` exactly once per `login=admin`
 * URL, then consumes only that intent while keeping `term`,
 * `signout=partial` and any other query, so close/refresh/back never
 * reopens. Any other `login` value is ignored and left untouched.
 */
export function LoginIntentOpener() {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const consumedRef = useRef<string | null>(null);

  useEffect(() => {
    // Read the live URL in case a queued hook update predates a newer route.
    const currentUrl = new URL(window.location.href);
    const raw = currentUrl.search;
    if (!isLoginIntent(raw)) {
      // The consumed URL no longer carries an intent (close/consume/refresh
      // without intent): release the per-intent claim so a later identical
      // ?login=admin opens again. Same-render/StrictMode duplicates still
      // collapse via the key check below.
      consumedRef.current = null;
      return;
    }
    // usePathname can expose the internal publication rewrite. Consume the
    // intent on the visible URL while retaining Next's navigation signals.
    const visiblePathname = currentUrl.pathname;
    const key = visiblePathname + raw;
    if (consumedRef.current === key) return;
    consumedRef.current = key;
    const signoutPartial = isPartialSignout(raw);
    const trigger =
      document.querySelector<HTMLButtonElement>(".public-header-actions .public-access-link") ??
      document.querySelector<HTMLButtonElement>(".public-access-link");
    requestAdminLoginDialog({
      trigger,
      triggerId: trigger?.getAttribute("data-admin-login-trigger") ?? "",
      emailConfigured: false,
      variant: "header",
      signoutPartial,
    });
    // This is a client-only flag. Next integrates native history with its
    // search hooks without asking the server to reload the same publication.
    // The initial section bootstrap may have hidden the fragment while the page loads.
    const pendingSection = document.documentElement.dataset.pendingSectionHash;
    const hash =
      currentUrl.hash || (visiblePathname === "/" && pendingSection ? `#${pendingSection}` : "");
    const target = buildConsumedLoginIntentUrl(visiblePathname, raw) + hash;
    window.history.replaceState(null, "", target);
    // The URL is already clean. Release this claim now so a new identical
    // intent need not wait for a separate render with the clean URL.
    consumedRef.current = null;
  }, [searchParams, pathname]);

  return null;
}
