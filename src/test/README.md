# Tests

## Where they live

Tests sit next to the code they test (`files.ts`, `files.test.ts`).
Tests for a page sit next to its route in `src/app/`.
The Modal backend has its own pytest tests in `modal-deployment/tests/`.

## What `setup.ts` gives every test

- jest-dom matchers, such as `toBeInTheDocument()`
- React cleanup after each test
- In-memory `localStorage` and `sessionStorage`. They are **not** reset between tests, so call `clear()` yourself.
- Fake `URL.createObjectURL`, `URL.revokeObjectURL` and `window.matchMedia`
- A plain object as `window.location`, so navigation does nothing

## Rules

- Tests pin current behaviour. If you change it on purpose, change the test in the same commit.
- Tests are type checked with the rest of the code.
- Replace `fetch` with `vi.stubGlobal('fetch', fetchMock)`.

## Commands

```bash
npm test                        # watch mode
npm test -- files.test.ts       # one file
npm run test:run                # run once
npm run test:coverage           # run once, fail below the thresholds in vitest.config.mts
npm run typecheck
```
