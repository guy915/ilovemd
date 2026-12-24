# The free-mode converter

A PDF to Markdown converter that runs on [Modal](https://modal.com) and costs nothing while nobody uses it. The website's free mode sends its files here.

## Deploy your own

1. Install Modal and sign in:
   ```bash
   pip install modal
   modal setup
   ```

2. Create the secret that signs access tokens. Keep the value for step 4:
   ```bash
   modal secret create ilovemd-modal-token MODAL_TOKEN_SECRET=$(openssl rand -hex 32)
   ```

3. Deploy, from the root of the repository:
   ```bash
   modal deploy modal-deployment/modal_app.py
   python modal-deployment/make_snapshot.py
   ```
   The second command prepares both types of GPU, so that the first visitors don't wait for a [snapshot](#snapshots). It takes about 10 minutes.

4. Give the website the address that Modal prints and the secret, as `NEXT_PUBLIC_CONVERTER_URL` and `MODAL_TOKEN_SECRET` (see [.env.example](../.env.example)).

To try a change on a real GPU without deploying it, run `modal run modal-deployment/modal_app.py`.

### Automatic deploys

When a change to the converter reaches `main`, `.github/workflows/deploy-modal.yml` tests it, converts a test PDF on Modal, and deploys it. It needs:

- in the GitHub environment `modal-production`, the secrets `MODAL_TOKEN_ID` and `MODAL_TOKEN_SECRET`: a Modal API token. This is not the `MODAL_TOKEN_SECRET` of the website, which signs access tokens.
- the repository variable `CONVERTER_URL`: the converter's address, which the daily health check uses too.
- the repository variable `DEPLOY_CONVERTER`, set to `true`. Without it, nothing deploys by itself.

## How it converts

[Marker](https://github.com/datalab-to/marker) runs in its `vllm` mode: the Surya OCR model reads every page in full. Two kinds of containers share the work:

- **`convert_pdf`** has no GPU and converts one PDF. It sends a picture of each page to the GPU as soon as it is ready, then builds the Markdown and sends the requests to Gemini, if the visitor uses it. So this work never uses GPU time, and a crash or a cancelled conversion doesn't affect another PDF.
- **`PageReader`** has the GPU (an L40S), where vLLM serves the model. It reads up to 64 pages at the same time, from any PDF. When there are more pages, up to three more GPUs start and share them. The website starts the first GPU when a visitor adds files, with `/start-gpu`, so it is often ready before the upload is.

`tidy.py` corrects what the model and Marker get wrong in lists, checkboxes and the spaces around formulas. `processors.py` replaces two of Marker's Gemini steps: a picture that comes back on many pages is described once, and a corrected equation is not used if it only leaves something out.

### Snapshots

vLLM needs about 2 minutes to start, so `PageReader` starts from a [snapshot of its memory](https://modal.com/docs/guide/memory-snapshots), including the GPU's. Modal makes one when a new version runs for the first time, and again on each of the 2 or 3 types of machines with the same GPU. So that nobody waits for that:

- `make_snapshot.py` starts each GPU after a deploy until three starts in a row are fast. Don't deploy more often than needed.
- There is a second reader, `SparePageReader`, with an A10. When the first one isn't ready after 10 seconds, `gpus.py` starts the other one too, and each page goes to the best one that is ready. The slow one finishes its start, reads the rest of a long PDF, and has its snapshot the next time.

### Files

| File | What it does |
|---|---|
| `modal_app.py` | The Modal app: images, the two readers, `convert_pdf` and the web endpoint |
| `make_snapshot.py` | Makes the snapshots after a deploy |
| `marker_backend/web.py` | HTTP routes |
| `marker_backend/access.py` | Access tokens and limits |
| `marker_backend/jobs.py` | Job ids and results |
| `marker_backend/conversion.py` | Runs Marker |
| `marker_backend/gpus.py` | Chooses the GPU |
| `marker_backend/ocr.py`, `reader.py` | Send the pages to the GPU, and read them there |
| `marker_backend/pdf.py`, `picture.py`, `links.py` | PDF pages, pictures as input, web links |
| `marker_backend/tidy.py` | Corrections to the Markdown |
| `marker_backend/processors.py`, `gemini.py` | The steps with Gemini |

`requirements.txt` (converter) and `requirements-web.txt` (web endpoint) pin the packages of two images, and say how to update them. The versions of vLLM and the model are pinned in `modal_app.py`.

## Limits and data

The converter accepts only tokens that the website signed. Each works once and for at most 15 minutes. The limits are 20 conversions an hour for one network, 150 a day in total, and 3 hours of GPU time a day and 10 a month. They are in `access.py`; at most 4 L40S and 2 A10 GPUs run at once, which `modal_app.py` sets. GPU time counts while a GPU reads pages, not while it starts or waits, and conversions that were already accepted can go over the limit.

Set a [spending limit](https://modal.com/docs/guide/budgets) in Modal too.

The file name is not stored or logged. Modal keeps the result of a conversion as the result of its function call: `/status` gives it for 6 hours, and Modal deletes it within 7 days.

## API

| Request | What it does |
|---|---|
| `POST /marker` | Start a conversion |
| `GET /status/{request_id}` | Get its state or result |
| `POST /cancel/{request_id}` | Stop it |
| `POST /start-gpu` | Start a GPU for a conversion that comes soon. Needs its own `token` (10 an hour for one network, 60 a day) |
| `GET /health` | Check that the converter answers |

Form fields of `/marker`. Switches are `true` or `false`, and `false` if left out:

| Field | What it does |
|---|---|
| `file` | The PDF, or a PNG, JPG or WebP picture |
| `token` | An access token from the website |
| `output_format` | `markdown` |
| `page_range` | Convert only these pages, like `0-4,7` (pages count from 0) |
| `paginate` | Mark where each page starts |
| `keep_headers_footers` | Keep the text that repeats at the top and bottom of pages |
| `disable_image_extraction` | Leave out images |
| `use_llm`, `api_key` | Improve the result with Gemini, using this key |
| `describe_images` | Add a description to each image (needs `use_llm`) |
| `redo_inline_math` | Check every equation again (needs `use_llm`) |

Answers:

```json
{ "success": true, "request_id": "ID", "request_check_url": "/status/ID" }
{ "status": "processing" }
{ "status": "complete", "markdown": "# ...", "images": { "name.jpeg": "<base64>" } }
{ "status": "error", "error": "..." }
{ "error": "..." }
```

The first is from `/marker`, the next three from `/status`, and the last is a refused request. A complete result has a `warning` if a part of a page could not be read or Gemini skipped something. `/cancel` returns `{ "status": "cancelled" }`, or the job's status if it had already finished.

## Tests

```bash
cd modal-deployment
pip install -r requirements-dev.txt
python -m pytest tests -q
```

Modal and Marker are faked. The tests that need the real packages of `requirements.txt` are skipped without them.

## Performance

Measured in December 2026, through the website, with an L40S:

| Test | Time |
|---|---|
| 5 pages, GPU running | 5.8 s |
| 5 pages, no GPU running | 10.8 s |
| 5 files at once, 49 pages | 16 s |
| One PDF of 292 pages | 52 s |

Without a snapshot for the L40S, the 5 pages take 29 s on the A10.

On 73 pages with known content (slides, a textbook, a scan, papers), 99.8% of the words, 97 to 98% of the equations and all table cells were correct.

Use PDFs with different pages for such tests: vLLM remembers its work, so a repeated page is almost free.

### What was tried

One full GPU, 219 pages, 64 at a time:

| GPU | vLLM | Pages per second | Pages per dollar | Start without snapshot |
|---|---|---|---|---|
| A10 | 0.25.1 | 2.5 | 100% | 193 s |
| A10 | 0.35.0 | 2.6 | 103% | 146 s |
| L40S | 0.25.1 | 4.9 | 107% | 185 s |
| L40S | 0.35.0 | not measured | | 117 s |
| A100 (40 GB) | 0.25.1 | 5.6 | 114% | 248 s |

- **No gain:** more than 64 pages at a time; page pictures of 144, 120 or 96 dpi instead of 192 (faster, but more mistakes in equations); `--enforce-eager`; keeping vLLM's compiled code in the image.
- **`transformers` stays at 5.17:** later versions lose accented letters with Surya's tokenizer.
- **The containers without a GPU run in `us-east`**, where Modal keeps the calls and their data. In other regions, starting a conversion took 3 to 8 seconds instead of 1.
- **The GPUs have no fixed region:** it costs 15% to 75% more and hardly helps.
