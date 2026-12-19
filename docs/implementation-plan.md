# Implementation plan

1. Preserve the unmodified Figma Make Version 18 archive and expanded source.
2. Scaffold a strict Next.js App Router application at the repository root.
3. Extract the shared design system, navigation shells, and domain fixtures.
4. Recreate every public and administrative route from the approved prototype.
5. Add unit coverage for derived finance data and project visibility rules.
6. Add Playwright coverage for route reachability, primary flows, 320/393 px
   reflow, keyboard focus, reduced motion, and automated accessibility checks.
7. Add security headers, environment documentation, CI, maintenance notes, and
   the future Supabase repository boundary.
8. Verify install, formatting, lint, types, tests, production build, and local
   browser behavior before pushing the production implementation to the private
   GitHub repository.
