# Architecture

iLoveMD is a Next.js app (hosted on Vercel) plus a Python conversion backend (hosted on Modal).

## Structure

```text
src/
  app/                    Routes only: pages, metadata and API route handlers
  features/
    pdf-to-markdown/      The PDF tool: client component, components/, hooks/
      conversion/         Conversion engine; import it through conversion/index.ts only
    merge-markdown/       The merge tool: client component, components/, hooks/,
                          and plain functions to load and merge files
    diagnostics/          Log store and log panel; capture/ records errors, console and network
  server/marker/          Server-only code for the API routes (table below)
  components/             UI shared by several pages; tool/ holds what every tool page is made of,
                         home/paper/ draws the page that turns with the scroll (WebGL)
  lib/                    Shared code with no UI: files, download, format, site, storage, marker
  test/                   Test setup and how to write tests
modal-deployment/         Free-mode backend, with its own tests
  modal_app.py            Entry point for `modal deploy`
  marker_backend/         The code behind it
```

## Dependency rules

Dependencies point one way: `app` uses `features` and `server`, and everything may use `lib`.

- `lib` imports nothing from the rest of `src`.
- `server` imports only `lib`. Browser code never imports `server`.
- API routes import only `server` and `lib`.
- A tool may use `diagnostics` and `components`, but never another tool.
- The PDF page uses the engine through `conversion/index.ts` only.

ESLint enforces these rules (`eslint.config.mjs`). If a rule blocks you, move the shared code to `lib` instead of disabling the rule.

## Where to change what

| To change | Look in |
|---|---|
| Which converter free mode uses | The variable `NEXT_PUBLIC_CONVERTER_URL` (`.env.example`) |
| Limits, timeouts, polling pace and how many files run at once | `lib/marker/config.ts` |
| Which Gemini model free mode uses | `GEMINI_MODEL` in `modal-deployment/marker_backend/conversion.py`. Its thinking level is in `gemini.py` next to it |
| Which options a conversion has | `MarkerOptions` in `lib/marker/types.ts`, its defaults in `config.ts`, and `ConversionOptions.tsx`. Then what each service gets: `lib/marker/modalRequest.ts` and `web.py` for free mode, `server/marker/datalab.ts` for paid mode |
| The quality levels and prices of paid mode | `DATALAB_MODES` in `lib/marker/config.ts` |
| Which files can be converted | `src/lib/marker/fileTypes.ts`; `marker_backend/picture.py` turns a picture into a one-page PDF |
| How web links in PDFs keep their address | `marker_backend/pdf.py` reads them, `links.py` puts them back |
| The steps of one conversion | `conversion/convertFile.ts` |
| What happens to the files of a run: retries, limits, lost connection, cancelling, reloads | `conversion/run.ts` |
| How many files start, and when | `conversion/pool.ts`, with the numbers in each service's `batch` |
| How results survive a reload (IndexedDB, up to 6 hours) | `conversion/savedRun.ts` |
| Colours, fonts, paper and motion, in light and dark | `app/globals.css`: use its colour roles (`bg-surface`, `text-muted`), not Tailwind's palette |
| How light and dark mode are chosen and kept | `lib/theme.ts` |
| The look of a tool page | `components/tool/`: `ToolStart` (one big button), `Workspace` (files and options), `Stage` (progress and result). Everything is paper on a blue desk: `PaperStack` is the sheet with the next step, and files are pages on the desk (`PaperPage`, `FileTile`). White paper is a PDF, pink paper (soft purple in dark mode) is Markdown |
| Changing the order of files, by drag or arrow buttons, on both tool pages | `components/tool/`: `useReorderDrag`, `dragCopy` (the card under the pointer) and `MoveButtons` |
| The states of the PDF page | `PdfToMarkdownClient.tsx` picks one: `ToolStart`, `Workspace` with `SelectedTiles`, or `RunView` |
| First pages on the file cards | `firstPage.ts` (pdf.js, loaded with the first PDF). `scripts/copy-pdf-decoders.mjs` puts its scan decoders in `public/` |
| Passing files from one tool to another | `lib/handoff.ts` |
| How free or paid mode submits, polls and cancels | `conversion/services/modal.ts` or `datalab.ts`. The two modes differ only here |
| What an API route accepts | `server/marker/submission.ts` |
| How the server calls Datalab or Modal | `server/marker/datalab.ts`, and `upstream.ts` for timeouts and network errors |
| Error responses of the API | `server/marker/http.ts` |
| A setting that is kept between visits | `features/pdf-to-markdown/hooks/useSavedState.ts` and `storageKeys.ts` |
| What the log panel hides (it opens with `#logs` after any address; visitors get no button), such as keys and upload links | `features/diagnostics/capture/url.ts` |
| What visitors' browsers report about crashes (Vercel's runtime errors, `Client error:`) | `features/diagnostics/capture/report.ts` and `app/api/client-error/route.ts` |
| The daily check that the live site and converter answer | `.github/workflows/health-check.yml` |

## How a conversion works

| | Free mode | Paid mode |
|---|---|---|
| Runs on | Modal (`modal-deployment/`) | Datalab Convert API |
| Key | None (optional Gemini key) | The user's Datalab key |
| PDF up to 4 MB | `POST /api/marker/local`, which forwards it to Modal | `POST /api/marker`, which forwards it to Datalab |
| Larger PDF | `POST /api/marker/token`, then the browser uploads to Modal | `POST /api/marker/upload-url`, then the browser uploads to Datalab storage |
| Polling | Browser to Modal `/status/{id}` | Browser to `GET /api/marker`; large results come in parts |

Vercel limits request and response bodies to 4.5 MB. That is why large files and large results take a different path.

Modal accepts only tokens signed with `MODAL_TOKEN_SECRET` (`src/server/marker/modalToken.ts` signs, `marker_backend/access.py` verifies). A test on each side pins the token format.

### Runs

One file or many, a conversion is a *run*: a list of files, each with its own state, that lives outside React (`conversionRun` in `conversion/index.ts`). The rule is that one file's problem never becomes another's:

- A file that fails is marked as failed and can be retried alone. Finished files can be downloaded at any time.
- What every file would run into holds the queue (lost connection, hourly limit: a 429 with `retry_after`) or stops it (rejected key, daily limit: a 429 without it).
- A job that was accepted is never submitted again while it may still be running, because each conversion uses the visitor's limit or money.

## Shared contracts

Several areas depend on these. Change one only together with all its users:

- `src/lib/marker/{types,config,modalRequest}.ts`
- `src/features/pdf-to-markdown/conversion/index.ts`
- `saveFile` in `src/lib/download.ts`, and the exports of `src/lib/files.ts` and `src/lib/storage.ts`
- `useLogs` in `src/features/diagnostics/LogContext.tsx`
- The HTTP requests and responses of `/api/marker/*` and of the Modal app

**The web app and the Modal app deploy separately.** A merge to `main` deploys the web app through Vercel. If the merge changes `modal-deployment/`, GitHub Actions can also deploy the Modal app (`.github/workflows/deploy-modal.yml`). The two finish at different times, and one can fail. So each side must keep working with the version of the other side that is live.

**Only `main` deploys to Vercel** (`vercel.json`). Pull requests get no preview, because every push would use up one of the free plan's 100 deployments a day. A branch follows the `vercel.json` it contains, so start it from the latest `main`. Merges that change only the backend, docs or workflows skip the website build (`scripts/skip-vercel-build.sh`), but still count as a deployment.

## Checks

```bash
npm run typecheck
npm run lint
npm run test:run
npm run build
cd modal-deployment && pip install -r requirements-dev.txt && python -m pytest tests
```

Type checking covers the tests too, and lint fails on warnings. Pull requests run all of these (`.github/workflows/README.md`).

Many tests pin current behaviour. If you change it on purpose, change the test in the same commit.
