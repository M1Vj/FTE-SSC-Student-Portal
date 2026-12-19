# Event attendance operating policy

## Officer authority

TM-002 is accepted: the independent Event attendance permission grants council-wide access. Per-event officer assignment is deferred. Give this permission only to authorised attendance staff; the existing Events permission grants no attendance access. A QR alone does not establish the holder's identity: officers compare every result with the physical school ID.

## Device retention and reconciliation

Prepared identity data expires 24 hours after the event's latest session end. The scanner removes expired prepared identities when reopened or when its expiry timer fires. Browser storage cannot be remotely purged while a device is powered off or never revisits the application. Use controlled, screen-locked phones.

Signing out clears prepared identities, replay markers and resolved queue items from IndexedDB. Unsynced, rejected and needs-review attempts block silent cleanup: cancel sign-out and sync/reconcile them, or explicitly confirm irreversible discard. Ordinary Clear offline data uses the same pending-evidence guard and requires explicit confirmation before discard. If IndexedDB is absent or cannot be opened, sign-out proceeds without a discard prompt because no cache can be read in that browser. Failures after opening storage still preserve the existing pending-evidence/cleanup guard; an inaccessible device registration can be retired through audited admin recovery.

Every prepared browser device is registered centrally. Its prepared status remains uncertain until that device explicitly clears data while online. A heartbeat cannot prove an offline queue is empty. Absentee views and every CSV row carry a provisional warning while sessions remain open/future, or while any prepared device remains uncertain. This deliberately warns even when a prepared device might have no pending attempts. Reconnect and clear each prepared device after reconciliation; an offline clear or a cleanup request failure leaves its warning in place. Expired prepared identities do not erase queued evidence or clear central uncertainty.

Expiry retains only an actor/event-code/device-ID tombstone, so a later sign-out can still release that central device registration. A lost, wiped or inaccessible device needs admin recovery: open the event's policy/excuses/fines page, inspect Prepared devices and its preparation timestamps, then give a retirement reason of at least three characters. Reconcile its evidence first, or explicitly record that the evidence is unavailable. Retirement is audited with the removed device identity and timestamp. It removes that device's provisional warning but neither syncs nor remotely erases the physical device. It works even after returning an event to draft. Other unfinished sessions/devices/excuses still keep fines provisional.

Do not use a provisional missing-record list to impose sanctions or clearance holds. Reconcile all devices, rejected/review attempts, desk/paper records and approved exceptions first. Event closure alone cannot prove reconciliation.

## Provenance

Officer QR records store `source=scan`; officer ID/name exception-desk records store `source=typed`, including offline queued entries. Reasoned corrections store `source=manual`. Duplicate/retried requests preserve the original source and time. Attendee tables and CSV exports display source. Legacy optional PIN (`self`), kiosk and offline records retain their existing values so historical evidence is not reclassified.

## Aggregate abuse protection

TM-005 is accepted in application code: in-process aggregate counters are replica-local; the shared database student/event budget does not impose a deployment-wide distinct-student ceiling. Configure and validate Vercel Firewall controls before hosted use. No firewall settings are applied by this branch.

Recommended rules for `/api/event-attendance/*`:

- Match POST requests on the registration path and apply a generous source-IP rate limit, initially 12,000 requests per minute with a burst allowance accommodating at least 100 requests per second. Do not use a small per-IP limit: an entire campus can share one NAT address. Verify the deployed plan supports the chosen duration, action and key.
- Keep the server's student/event validation and replay budget active. Apply managed bot challenges selectively to suspicious automation, rather than to every student in an arrival burst; rehearse any challenge on mobile and accessible browsers.
- Alert on aggregate request/error spikes across the deployment and repeated malformed payloads. Begin with logging and a measured crowd rehearsal before enforcing tighter thresholds. Escalate flood traffic to a platform rule that protects total deployment capacity without silently treating every distinct student behind a campus IP as an abuser.
- Keep authenticated `/api/admin/event-attendance/*` scanner traffic outside the public-form rule. Its officer-scoped limiter and same-origin/session checks remain active. Review shared-IP collateral impact before changing thresholds.

These are deployment recommendations, not verified platform configuration or measured hosted capacity. The local load harness measures synthetic HTTP latency; it does not measure camera acquisition, physical ID checks or human throughput. Offline cold navigation is unsupported: prepare and start the already-open scanner online.
