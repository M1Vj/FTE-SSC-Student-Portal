# Standards evidence — FTE SSC Student Portal

Scope: project evidence and gaps informed by ISO/IEC/IEEE 90003:2018, ISO/IEC 25010:2023, ISO/IEC 5055:2021 and ISO/IEC 27001:2022. This is not an exhaustive clause mapping or conformity assessment. See [the current readiness register](PRODUCTION-READINESS.md) for verification results and release blockers. Referenced files establish documentation or implementation presence only unless a dated run proves behavior.

Local checks (run from the repository root against a recorded revision and working diff):

```sh
rtk pnpm lint
rtk pnpm typecheck
rtk pnpm test
rtk git diff --check
```

Environment validation, builds and browser checks require an isolated, sanitized environment. Database inspection or migration commands are separate operations requiring an explicitly authorized target; do not treat them as offline checks.

## ISO/IEC/IEEE 90003:2018 (software lifecycle / quality management)

[90003](https://www.iso.org/standard/74348.html) provides guidance for applying ISO 9001 to software. The themes below do not establish quality-management-system certification.

| Clause theme                         | Status                    | Evidence                                                                                                                                    |
| ------------------------------------ | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Documented development process       | Partial                   | `docs/implementation-plan.md`, `docs/deploy.md`, `docs/DEPLOYMENT.md`                                                                       |
| Requirements traceability            | Present                   | `docs/requirements-traceability.md`, `docs/acceptance.feature`                                                                              |
| Configuration management             | Present                   | git history, `pnpm-lock.yaml`, `supabase/migrations/` filename-ordered                                                                      |
| Verification and validation          | Present (prototype scope) | `pnpm lint`, `pnpm typecheck`, `pnpm test`, `tests/handoff-csp.test.ts`                                                                     |
| Change control for migrations        | Partial                   | Ordered list in `docs/ADMIN-DATA.md` and `docs/DEPLOYMENT.md`; applied state partly unknown — **TBD** confirm via `supabase migration list` |
| Corrective action on review findings | **TBD**                   | SEC-01–SEC-04 tracked open in `docs/SECURITY.md`; no closure evidence yet                                                                   |
| Records and audit retention          | **TBD**                   | Depends on backup/RPO-RTO decisions in `docs/BACKUP-RECOVERY.md`                                                                            |

## ISO/IEC 25010:2023 (product quality model)

[The 2023 edition](https://www.iso.org/standard/78176.html) defines nine characteristics. The project evaluation areas below are an incomplete working register, not its normative characteristic list.

| Characteristic                       | Status                    | Evidence                                                                                                                                          |
| ------------------------------------ | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Functional suitability               | Partial                   | Fixture-first public board works; admin writes need migration `20260928000005` applied — **TBD** verify live                                      |
| Reliability (maturity, availability) | **TBD**                   | No uptime target, no redundancy; health endpoint exists (`app/api/health/route.ts`) but no probe/alerting wired                                   |
| Performance efficiency               | Partial                   | Bounded 4x-CPU Chrome desktop/phone dialog measurements recorded zero long tasks after dialog-state isolation, p95 frame intervals 16.7–16.8ms; production performance remains unmeasured. See readiness register |
| Usability / accessibility            | Partial                   | Latest 44-scenario admin kit/motion/both-shell Chromium batch includes axe, contrast, keyboard focus, 320px enlarged-text reflow, phone document scrolling and reduced motion. Evidence covers the local sandbox, with remaining workflows unverified |
| Security                             | Partial                   | Officer accounts and section permissions are under implementation; 17 application-security findings require closure evidence. |
| Compatibility                        | Not tested                | `package.json` records the stack; version pins do not prove browser, runtime or deployment compatibility. |
| Maintainability                      | Present                   | Typed admin store boundary (`src/server/admin/`), validation layer, migration-order docs                                                          |
| Portability                          | Partial                   | Any Node 22 host (`docs/deploy.md`); `.env.example` placeholders; no container image pinned — **TBD** if deploy target needs one                  |

## ISO/IEC 5055:2021 (software structural quality — no measurement yet)

No conformance measurement against [ISO/IEC 5055](https://www.iso.org/standard/80623.html) has been verified. A future measurement needs a defined analysis scope, method, supported weakness rules and reproducible results. Lint, types and unit tests provide related evidence but do not establish a 5055 score.

| Family                            | Status  | Evidence / path                                                                                                                                                                                       |
| --------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reliability weaknesses            | **TBD** | Current isolated unit suite: 1057 tests / 112 files pass. Officer/motion browser coverage passes 13 cases, including pending-state isolation and reduced-motion Undo. Production prerender build fails; see PRODUCTION-READINESS.md. No 5055 measurement. |
| Security weaknesses               | **TBD** | Earlier review verdicts do not cover the current dirty tree. Application findings remain under repair; no 5055 measurement. |
| Performance-efficiency weaknesses | **TBD** | Admin dialog browser profiling exists, but no ISO 5055 structural measurement has been performed. |
| Maintainability weaknesses        | **TBD** | No measurement; code review notes modular admin boundary as a positive signal, not a metric                                                                                                           |

## ISO/IEC 27001:2022 (information security management)

Some technical controls exist in code; organizational controls have not been verified. [ISO/IEC 27001](https://www.iso.org/standard/27001) concerns an organization's ISMS, including risk management and evidence of operation. This repository does not establish an ISMS or certification. The themes below are not an exhaustive control assessment.

| Control theme                             | Status  | Evidence                                                                                                                         |
| ----------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Access control                          | Partial | Environment and officer accounts exist in code; authorization, setup/revocation races and joiner/mover/leaver procedures require verification. |
| Cryptography                              | Partial | Password hashing and session signing exist in code. An HSTS header does not prove deployed TLS. Key handling, rotation and deployment remain unverified. |
| Logging and monitoring (A.8.15–A.8.16)    | Partial | Redacted JSON logs, trigger-backed audit table design; no SIEM, no alerting, audit migrations unapplied — **TBD**                |
| Backup (A.8.13)                           | **TBD** | No verified backup; see `docs/BACKUP-RECOVERY.md`                                                                                |
| Supplier / cloud security (A.5.19–A.5.23) | **TBD** | Supabase tier, region, and data-processing terms unconfirmed by owner                                                            |
| Incident management (A.5.24–A.5.28)       | **TBD** | No incident plan, no contacts, no rotation runbook beyond `docs/SECURITY.md` section 6                                           |
| Secure development                       | Partial | Ignore rules and scan gates are documented; no fresh secret scan or full secure-development assessment was performed in this takeover. |

## Top gaps to close (ordered)

1. Backup/RPO-RTO decided, implemented, and drill-proven (`docs/BACKUP-RECOVERY.md`). Blocks any production-data promise.
2. Complete missing transactional migrations, rehearse them on an authorized disposable target, and verify rollback and current deployed state.
3. Close current application-security findings with regression and independent-review evidence; historical SEC-01–SEC-04 notes are not the complete current backlog.
4. Verify the officer-account lifecycle, roles, revocation and recovery against the intended deployment.
5. First 5055 measurement baselined; RPO/RTO and uptime targets recorded so 25010 reliability claims become verifiable.
