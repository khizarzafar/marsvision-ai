# MarsVision AI — Viva notes

Plain-language notes to help you explain every part of the web app. Read **Part 1** first
(the big picture and two journeys through the code). The other parts go folder by folder,
with the questions an examiner is likely to ask and short answers.

---

## Part 1 · The big picture

### What the app does, in one paragraph
A user uploads a black-and-white photo taken by NASA's Curiosity rover (or picks one from a
gallery). The server runs a trained neural network on it and labels **every pixel** as soil,
bedrock, sand or big rock. The user sees that terrain map over the photo, how confident the
model was, how much of each terrain there is and a simple "drivability" score. Every
prediction is saved, so the user can find, rename, annotate and delete it later. Logged-in
users can also see how accurate each model is (charts), and admins can manage users, switch
models, retrain a model a little and re-run the data pipeline.

### The pieces and how they talk

```
 Browser (React pages)
    │  /api/...            (same website, so cookies work and no CORS trouble)
    ▼
 Next.js server :3000  ──── rewrites /api/* to ───►  FastAPI :8000  ──►  MongoDB :27017
    │  (also renders /, /docs, /leaderboard, /pipeline on the server)    users, predictions,
    │                                                                    metrics, logs, jobs …
 Browser ──── GET /export/... + JWT ───► Express :4000 ── GET /predictions + same JWT ─► FastAPI
```

* **Next.js (frontend/)** shows the pages. Some are built once in advance (static), one is
  rebuilt every minute (ISR), one is built on every request (SSR), the rest are built in the
  browser (CSR). See Part 3.
* **FastAPI (backend/app/)** is the main API: login, predictions, history, metrics, admin.
* **The pipeline (backend/pipeline/)** is the five AI stages: gather → clean → features →
  model → evaluate. FastAPI uses `model.py` for predictions; the admin page can run the
  other stages in the background.
* **MongoDB** stores everything. One "collection" (like a table) per kind of thing.
* **Express (export-service/)** is a small second server that makes a CSV file or a printable
  report of your history. It checks the same JWT as FastAPI.

### Journey 1 — logging in
1. `/login` page (`frontend/components/auth/LoginForm.tsx`): you type; React state holds the
   values (a *controlled form*). On submit we check the fields are not empty, then call
   `loginRequest` in `frontend/lib/api.ts`.
2. That sends `POST /api/token` as a form (OAuth2 requires form fields called `username` and
   `password`). Next.js forwards it to FastAPI `POST /token` (`backend/app/routers/auth.py`).
3. FastAPI finds the user by username **or** email, and checks the password with Argon2
   (`core/security.py → verify_password`). Wrong user, wrong password or disabled account all
   give the **same** message, "Incorrect username or password", so nobody can find out which
   accounts exist.
4. If it is right, FastAPI makes two tokens:
   * an **access token**: a JWT signed with `JWT_SECRET`, valid 15 minutes, holding the user
     id (`sub`), role, username, expiry (`exp`). It goes back in the JSON body.
   * a **refresh token**: a long random string in an **httpOnly cookie** `mv_refresh`
     (JavaScript cannot read it), valid 7 days. Only its SHA-256 hash is stored in MongoDB.
5. The browser keeps the access token **in memory only** (a variable in `lib/api.ts`), never
   in localStorage, where an injected script could steal it.
6. `AuthProvider` sets a timer to get a new access token 1 minute before it expires
   (`POST /auth/refresh`, which also replaces the refresh cookie: *rotation*). After a page
   reload the memory is empty, so the app calls `/auth/refresh` once on start-up: the cookie
   is still there, so you stay logged in.

### Journey 2 — a prediction
1. `/dashboard` (`frontend/app/dashboard/page.tsx`): you pick a gallery photo or upload one
   (`ImageUploader` checks type and size first). Press "Analyse terrain".
2. The browser sends `POST /api/predict` (multipart form with the file) with the header
   `Authorization: Bearer <access token>`.
3. FastAPI: the route asks for `user: CurrentUser`. That runs `get_current_user`
   (`core/deps.py`) **before** the route: no token / bad signature / expired → 401.
4. `services/predictions.py → read_upload` checks the content type, size (≤ 10 MB), that
   Pillow can open it and that it is at least 64 × 64 px. Bad files get 415/413/422.
5. `registry.predict` (`pipeline/model.py`) runs in a worker thread so the server keeps
   answering other requests:
   resize to 256 × 256 → copy grey to 3 channels → ImageNet standardisation → network →
   softmax (probabilities per class per pixel) → `argmax` = class map, `max` = confidence.
   It also computes the class percentages, the hazard score and a quality check (are the
   photo's statistics far from the training photos? uses the saved StandardScaler).
6. The result is saved: images in `backend/storage/<id>/`, the document (user, input info,
   output, timestamp) in MongoDB `predictions`. The API returns it with images as base64
   data URLs; the page shows it with `PredictionResult`.

---

## Part 2 · Backend (FastAPI) file by file

### `app/main.py` — the entry point
* Creates the FastAPI app, adds **CORS** (only `FRONTEND_ORIGIN` may call it from a browser),
  error handlers, the request logger, and the routers.
* **Lifespan**: code that runs once at start-up and once at shutdown. At start-up we connect
  to MongoDB and **load all models once** into `app.state.registry`.
  *Q: Why not load the model inside `/predict`?* Loading takes seconds and lots of memory;
  doing it per request would make every prediction slow. The requirement says "load once".
* **Request logger** middleware writes method, path, status, duration and user id of every
  request to the `logs` collection. It never logs bodies, query strings or headers, so
  passwords and tokens never end up in a log.

### `app/core/config.py` — settings
`Settings` (pydantic-settings) reads `backend/.env`. `jwt_secret` must be at least 32
characters or the app refuses to start. *Q: Why environment variables?* So secrets are not in
the code or in Git; `.env` is in `.gitignore`, and `.env.example` shows which keys exist.

### `app/core/security.py` — passwords and tokens
* `hash_password` / `verify_password`: **Argon2id** via pwdlib. Each hash contains its own
  random **salt**, so two equal passwords give different hashes. Unknown users are checked
  against a dummy hash so the response time doesn't reveal whether the account exists.
* `create_access_token`: JWT with `sub, role, username, type="access", iat, exp, jti`, signed
  **HS256** with `JWT_SECRET`. *Q: Can a user change their role in the token?* They can read
  the token (it's only base64), but changing it breaks the signature, and `jwt.decode`
  rejects it. Also, we read the role from the database on every request.
* `decode_access_token`: checks signature, expiry, required claims and `type == "access"`.
* Refresh tokens: `secrets.token_urlsafe(48)`; only `sha256(token)` is stored.

### `app/core/deps.py` — dependency injection, 401 and 403
* `oauth2_scheme` reads `Authorization: Bearer …`.
* `get_current_user`: no token → 401; expired → 401 "Your session expired"; bad → 401
  "Invalid token"; then loads the user from MongoDB (deleted/disabled → 401).
* `require_role("admin")` → `AdminUser`: a logged-in user without that role gets **403**.
  *Q: 401 vs 403?* 401 = we don't know who you are (log in). 403 = we know who you are, but
  you are not allowed.

### `app/errors.py` — one error format
`AppError` and subclasses (`NotAuthenticated` 401, `Forbidden` 403, `NotFound` 404,
`Conflict` 409, `PayloadTooLarge` 413, `UnsupportedMedia` 415, `Unprocessable` 422,
`ServiceUnavailable` 503). Handlers turn them, and FastAPI's own validation errors, into
`{"error": {"code", "message", "details"}}`. Unexpected crashes give a generic 500 without
a stack trace.

### `app/db.py` — MongoDB
PyMongo's **async** client (`AsyncMongoClient`) so database calls don't block the server.
`create_indexes` makes `users.email` and `users.username` **unique** (the database itself
refuses duplicates, even if two sign-ups arrive at the same moment), a **TTL index** that
deletes expired refresh tokens automatically, and indexes for fast history queries.

Collections: `users`, `refresh_tokens`, `predictions`, `metrics`, `logs`, `dataset_records`,
`pipeline_runs`, `jobs`, `settings`.

### `app/schemas/` — Pydantic models
They describe and **validate** request and response bodies. `RegisterRequest` normalises
(trims, lower-cases) and enforces the username pattern and the password rules (8+ chars,
lower, upper, digit, symbol, not containing the username). `UserOut` never has a password
field, so a hash can't be returned by accident. `PredictionUpdate` limits title to 1–80
and notes to 1000 characters.

### `app/routers/` — the endpoints
| File | Endpoints | Notes |
|---|---|---|
| `auth.py` | `POST /auth/register`, `POST /token`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me` | 409 on duplicate email/username; refresh = rotation |
| `predict.py` | `POST /predict`, `/predict/sample`, `/predict/compare` | `Form()` model for the multipart fields |
| `predictions.py` | `GET /predictions?skip&limit&sort&q&model&kind`, `GET/PUT/DELETE /predictions/{id}` | **the CRUD**; every query includes `user_id`, so another user's id gives 404 |
| `metrics.py` | `GET /metrics?model&split`, `/metrics/summary`, `/metrics/history` | login required |
| `models.py` | `GET /models` | loaded models + active one |
| `public.py` | `/public/leaderboard`, `/public/pipeline-summary`, `/public/samples` | no login: only aggregate numbers and public photos |
| `admin.py` | users, logs, all predictions, model reload/active, fine-tune, pipeline run, jobs | all `AdminUser` |
| `jobs.py` | `GET /jobs/{id}`, `GET /jobs/{id}/events` | SSE live progress |

*Q: Where are query vs path parameters?* `/predictions?skip=0&limit=12&sort=-created_at&q=sand`
are query parameters (optional, for filtering/paging). `/predictions/{pred_id}` is a path
parameter (which item).

*Q: Why is the search safe?* `q` is passed through `re.escape` before it becomes a MongoDB
regex, so a user can't inject regex syntax, and it's limited to 80 characters.

### `app/services/predictions.py` and `app/services/jobs.py`
* Predictions: upload checks, sample gallery, saving files, turning MongoDB documents into
  API responses.
* Jobs: a `ThreadPoolExecutor` with **one** worker runs long tasks (pipeline, fine-tune) in
  the background so the request returns at once (`202 Accepted` + `job_id`). Progress lines
  are kept in memory (numbered, for the live stream) and copied to the `jobs` collection.

### `app/audit.py`, `app/seed.py`
`log_event` writes events (login, login_failed, prediction, admin actions) to `logs`.
`seed.py` loads a committed snapshot of metrics on a fresh machine, so the charts work even
before anyone runs the pipeline.

---

## Part 3 · The AI pipeline (backend/pipeline/)

> The DL project (separate subject) trained the models on Kaggle GPUs. This app **reuses the
> four trained checkpoints** (copied into `backend/models/`, origin cited) and re-implements
> the full data pipeline and the evaluation itself, as the requirements allow.

### Mapping images to the "rows and features" wording
The requirements talk about tabular data ("1,000 rows, 5 features"). Here **one row = one
photo record** (1,610 rows). Its **features** are metadata and statistics: rover, camera,
sclk (spacecraft clock), approximate sol, split, label sets, width, height, file size, MD5,
label values, labelled fraction, class fractions; and in stage 3 six image statistics
(mean brightness, contrast, % black, % saturated, sharpness, entropy).

### Stage 1 · `gather.py` (B1)
* `data/source_manifest.csv` lists every NavCam image of AI4Mars (made by
  `scripts/make_source_manifest.py` from the DL project's split file).
* `select_subset`: all **322** expert-test photos + **1,288** training photos, taken
  round-robin across 5-sol groups (fixed seed 42) so the sample covers the whole mission.
  1,288 / 1,610 = **80 / 20**.
* `kaggle_pack.py`: the Kaggle API refuses rapid single-file downloads (HTTP 429), so we push
  a tiny private Kaggle script that zips exactly our 7,084 files next to the dataset, then
  download that one 509 MB zip with the Kaggle CLI. Files already present are skipped
  (resumable). The Kaggle token is read by the CLI itself from `~/.kaggle`; our code never
  touches it.
* `RawImageRecord` (Pydantic, `extra="forbid"`): validates every record, e.g. image must be
  1024 × 1024, label values must be in {0,1,2,3,255}, test records need min1/min2/min3
  labels. Failures go to `logs/gather_rejected.jsonl`; valid records to
  `data/raw/v1/manifest.json` and MongoDB `dataset_records`. Result: **1,610 valid, 0 rejected**.

### Stage 2 · `clean.py` (B2)
* **Normalise**: stems upper-case and trimmed, paths with `/`, numbers as integers.
* **Missing values**: a missing photo or label file → the record is **removed** (you cannot
  invent a segmentation label; imputing it would create false training data). A missing
  sol group is **imputed** from the spacecraft clock (it's a formula of the clock value).
* **Duplicates**: same stem twice, same file content (MD5), and a training photo identical
  to a test photo (that would leak test data into training).
* **Outliers**: hard rules for broken frames (> 50 % black, > 20 % saturated, < 2 % labelled)
  and the **IQR rule** (k = 3) on brightness, contrast and sharpness, with bounds computed
  on the training photos only. Z-scores (|z| > 3) are counted and reported too.
* Prints and saves a **before/after table** (`logs/clean_summary.json`, `pipeline_runs`).
* *Q: Why IQR and not Z-score for removal?* IQR uses quartiles, so the outliers themselves
  don't shift the bounds; Z-score uses mean and standard deviation, which outliers pull.

### Stage 3 · `features.py` (B3)
Transformations: **T1** resize 1024 → 256 (bilinear for photos, *nearest* for labels so a
pixel keeps a real class id), **T2** rover-body and > 30 m pixels → ignore (255), **T3**
grey → 3 channels (the networks were built for colour), **T4** ImageNet standardisation
`(x − mean) / std`, **T5** a `StandardScaler` on the six image statistics.
The scaler is **fitted on training photos only** and saved with **joblib** to
`artifacts/preprocess.joblib`; at prediction time the same file is loaded and the same
functions are called (`resize_image`, `to_model_input`, `image_stats`), so training and
inference transform data identically. *Q: Why fit on train only?* Fitting on test data
would let test information leak into the model's preprocessing (data leakage).

### Stage 4 · `model.py` (B4)
* `ModelRegistry.load_all()` loads the four checkpoints once (CPU, `torch.set_num_threads`),
  and records each one's version = first 12 characters of the file's SHA-256 hash.
* `predict()`: see Journey 2. Output is upsampled to 512 × 512 for display.
* Hazard heuristic: `risk = sand + 3 × big rock` (fractions), `drivability = 100 × (1 − risk)`;
  ≥ 75 low, ≥ 50 moderate, else high; also for the bottom third of the photo ("near field").
  It is explained in the UI as an illustration, not a navigation system.
* `finetune()`: the admin "retrain". Copies a model, **freezes the encoder**, trains only the
  decoder for N steps on the gathered training photos with weighted cross-entropy + Dice
  (the DL project's improvement), saves it as a new version and evaluates it. It never
  replaces the active model automatically: the admin decides.

The network code is in `backend/ml/` (copied from the DL project's `marsvision/` package,
with a header naming the origin): `models.py` (U-Net from scratch, smp U-Net/EfficientNet,
SegFormer), `losses.py` (Dice, CE + Dice, median-frequency class weights), `config.py`.

### Stage 5 · `evaluate.py` (B5)
* `confusion_matrix`: rows = true class, columns = predicted class; pixels labelled 255 are
  skipped. Trick: encode the pair as `true × 4 + predicted` and count with one `bincount`.
* `scores_from_confusion`: for each class TP = diagonal, FP = column sum − TP, FN = row sum
  − TP. Precision = TP/(TP+FP), recall = TP/(TP+FN), F1 = 2PR/(P+R), IoU = TP/(TP+FP+FN);
  pixel accuracy = diagonal / total; macro = plain mean over classes, weighted = by support.
* `RocAccumulator`: one-vs-rest ROC from **histograms** of probabilities (1,000 bins), because
  storing the probability of tens of millions of pixels would need gigabytes. AUC by the
  trapezoid rule.
* `tests/test_metrics_code.py` checks our numbers against scikit-learn
  (`precision_recall_fscore_support`, `confusion_matrix`, `roc_auc_score`).
* Each model is evaluated on the cleaned test set (min3 primary, min2, min1), on the
  uncleaned min3 set (cross-check against the DL report) and on the training photos (to see
  the train/test gap). Stored in MongoDB `metrics` with model version, dataset version and
  timestamp.
* `merge_with_previous`: when only some models are evaluated (e.g. the new one after a
  fine-tune), the stage summary keeps the other models' last results instead of losing them.
* *Q: Why is "accuracy" not enough?* Soil and bedrock are most of the pixels; a model that
  never predicts big rock still gets high pixel accuracy. mIoU and per-class scores show it.

**Our results, in one breath.** Test mIoU 0.896 (SegFormer CE), 0.847 (U-Net EfficientNet),
0.825 (U-Net scratch), 0.823 (SegFormer WCE + Dice, the default). They match the DL report
to within 0.001, which shows our pipeline is correct.
* *Q: Why is the default not the best model?* It was chosen on the **validation** set (best
  validation mIoU 0.849). Choosing by test score would "peek" at the test set; the test set
  is only for reporting.
* *Q: Why does the default model have low big-rock IoU (0.405) but 98% big-rock recall?*
  The class weights make it shout "big rock" often: it misses almost no rocks but has many
  false alarms (precision 41%). For a rover a false alarm is safer than a missed rock.
* *Q: Why is the scratch U-Net better on test than on train?* Training labels are
  crowd-sourced (noisy); test labels keep only pixels where 3 experts agreed (clean).
* *Q: Did cleaning change the score?* Almost not (< 0.00001): the 4 removed test photos had
  almost no labelled pixels.

---

## Part 4 · Frontend (Next.js) file by file

### Rendering strategy (A2) — the four kinds
| Page | Kind | Why |
|---|---|---|
| `/` landing | **SSG** | same for everyone, no data → build once, fastest, good for search engines |
| `/docs` | **SSG** | content changes only when we redeploy; data is a JSON file imported at build time |
| `/leaderboard` | **ISR**, `revalidate = 60` | public and the same for everyone, but changes when the evaluation is re-run: cached page, rebuilt in the background at most once a minute |
| `/pipeline` | **SSR**, `dynamic = "force-dynamic"` | must show the latest pipeline run on every request |
| `/login`, `/register` | **CSR** | forms; no SEO need |
| `/dashboard/*`, `/metrics`, `/admin` | **CSR** | private, per-user, interactive; data fetched in the browser with the JWT |

*Q: What does `"use client"` do?* It marks a component that runs in the browser (it can use
state, effects, events). Without it a component is a **Server Component**: it runs on the
server only and sends HTML. We use `"use client"` only where needed (forms, charts,
dashboard); pages like `/docs` stay server components that include small client parts.

*Q: How are private pages protected?* Three layers: (1) `proxy.ts` (Next.js 16's name for
middleware) redirects to `/login?next=…` if there is no refresh cookie; (2) `RequireAuth`
redirects if the session can't be restored, and shows "admins only" to normal users on
`/admin`; (3) the real protection: **every private API route checks the JWT** (401/403).

### `lib/`
* `api.ts`: the one `api()` function every page uses: adds the bearer token, sends JSON or
  forms, on 401 tries `/auth/refresh` once and retries, turns errors into `ApiError` with the
  server's message. Also `refreshSession` (shared promise: ten calls at once = one refresh).
* `types.ts`: TypeScript shapes of the API's JSON. `validation.ts`: the form rules (same as
  the backend) and `safeNext` (only allows redirects to our own pages, so `?next=` can't send
  users to another site). `classes.ts`: the 4 classes and number formatting. `server.ts`:
  fetch helper for Server Components (ISR/SSR caching options).

### `hooks/` (custom hooks)
* `useApi(path)`: loading / error / data state for one GET, aborts an old request when the
  path changes (so a slow old answer can't overwrite a new one), `reload()` to retry.
* `useAuth()`: the logged-in user and `login/register/logout` from `AuthProvider` (React
  Context: available everywhere without passing props down).
* `useJob(id)`: follows a background job's live progress (reads the SSE stream with `fetch`,
  because `EventSource` can't send the Authorization header; falls back to polling if the
  stream breaks or stays silent for 10 s). The API marks the stream
  `Cache-Control: no-transform`: without it the Next.js proxy gzipped the stream, and gzip
  waits for a full block before sending, so the progress bar sat at 0%. (A real bug we found
  in the end-to-end test.)
* `useMotion.ts`: `usePrefersReducedMotion`, `useReveal` (IntersectionObserver), `useCountUp`,
  `useDebounce` (waits until typing pauses before searching).

### `components/`
* Building blocks: `Button`, `NeuCard`, `FormInput` (controlled input with label, error and
  `aria-describedby`), `Modal` (native `<dialog>`: focus trap and Esc for free), `StateViews`
  (`Loader`, `EmptyState`, `ErrorState`), `ChartCard`, `Reveal`, `AnimatedCounter`,
  `ThemeToggle`, `Navbar`, `Footer`, `RequireAuth`, `AuthProvider`.
* `predict/`: `ImageUploader`, `SampleGallery`, `ModelSelect`, `OverlayViewer` (layer +
  opacity slider), `BeforeAfterSlider` (CSS `clip-path` + a real range input, so it works
  with the keyboard), `ClassBars`, `HazardGauge` (SVG arc), `PredictionResult`,
  `ComparisonGrid`.
* `charts/` (A3): `ConfusionMatrix` (HTML grid heatmap, each cell focusable with a label),
  `RocChart` (Recharts lines, resampled on a common FPR grid so one tooltip shows all four
  classes), `MetricsBarChart` (overall Accuracy/Precision/Recall/F1/mIoU, and per class),
  `GeneralizationChart` (train vs test mIoU). All data comes from `GET /metrics`.
* `history/`: `EditPredictionForm` (PUT), `DeleteConfirm` (DELETE), `ExportButtons`.
* `admin/`: `UsersPanel`, `ModelsPanel`, `PipelinePanel`, `LogsPanel`, `AllPredictionsPanel`,
  `JobProgress`.

*Q: What is "lifted state"?* State kept in the parent so two children can share it. On the
dashboard, `source` (chosen photo) and `result` live in the page; the gallery changes
`source`, the result panel only displays `result`.

*Q: Why does every list have a `key`?* React uses keys to match list items between renders;
with stable keys (ids) it updates only the changed item instead of rebuilding the list.

### Design and accessibility
Soft **neumorphism** (raised/inset shadows), light and dark theme (CSS variables on
`[data-theme]`, saved in localStorage, set before first paint to avoid a flash), Mars-rust
accent darkened to ≥ 4.5 : 1 contrast. Skip link, visible focus outlines, labels on every
input, `aria-live` for results and progress, keyboard-usable sliders and tabs, and
`prefers-reduced-motion` turns animations off. Chart colours were checked with a
colour-blindness validator; every chart has a legend and a table view.

---

## Part 5 · Express export service (export-service/)
* `src/app.js`: `requireAuth` middleware verifies the JWT with the **same secret** (HS256,
  must be `type: "access"`, not expired) → 401 otherwise. Then it calls FastAPI
  `GET /predictions` with the same token (page by page) — so FastAPI's own rule "users only
  see their own predictions" applies. CORS allows only the frontend origin.
* `src/format.js`: CSV (with protection against **CSV injection**: cells starting with
  `= + - @` get a leading `'` so Excel won't run them as formulas) and the HTML report (all
  user text HTML-escaped; strict Content-Security-Policy; no scripts).
* `test/export.test.js`: Node's built-in test runner; FastAPI is replaced with a fake
  `fetch`. *Q: Why a separate service?* The course's learning objective includes Express;
  it also shows services cooperating through one shared token, without sharing a database.

---

## Part 6 · Security checklist in one place (Tier C)
| Threat | What stops it | Where |
|---|---|---|
| Stolen database → passwords | Argon2id salted hashes | `core/security.py` |
| Guessing which accounts exist | same error message + dummy hash timing | `routers/auth.py` |
| Forged / changed token | HS256 signature with a secret from `.env` | `core/security.py` |
| Stolen access token | lives 15 min; kept in memory, not localStorage | `lib/api.ts` |
| Stolen refresh token from DB | only SHA-256 hash stored; rotation; TTL index | `routers/auth.py`, `db.py` |
| JavaScript reading the refresh token (XSS) | httpOnly cookie | `routers/auth.py` |
| Normal user calling admin routes | `AdminUser` dependency → 403 | `core/deps.py` |
| Reading another user's prediction | every query filters by `user_id` → 404 | `routers/predictions.py` |
| Other websites calling the API | CORS allow-list = frontend origin | `main.py`, export `app.js` |
| Bad input / huge uploads | Pydantic validation, type/size/pixel limits | `schemas/`, `services/predictions.py` |
| Regex injection in search | `re.escape` | `routers/predictions.py` |
| Open redirect via `?next=` | `safeNext` only allows `/…` paths | `lib/validation.ts` |
| Secrets in Git | `.env` ignored, `.env.example` committed | `.gitignore` |
| Clickjacking / MIME sniffing | `X-Frame-Options: DENY`, `nosniff` | `next.config.ts` |

## Part 7 · Tests
* `backend/tests/` (pytest, separate test database `marsvision_test`): registration rules and
  duplicates (409), hash ≠ password and never returned, generic login error, refresh
  rotation, 401 for missing/invalid/expired tokens, 403 for users on admin routes, 404 for
  another user's prediction, CRUD round trip, a real prediction (percentages sum to 100,
  confidence in [0, 1]), our metric code vs scikit-learn, and the partial-evaluation merge
  (42 tests).
* `frontend/scripts/screenshots.mjs`: Playwright drives the installed Edge browser through
  the real app (login, analyse, compare, metrics…) and saves the README screenshots. The
  login comes from environment variables, so no password is in the file.
* `export-service/test/`: token checks, paging, CSV injection, HTML escaping, CORS.
* Frontend: `npm run lint`, `npm run build` (type-checks every file and prints the route
  table that proves SSG/ISR/SSR).

## Part 7b · Design polish pass (what changed and why)
* **Still neumorphism**, but shadows are now kept for the things you press or type into
  (cards, buttons, inputs). Navigation links and badges are flat: a hovered or current link is
  just a slightly different background, so the eye is not pulled to every small element.
* **One icon set** (`components/Icon.tsx`): each icon is a small inline SVG that takes the
  colour of its text (`stroke="currentColor"`). Before, we used text symbols and emoji (☀ ☰ ⇆
  🥇) that look different on every computer. The leaderboard medals became numbers 01–03.
* **Spacing on a 4 px grid**: every gap and padding is a multiple of 4 px (0.25 rem = 4 px,
  0.5 rem = 8 px, 1 rem = 16 px …), so equal things have equal sizes.
* **Type**: only weights 500 and 600, sentence-case labels (no tracked ALL CAPS), numbers in the
  mono font. Hierarchy comes from size and colour.
* **One accent**: the rust colour marks the primary button, the current page and the winning
  model. `--accent-ink` is a slightly darker rust used for accent *text* so it passes the 4.5 : 1
  contrast rule on the light background.
* **Calmer motion**: cards move 2 px on hover (was 5), content fades in over 0.5 s (was 0.8 s),
  and only named properties are transitioned (never `all`). Reduced-motion users get none.
* **Landing hero** shows real output: `public/hero/` holds one photo and the terrain map the
  default model produced for it (made by running `ModelRegistry.predict` once). The terrain
  image is clipped to the right half with `clip-path: inset(0 0 0 50%)`.
* **Workspace**: the photo picker is `position: sticky`, so it stays in view while you scroll
  the long result column.

## Part 8 · Quick answers
* **Why MongoDB?** Predictions and metrics are nested documents (per-class lists, confusion
  matrices, ROC curves) that map directly to JSON; no fixed table schema needed.
* **Why FastAPI?** Async, Pydantic validation built in, automatic OpenAPI docs at `/docs`,
  dependency injection for auth.
* **Why a 15-minute access token and a refresh token?** A short life limits damage if the
  token leaks; the refresh cookie avoids logging in every 15 minutes.
* **Why CPU only?** The brief requires it; SegFormer-B0 has 3.7 M parameters and needs well
  under a second per photo on a laptop CPU.
* **What would you improve?** HTTPS + `COOKIE_SECURE=true` in production, rate limiting on
  `/token`, a proper task queue (Celery/RQ) instead of an in-process thread for jobs,
  multi-tab refresh coordination, and more training data for the rare big-rock class.
