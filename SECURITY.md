# Security Policy

## Reporting a vulnerability

Do not open a public GitHub issue for security vulnerabilities, credential leaks, or access-control bugs.

Report suspected vulnerabilities privately through [GitHub Security Advisories](https://github.com/M1Vj/FTE-SSC-Student-Portal/security/advisories/new) on this repository. Include:

- Affected route, API endpoint, SQL migration, or component path.
- Minimal reproduction steps using synthetic or local sandbox data.
- Observed impact and any suggested remediation.

Never include real student records, council credentials, or production secrets in a report.

## Security architecture notes

Implementation details for authentication, row-level security, HTTP security headers, audit logging, and secret handling live in [docs/SECURITY.md](docs/SECURITY.md).
