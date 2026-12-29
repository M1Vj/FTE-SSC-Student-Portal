# Contributing

Contributions, bug reports, and documentation fixes are welcome.

## Prerequisites

- Node.js `22.24.0` (see `engines` in `package.json`)
- pnpm `11.9.0` (pinned via `packageManager` in `package.json`)

## Local setup

```bash
pnpm install --frozen-lockfile
npm ci --prefix tests/tooling --ignore-scripts --no-bin-links
pnpm dev
```

Open `http://localhost:3000`. All fixtures, names, events, and financial entries in the repository are synthetic examples for development and testing. Never commit real student data, council documents, credentials, or `.env` files.

## Verification before opening a pull request

Run the local verification suite and include the commands and observed results in your PR description:

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test:ci
NEXT_PUBLIC_SITE_URL=http://localhost:3000 \
  LOCAL_ADMIN_USERNAME=ci-check \
  LOCAL_ADMIN_PASSWORD_HASH=scrypt-placeholder \
  LOCAL_ADMIN_SESSION_SECRET=ci-placeholder \
  LOCAL_ADMIN_ORIGIN=http://localhost:3002 \
  pnpm build
```

Use `pnpm test:ci` for a complete result. It loads the pinned SQL and JSDOM tools and
fails on skipped tests. A quick `pnpm test` run can skip mounted checks such as
semester navigation, interrupted saves and keyboard recovery. Report it as a partial run.

For browser regressions, run `pnpm test:e2e` (requires local Google Chrome when `CI` is unset, or managed Chromium via `pnpm exec playwright install chromium` with `CI=1`).

## Pull request guidelines

- Keep pull requests focused on one logical change and follow Conventional Commits (for example, `fix: ...`, `feat: ...`, `docs: ...`).
- Update or add tests alongside behavioral changes.
- Keep `public/` free of withheld documents and symlinks; `node scripts/assert-no-withheld-documents.mjs` enforces this check before and after builds.
- Report security issues privately using [SECURITY.md](SECURITY.md) rather than a public issue or PR.
