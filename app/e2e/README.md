# Browser tests

Playwright checks that drive the **demo build** in a real browser. `run.mjs` builds the demo, serves `dist` with the same
security headers as production (so a script the site's policy blocks fails here too), seeds demo data once, then runs each
spec in `specs/`. It exits 1 if any check fails.

```bash
cd app/e2e
npm ci
npx playwright install chromium   # once
node run.mjs                      # all specs
node run.mjs voice azure          # only specs whose name contains these words
```

Options (environment variables): `E2E_NO_BUILD=1` reuse the existing `dist`; `E2E_PORT` (default 5190); `E2E_OUT` where
screenshots and the seeded state go (default a temp folder); `E2E_URL` test an already running site instead.

Every spec also fails on any uncaught page error or Content Security Policy violation.
