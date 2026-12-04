# MarsVision AI — Web Application Report

Web Engineering & AI · AI-powered full-stack web application
Author: _your name_ (_roll number_) · December 2026

---

## 1. Overview

MarsVision AI is a secure web application for **terrain segmentation of Mars rover photos**.
A user uploads a Curiosity NavCam photo (or picks an expert-labelled sample); a neural network
running on the server's CPU labels every pixel as soil, bedrock, sand or big rock. The app
shows the terrain map over the photo (with opacity and before/after controls), a confidence
heatmap, the class mix, a drivability score and, for samples, a comparison with the experts'
labels. Every prediction is stored per user with full CRUD. Logged-in users see live
evaluation charts; admins manage users, models and the data pipeline.

The trained models come from the author's separate deep-learning project (four checkpoints,
copied into `backend/models/` with their origin cited). Everything else described here (the
five-stage data pipeline, serving, evaluation, API, security, frontend and export service)
was built for this web project.

| Component | Technology | Port |
|---|---|---|
| Frontend | Next.js 16 (App Router), React 19, TypeScript, Recharts | 3000 |
| Main API | FastAPI, Pydantic v2, PyMongo async, PyTorch CPU | 8000 |
| Database | MongoDB 8 (local service; Atlas works via `MONGODB_URI`) | 27017 |
| Export service | Express 5, jsonwebtoken | 4000 |

## 2. Architecture

```
Browser ──/api/*──► Next.js server ──rewrite──► FastAPI ──► MongoDB
   │                (SSG / ISR / SSR)              ▲
   └── /export/* + Bearer JWT ──► Express ── same JWT ┘
```

* The browser calls the API through Next.js (`/api/*` is rewritten to FastAPI), so browser,
  pages and API share one origin. The httpOnly refresh cookie is therefore first-party and
  visible to `proxy.ts`, and no cross-origin requests are needed for the main app.
* FastAPI loads the models and the preprocessing artifact **once** in its lifespan.
* Long tasks (pipeline stages, fine-tuning) run in a single background worker thread;
  progress is streamed to the admin page with server-sent events.
* The Express service owns no data: it verifies the caller's JWT with the shared secret,
  fetches the history from FastAPI with the same token and formats it.

MongoDB collections: `users`, `refresh_tokens` (TTL), `predictions`, `metrics`, `logs`,
`dataset_records`, `pipeline_runs`, `jobs`, `settings`.

## 3. Rendering strategy (A2)

The project uses the classic route-segment model of the App Router (`revalidate`, `dynamic`),
with `cacheComponents` left off, because it maps one-to-one onto SSG / SSR / ISR / CSR.

| Route | Strategy | How | Justification |
|---|---|---|---|
| `/` | **SSG** | Server Component, no dynamic data | Identical for every visitor; pre-rendered HTML loads fastest and is fully indexable. Animated counters and reveal effects are small Client Components inside the static page. |
| `/docs` | **SSG** | Training curves imported from `content/dl-curves.json` at build time | Documentation changes only with a redeploy. The interactive chart hydrates on top of static HTML. |
| `/leaderboard` | **ISR** | `export const revalidate = 60`; server fetch with `next.revalidate` | Public and identical for everyone, but changes whenever an admin re-runs the evaluation. Visitors get a cached page; Next.js regenerates it in the background at most once a minute, with no redeploy. If the API is down, a fallback message is rendered instead of failing. |
| `/pipeline` | **SSR** | `export const dynamic = "force-dynamic"`, `cache: "no-store"` | Shows the latest pipeline run summary, which must never be stale. |
| `/login`, `/register` | **CSR** | Client form inside a static shell (`useSearchParams` in `Suspense`) | Interactive forms; no SEO value; the result (a token in memory, a cookie) only exists in the browser. |
| `/dashboard`, `/dashboard/history`, `/dashboard/history/[id]`, `/dashboard/compare` | **CSR** | `"use client"` pages using `useApi` with the bearer token | Private, per-user data and real-time inference states. |
| `/metrics` | **CSR** | Charts fetched from `GET /metrics` after login | The metrics API needs the user's JWT, which lives only in browser memory. |
| `/admin` | **CSR** | Role-checked client page | Private, highly interactive (live job progress). |

`npm run build` confirms the plan in its route table: `/` and `/docs` static, `/leaderboard`
static with *Revalidate 1m*, `/pipeline` dynamic (`ƒ`).

**Private routes.** `proxy.ts` (Next.js 16's middleware) redirects requests for
`/dashboard`, `/metrics` and `/admin` to `/login?next=…` when there is no refresh cookie.
`RequireAuth` handles an expired or revoked session in the browser and blocks non-admins on
`/admin`. These are conveniences: the real protection is that every private API route
verifies the JWT (401) and the role (403). The `next` parameter is accepted only for
same-site paths (no open redirect).

## 4. Frontend (A1, A3)

* **Components** (`frontend/components/`, about 40): basic UI (`Button`, `NeuCard`, `FormInput`,
  `Modal` on the native `<dialog>`, `StateViews`), prediction views (`ImageUploader`,
  `SampleGallery`, `OverlayViewer`, `BeforeAfterSlider`, `ClassBars`, `HazardGauge`,
  `ComparisonGrid`), charts, history and admin panels. State is lifted into pages and passed
  down as props; lists are keyed by database ids.
* **Hooks**: `useApi` (loading/error/data with request cancellation), `useAuth` (React
  Context), `useJob` (SSE stream via `fetch`, polling fallback), `useDebounce`, `useReveal`,
  `useCountUp`, `usePrefersReducedMotion`.
* **Forms**: controlled inputs with client validation identical to the server rules: required
  fields, email format, username pattern, password strength (8+ characters, lower, upper,
  digit, symbol, not containing the username) with a live checklist, matching confirmation,
  title/notes limits. Errors are linked to inputs with `aria-describedby`; server errors (409
  duplicate, 401 generic login failure) are shown in the form.
* **States**: every API call has loading (`Loader`, dimmed previous charts while refetching),
  empty (`EmptyState` with a next action) and error (`ErrorState` with retry) views.
* **Responsive**: CSS Grid/Flexbox, collapsible navigation under 1080 px, single-column
  layouts on phones.
* **Design**: soft neumorphism, light and dark themes (saved, applied before first paint),
  Mars-rust accent at ≥ 4.5 : 1 contrast, reveal and count-up animations disabled under
  `prefers-reduced-motion`; skip link, focus outlines, ARIA live regions, keyboard-operable
  sliders and tabs.
* **Charts (A3)**, all from the live `GET /metrics` API: confusion matrix (heatmap of focusable
  HTML cells, row-% or counts), one-vs-rest ROC curves with AUC per class, a bar chart of
  pixel accuracy / macro precision / recall / F1 / mIoU, per-class precision/recall/F1/IoU
  bars, and train-vs-test mIoU per model. Series colours follow the terrain classes (the same
  as the masks), were checked for colour-vision deficiency with a palette validator, and every
  chart has a legend and a table view.

## 5. AI pipeline (B1–B5)

**Problem and data.** Four-class semantic segmentation of Curiosity NavCam images from
**AI4Mars** (NASA JPL, CC BY 4.0) via the Kaggle mirror `darshannnnnn/ai4mars-raw`.
The tabular wording of the brief maps as: **one row = one image record**; features = its
metadata and statistics (rover, camera, spacecraft clock, approximate sol, split, label sets,
width, height, bytes, MD5, label values, labelled fraction, four class fractions, and six image
statistics in stage 3): **1,610 rows × 22 features** (12 metadata fields, 4 class fractions,
6 image statistics).

### B1 Gather — `pipeline/gather.py`, `pipeline/kaggle_pack.py`
* Selects all **322** expert-labelled test images and **1,288** training images (seed 42,
  round-robin over 5-sol groups): **80 / 20**.
* The Kaggle API rate-limits single-file downloads (HTTP 429 after a few dozen calls), so the
  stage pushes a small private Kaggle script that packs exactly the 7,084 needed files (photo,
  label(s), rover mask, range mask) into one zip next to the data, then downloads that zip
  with the Kaggle CLI (509 MB, ~16 min end to end). Present files are skipped (resumable).
* Each record is validated by the Pydantic model `RawImageRecord` (`extra="forbid"`, 1024²
  size, documented label values, required label sets). Invalid records go to
  `logs/gather_rejected.jsonl`; valid ones to the versioned folder `data/raw/v1/` (manifest)
  and MongoDB `dataset_records`.
* Result: **1,610 valid, 0 rejected, 0 download failures.**

### B2 Clean — `pipeline/clean.py`
| | Before | After |
|---|---|---|
| Rows | 1,610 | 1,583 |
| Train | 1,288 | 1,265 |
| Test | 322 | 318 |
| Null cells | 322 | 0 |

* **Missing values**: missing photo/label/clock → record removed (a segmentation label cannot
  be imputed without inventing ground truth); missing sol group (all 322 test records) →
  **imputed** from the spacecraft clock, which determines it.
* **Duplicates**: by stem, by file MD5, and train photos identical to a test photo (leakage).
  None found.
* **Outliers**: hard rules for broken frames (> 50 % black, > 20 % saturated, < 2 % labelled
  pixels) and the **IQR rule** (k = 3, bounds from training photos) on brightness, contrast
  and sharpness; |z| > 3 counts are reported as a cross-check. **27 records removed**, all for
  having almost no labelled pixels; no frame exceeded the IQR bounds.
* **Normalisation**: stems trimmed and upper-cased, POSIX paths, integer types.
* The before/after table is printed and stored in `pipeline_runs` (shown on `/pipeline`).

### B3 Features — `pipeline/features.py`
Five transformations: T1 resize 1024 → 256 (bilinear photos, nearest-neighbour labels);
T2 rover-body and > 30 m pixels → ignore index 255; T3 grey → 3 channels; T4 ImageNet
standardisation; T5 `StandardScaler` on six per-image statistics. The scaler and the IQR
bounds are **fitted on training images only** and saved with joblib
(`artifacts/preprocess.joblib`). Inference calls the same functions and loads the same
artifact; the scaler z-scores every upload and flags photos unlike the training data.

### B4 Model — `pipeline/model.py`, `backend/ml/`
* Four checkpoints from the DL project: U-Net from scratch, U-Net with an ImageNet
  EfficientNet-B0 encoder, SegFormer-B0 (cross-entropy) and **SegFormer-B0 with weighted
  cross-entropy + Dice (final, active by default)**. Version = first 12 hex characters of
  the checkpoint's SHA-256.
* Loaded once at startup into `ModelRegistry` (CPU, 4 threads). `POST /predict` returns the
  class map, confidence heatmap, per-class percentages and confidence, share of uncertain
  pixels, a drivability score (whole photo and near field), latency and the input quality
  check; `/predict/sample` adds per-image IoU against the expert label; `/predict/compare`
  runs all models.
* Every prediction (user, input metadata and hash, outputs, model version, timestamp) is
  saved in `predictions`; images in `storage/<id>/`.
* **Retraining (admin)**: decoder-only fine-tune on CPU (frozen encoder, WCE + Dice), saved as
  a new version, evaluated automatically, activated only by an admin.

### B5 Evaluate — `pipeline/evaluate.py`
Own implementation of the confusion matrix, pixel accuracy, per-class and macro/weighted
precision, recall, F1, IoU/mIoU, and one-vs-rest ROC/AUC from 1,000-bin probability
histograms (unit-tested against scikit-learn). Held-out test set: the 318 cleaned expert
images (min3 primary; min2 and min1 also), plus the uncleaned 322 as a cross-check against
the DL report, plus the 1,265 training images for the generalisation gap. Results are stored
in `metrics` with model version, dataset version and timestamp and served by `GET /metrics`.

### Results

Pipeline run on 4–5 December 2026 (dataset v1): gather 1,610 valid records from 7,084 files,
0 rejected; clean 1,610 → 1,583 rows (1,265 train / 318 test; 27 photos with < 2% labelled
pixels removed, 322 missing sol groups imputed); features in about 2 minutes; evaluation of
the four models on test and training images in 28 minutes on the laptop CPU.

| # | Model | Test mIoU | Pixel acc. | Macro precision | Macro recall | Macro F1 | Big-rock IoU | Train mIoU |
|---|---|---|---|---|---|---|---|---|
| 1 | SegFormer-B0 (CE) | **0.896** | 98.4% | 91.1% | 98.1% | 94.0% | 0.688 | 0.934 |
| 2 | U-Net + EfficientNet-B0 | 0.847 | 98.5% | 86.1% | 98.0% | 90.2% | 0.496 | 0.956 |
| 3 | U-Net (scratch) | 0.825 | 98.1% | 84.6% | 96.0% | 88.4% | 0.431 | 0.767 |
| 4 | SegFormer-B0 (WCE + Dice), app default | 0.823 | 98.3% | 83.7% | 98.1% | 88.0% | 0.405 | 0.892 |

What the numbers show:

* **The pipeline reproduces the DL project.** The DL report's test mIoUs are 0.895 / 0.846 /
  0.825 / 0.823; this app's independent code gives the same values to within 0.001.
* **Cleaning is safe for the metrics.** The 4 removed test photos had almost no labelled
  pixels, so mIoU before and after cleaning differs by less than 0.00001 (the pipeline page
  shows both).
* **Model selection used validation, not test.** The default model has the best *validation*
  mIoU (0.849); on test the plain cross-entropy SegFormer is better. Picking the model by test
  score would leak the test set into the choice, so the default was kept and the leaderboard
  simply reports the truth.
* **The rare class drives the differences.** All models exceed 98% pixel accuracy because
  soil, bedrock and sand dominate; big rock (4,852 test pixels, 0.07%) separates them. The
  class-weighted model finds 98.1% of big-rock pixels (recall) but only 40.8% of its big-rock
  predictions are right (precision): the weighting trades false alarms for fewer missed
  rocks, the safer error for a rover, and that lowers its IoU.
* **Train vs test.** The pretrained models score higher on training images, as expected. The
  U-Net from scratch scores *lower* on training images (0.767) than on test (0.825): the
  training labels are crowd-sourced from volunteers (noisier), while the test labels keep
  only pixels on which at least three experts agreed, so the test labels are easier to match.
* **ROC/AUC** is ≥ 0.998 for every class: per pixel, the models rank classes almost
  perfectly, and the remaining errors sit near class boundaries.
* **Speed on CPU:** 0.11–0.48 s per 256 × 256 photo in batch evaluation; about 0.5–1 s per
  request in the app, including PNG encoding and the database write.

## 6. API (B6)

| Method | Path | Access |
|---|---|---|
| POST | `/auth/register`, `/token`, `/auth/refresh`, `/auth/logout` | public |
| GET | `/auth/me`, `/models` | user |
| POST | `/predict`, `/predict/sample`, `/predict/compare` | user |
| GET | `/predictions?skip&limit&sort&q&model&kind` | user (own) |
| GET / PUT / DELETE | `/predictions/{id}` | user (own) |
| GET | `/metrics?model&split`, `/metrics/summary`, `/metrics/history` | user |
| GET | `/public/leaderboard`, `/public/pipeline-summary`, `/public/samples`, `/public/samples/{id}/image` | public |
| GET / PATCH / DELETE | `/admin/users`, `/admin/users/{id}` | admin |
| GET | `/admin/logs`, `/admin/predictions`, `/admin/jobs` | admin |
| POST / PUT | `/admin/models/reload`, `/admin/models/active`, `/admin/models/finetune`, `/admin/pipeline/run` | admin |
| GET | `/jobs/{id}`, `/jobs/{id}/events` (SSE) | admin |

Full CRUD on `predictions` (create = predict). Query parameters for paging, sorting,
search and filters; path parameters for ids. Custom exception handlers return
`{"error": {"code", "message", "details"}}` with 401, 403, 404, 409, 413, 415, 422, 503 and a
generic 500.

## 7. Security (Tier C)

* **C1** `POST /auth/register` validates with Pydantic (email format, username pattern,
  password strength) and unique indexes on email and username (409). Passwords are hashed
  with **Argon2id** (pwdlib, per-hash salt); the hash is never returned (`UserOut` has no such
  field) and nothing logs request bodies.
* **C2** `POST /token` uses `OAuth2PasswordRequestForm`. Access token: HS256 JWT, **15
  minutes**, claims `sub` (user id), `role`, `username`, `type`, `iat`, `exp`, `jti`; secret
  from `JWT_SECRET` in `.env` (minimum 32 characters, enforced at start-up). Refresh token
  (bonus): random 48-byte token in an httpOnly SameSite=Lax cookie, stored only as SHA-256,
  rotated on every use, revoked on logout and when an account is disabled, expired by a TTL
  index.
* **C3** `get_current_user` (via `OAuth2PasswordBearer`) is injected into every protected
  route; missing, malformed, wrongly signed or expired tokens get 401 with
  `WWW-Authenticate: Bearer`. The user is reloaded from MongoDB on each request.
* **C4** Roles `user` / `admin`. `require_role("admin")` guards reload/switch/fine-tune,
  pipeline runs, all users' logs and predictions, and user management (403 otherwise). The
  role is read from the database, so a demotion takes effect immediately; admins cannot
  demote, disable or delete themselves.
* **C6** CORS allow-list = the frontend origin (FastAPI and Express). Secrets only in `.env`
  files, which are git-ignored; `.env.example` files document the keys. Every input is
  validated (Pydantic, upload type/size/pixel limits, `re.escape` on search, ObjectId
  parsing). Login failures give one generic message and take constant-ish time (dummy hash).
  Extra headers: `X-Frame-Options: DENY`, `nosniff`, strict referrer policy; the export report
  carries a `default-src 'none'` CSP; CSV exports are protected against formula injection.

## 8. Express export service

`export-service/` (Express 5) offers `GET /export/history.csv` and `GET /export/report`. A
middleware verifies the bearer JWT with the shared secret (HS256, `type = access`, expiry)
and the service then pages through `GET /predictions` on FastAPI **with the caller's token**,
so the main API's ownership rules still apply. The CSV is UTF-8 with BOM and formula-safe;
the report is a static, print-ready HTML page. The frontend downloads both with `fetch` (the
token cannot be put in a link). Ten tests run with Node's built-in runner.

## 9. Testing

| Suite | Count | Covers |
|---|---|---|
| `backend/tests` (pytest) | 42 | registration rules, hashing, generic login error, JWT claims and expiry, 401/403, refresh rotation, disabled users, CORS, upload validation, error format, prediction outputs, every model, CRUD, ownership, comparison, metric code vs scikit-learn, partial re-evaluation |
| `export-service/test` | 10 | token checks, paging, CSV injection, HTML escaping, CORS |
| Frontend | lint + build | ESLint (Next.js rules), TypeScript, route table |

End-to-end checks were run in a browser with all three services: registration and login,
upload and gallery predictions, history edit/delete/search, comparison, metrics charts, admin
actions (users, logs, fine-tune, pipeline run with live progress), export, phone and desktop
widths and both themes. The same flow is scripted for the README screenshots
(`frontend/scripts/screenshots.mjs`, Playwright driving Microsoft Edge).

That end-to-end run found and fixed six problems the unit tests could not see:

| Problem | Cause | Fix |
|---|---|---|
| Live progress stuck at 0% | the Next.js rewrite gzipped the event stream, and gzip holds bytes back | API sends `Cache-Control: no-transform`; the client also falls back to polling after 10 s of silence |
| A one-model evaluation (after fine-tuning) dropped the other models from the stage summary | the summary was overwritten, not merged | `merge_with_previous()` plus a test |
| Admin page scrolled sideways on phones | an absolutely positioned screen-reader label escaped the table's scroll box | `.table-wrap { position: relative }` |
| Menu button visible on desktop; admin navbar wrapped at 1280 px | CSS order (`.btn` overrode `.nav-toggle`); eight links too wide | stronger selector; name badge hidden at laptop widths |
| Gallery text "45% labelled" vs comparison "34%" | description measured before the rover/range mask | samples re-picked and described from the masked label; photos with < 20% labelled ground excluded |
| Sub-page tab titles lost "· MarsVision AI" | a title template only reaches one level down | the dashboard layout passes the template on |

## 10. Limitations and future work

* Development setup uses HTTP; production needs HTTPS and `COOKIE_SECURE=true`.
* Background jobs run in a thread inside the API process (one at a time); a task queue would
  survive restarts and scale out.
* No rate limiting on `/token` yet.
* Big rock is rare in the expert test set (a handful of photos), so its scores are noisy.
* The drivability score is a heuristic for illustration, not a navigation algorithm.

## 11. Acknowledgements and academic integrity (D5)

**Data.** AI4Mars dataset, NASA Jet Propulsion Laboratory, Creative Commons Attribution 4.0
(Swan et al., "AI4MARS: A Dataset for Terrain-Aware Autonomous Driving on Mars", CVPR
Workshops 2021), obtained from the Kaggle mirror `darshannnnnn/ai4mars-raw`. Gallery photos
are resized copies with the same licence.

**Models and code reused from the author's DL project.** The four checkpoints in
`backend/models/` and the network/loss code in `backend/ml/` (each file names its source in
`marsvision/`). The training curves on `/docs` are exported from that project's results by
`scripts/export_dl_curves.py`. During that training the EfficientNet-B0 and SegFormer (`mit_b0`) encoders were initialised from
the ImageNet-pretrained weights distributed with segmentation-models-pytorch.

**Libraries.** Backend: FastAPI, Starlette, Uvicorn, Pydantic, pydantic-settings, PyMongo,
pwdlib + argon2-cffi, PyJWT, PyTorch, torchvision, segmentation-models-pytorch, timm,
NumPy, pandas, Pillow, scikit-learn, joblib, kaggle, pytest, httpx. Frontend: Next.js,
React, TypeScript, Recharts, ESLint, `server-only`. Export service: Express, cors,
jsonwebtoken. Fonts: Manrope, Space Grotesk, JetBrains Mono (Google Fonts, SIL OFL).

**AI-assisted code.** This project was built with the help of an AI coding assistant
(Claude, by Anthropic), used to draft code, tests and documentation under the author's
direction. The author reviewed the code, ran every test and the end-to-end checks, and can
explain each part (see `docs/VIVA_NOTES.md`). Metrics are computed by the project's own code
and verified against scikit-learn.
