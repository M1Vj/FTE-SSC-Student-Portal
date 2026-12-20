# Guarded Feedback retry replay

Use a disposable checkout with the pinned dependencies and a verified, fictional
sandbox at `http://localhost:3002`. Start it with the existing
`scripts/run-e2e-sandbox.mjs` setup. Do not use a real account or real records.
The replay uses Chromium 159.0.8154.6. It verifies the sandbox before opening a
browser and handles every form POST inside the fake responder.

From the checkout root, run one case at a time:

```sh
node tests/e2e/feedback-retry/replay.mjs 393 default
node tests/e2e/feedback-retry/replay.mjs 1440 default
node tests/e2e/feedback-retry/replay.mjs 320 archived
node tests/e2e/feedback-retry/replay.mjs 393 archived
node tests/e2e/feedback-retry/replay.mjs 1440 archived
```

A pass requires two matching fake requests and no rejected requests, downloads,
or guard refusals. The draft must stay intact for 61 seconds without a resend.
A manual retry must confirm success and restore keyboard focus. Back must return
to Contact in the selected semester.

The 320px default case remains unverified: one read was refused on the earlier
run, and its category was not recorded. Do not replay that case unchanged or
weaken the guard. Stop at any unexpected refusal.

The archived 393px case is opt-in and is not part of the release browser
shards or the default local suite. With port 3002 free, the dedicated
configuration starts its own fictional sandbox; run it with:

```sh
pnpm test:e2e:feedback
```

Do not run this against a shared or live server. The opt-in case does not replace
the regular release suite or its native PDF checks. This staged replay isolates
the guarded retry journey using local fixtures and the repository's shared replay
helpers.
The prior browser results were for the pre-adaptation files.
