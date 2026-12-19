# Copy feedback inside document previews

When copying a document link fails, the document preview now shows a persistent, polite live status inside the modal: "Could not copy the link. Please try again." This keeps recovery feedback in the active dialog rather than relying on a toast outside the modal. A rejected clipboard callback and an explicit false result both show failure; true or the existing void callback contract indicate success.

Starting a retry clears stale success and failure. The button is disabled while the callback is pending, and a synchronous guard also blocks repeated activation before React commits that disabled state. Closing the preview unmounts the copy control. The library identifies copy controls by term, document kind and ID, so record and report IDs may overlap without sharing copy state. A committed context change, unmount or a URL change since the copy began invalidates old parent feedback, preventing a delayed completion from showing a stale toast or rewriting the address bar to an old document. The callback itself is not cancelled; this change does not promise that a clipboard operation already in progress can be undone.

The existing term-pinned sharing URL, address-bar fallback, original-file links and preview allowlist remain unchanged. No sample file is uploaded, no external document is fetched for validation, and no production setting or permission is changed. The original repair branch's deployment configuration is excluded from integration.

Retained tests cover the handler contract, SSR markup, and synthetic React/DOM lifecycle. They are not evidence of native browser clipboard permission handling, screen-reader announcements, modal inertness, animation or desktop/mobile visual acceptance. Those remain separate browser checks.
