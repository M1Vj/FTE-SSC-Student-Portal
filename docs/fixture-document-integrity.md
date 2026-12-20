# Fixture document integrity source repair

> **Historical source repair.** The 90 reviewed fixture PDFs are now absent from the source. The current integrity test verifies that the generator refuses to create output while the withholding inventory is active. It also checks the fixture loader without generating PDFs. It does not generate or validate PDF content. See [Preview document exclusion](PREVIEW-DOCUMENT-EXCLUSION.md) for current verification and release limits.

This integrates the sanitized generator from source commit `1e58eedf835263570755ab7c56b1a2ce7d1f094f` into the combined candidate based on `71d257177706bb4653fb276a3cb5b8069e8372b8`.

The earlier generator appended the final year of the academic-year label to receipt dates, rendering August 2026 as August 2027. Receipt dates now use the explicit fixture document calendar year and preserve full source dates.

Every newly generated page identifies fictional sample data and disclaims official-record/evidence status. Generated signatories, fabricated governance narratives and unsupported certification paragraphs are replaced with sample explanations. The local TypeScript fixture resolver handles the current relative and source-alias dependency graph. Tested static package-import forms and import cycles fail before output. Side-effect or dynamic imports and other TypeScript resolution forms are outside its supported contract. It is a trusted-fixture helper, not a general module loader or a sandbox for untrusted source code.

## Historical validation and release boundary

The integrity regression generates 90 synthetic PDFs twice in a disposable temporary directory, checks their labels, prohibited assertions, all 22 receipt transaction/posting dates and deterministic bytes, then deletes the temporary directory. Prohibited-claim checks normalize case because headings are rendered in uppercase. The unchanged legacy-asset regression checks PDF structure without banning honest sample labels or asserting provenance. Separate local loader tests cover relative/alias/type-only imports, rejected static package imports, import cycles and fixture-version mismatch before output is created. These checks validate generated examples, not the provenance of real institutional records.

No regenerated PDF asset is part of this source-only integration. All 90 tracked PDFs remain unchanged, so their existing misleading content is an unresolved release blocker. Replacing and independently checking those assets is a separate publication step. The live site and database remain unchanged; this repair does not establish production document integrity. The existing branch deployment guard is preserved without adding the original branch's guard.

## Current check

Run `pnpm exec vitest run tests/mock-document-integrity.test.ts` for the refusal, empty-output, and loader checks described above. Do not run the generator directly or restore assets as a validation shortcut. Any intentional tracked-asset replacement requires its own review and authorization.
