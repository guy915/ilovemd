# GitHub Actions Workflows

## CI/CD Pipeline (`ci.yml`)

Runs on every pull request, on pushes to `main`, and by hand from the Actions tab. Both jobs use the Node version in `.nvmrc` (26, the same as Vercel).

| Job | What it checks |
| --- | --- |
| Build | ESLint (no warnings allowed; also bans `console.log` in `src/`), type check, `npm audit` (fails on high/critical advisories in production dependencies), production build, size of the largest scripts |
| Test Coverage | `vitest run --coverage`: the unit tests and the coverage thresholds |

## Modal Backend Tests (`backend-tests.yml`)

Runs on pull requests that change `modal-deployment/`: `pytest` contract tests with Modal and Marker faked (no GPU, no deploy).

## Deploy Modal Backend (`deploy-modal.yml`)

Runs when a push to `main` changes the backend code or its packages, or by hand from the Actions tab. It runs the backend tests, `modal deploy`, and a health check. It never runs for pull requests, because it uses the Modal token (`MODAL_TOKEN_ID` and `MODAL_TOKEN_SECRET` secrets, `modal-production` environment) and the variable `CONVERTER_URL`. It is off until the repository variable `DEPLOY_CONVERTER` is `true`; until then, deploy by hand (`modal-deployment/README.md`).

## Health Check (`health-check.yml`)

Runs once a day (06:17 UTC) and by hand from the Actions tab. It checks that the main pages of https://ilovemd.app answer, that `/api/marker/token` signs a token, and that the converter's `/health` (at the variable `CONVERTER_URL`) says `online`. It converts nothing, so it costs no GPU time. GitHub mails the owner when it fails. If Vercel challenges the runner (403 with `x-vercel-mitigated: challenge`), that check is only a warning.

GitHub turns scheduled workflows off after 60 days without repository activity.

## Stale Issues & PRs (`stale.yml`)

Runs weekly.

- Issues: stale after 60 days, closed 14 days later
- PRs: stale after 30 days, closed 7 days later
- Exempt labels: issues with pinned, security, bug, help-wanted; PRs with pinned, work-in-progress, blocked

## Dependabot (`../dependabot.yml`)

Weekly npm and GitHub Actions update PRs. Minor and patch updates are grouped into one PR per ecosystem.
