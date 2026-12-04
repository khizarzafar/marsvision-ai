# MarsVision AI — Requirements checklist

Every item below comes from the course requirements document (Web Engineering & AI). An item is ticked only
when it is built **and** tested. The "Where" column points at the file, endpoint or page that proves it.
(The requirements document has no section C5; its security headings run C1–C4, then C6.)

Legend: `[ ]` to do · `[~]` built, final check pending · `[x]` done and tested

## Tier A — Frontend (Next.js + React)

### A1. Component-driven UI
| | Requirement | Where |
|---|---|---|
| [x] | UI built from reusable functional components (JSX, props, lifted state) | `frontend/components/` (~40 components, e.g. `NeuCard`, `FormInput`, `OverlayViewer`) |
| [x] | `useState` and `useEffect` for dynamic state; no unnecessary re-renders; every list has a `key` | dashboard, history, metrics |
| [x] | Controlled forms with client-side validation (required, email format, password rules) and clear errors | `/login`, `/register` (live password checklist), history edit, fine-tune form |
| [x] | Loading, empty and error states for every API call | `Loader`, `EmptyState`, `ErrorState` (e.g. empty history: "No predictions yet") |
| [x] | Responsive layout (Flexbox/Grid), works at phone and desktop widths | all pages checked at 375 px and 1280 px, no sideways scroll |

### A2. Rendering strategy
| | Page | Required | Ours | Where |
|---|---|---|---|---|
| [x] | Public landing page | SSG | SSG | `/` (build: ○ static) |
| [x] | Model accuracy documentation | SSG or SSR (ISR optional) | SSG | `/docs` (build: ○ static) |
| [x] | Login and Register | CSR | CSR | `/login`, `/register` |
| [x] | AI workspace dashboard | CSR | CSR | `/dashboard`, `/dashboard/history`, `/dashboard/compare` |
| [x] | Metrics visualisation | CSR (after login, JWT) | CSR | `/metrics` |
| [x] | One ISR page | ISR with `revalidate` | ISR (60 s) | `/leaderboard` (build: revalidate 1m) |
| [x] | App Router, file-based routes, `"use client"` only where needed | | | `frontend/app/` (pages are Server Components; interactive parts are client components) |
| [x] | Private routes redirect unauthenticated users to Login | | | `frontend/proxy.ts` + `RequireAuth` (tested: `/admin` → `/login?next=/admin`) |
| [x] | Each choice justified in the report | | | `docs/WEB_REPORT.md` §3 |
| [x] | Extra: one SSR page | | SSR | `/pipeline` (`dynamic = "force-dynamic"`) |

### A3. Data visualisation (classification metrics)
| | Requirement | Where |
|---|---|---|
| [x] | Confusion matrix | `/metrics` — `ConfusionMatrix` (accessible HTML grid; row % or pixel counts) |
| [x] | ROC curve | `/metrics` — `RocChart` (Recharts, one-vs-rest per class, AUC in legend) |
| [x] | Bar chart of Accuracy, Precision, Recall, F1 | `/metrics` — `MetricsBarChart` (overall + per class, with a table view) |
| [x] | Charts load from the live API, not hard-coded values | `GET /metrics`, `GET /metrics/summary` |

## Tier B — FastAPI and the AI pipeline

| | Requirement | Where |
|---|---|---|
| [x] | Dataset from an approved source (Kaggle), ≥ 1,000 rows and ≥ 5 features | 1,610 image records (Kaggle mirror of AI4Mars) × 22 features: 12 metadata, 4 class fractions, 6 image statistics |
| [x] | Five stages as separate modules, each with a docstring | `backend/pipeline/{gather,clean,features,model,evaluate}.py` |

### B1. Data gathering
| | Requirement | Where |
|---|---|---|
| [x] | Script collects data from Kaggle | `pipeline/gather.py` + `pipeline/kaggle_pack.py` (kaggle CLI; 7,084 files) |
| [x] | Raw record structure defined and validated with Pydantic; invalid records logged and rejected | `RawImageRecord` in `pipeline/gather.py`, `logs/gather_rejected.jsonl` |
| [x] | Raw dataset stored in a versioned `data/raw/` folder (and records in MongoDB) | `data/raw/v1/manifest.json`, collection `dataset_records` |

### B2. Data cleaning
| | Requirement | Where |
|---|---|---|
| [x] | Missing values handled, choice justified | `pipeline/clean.py` (missing file → row removed; missing sol → imputed from the spacecraft clock) |
| [x] | Duplicate rows removed | md5 + stem |
| [x] | Outliers detected and removed (IQR / Z-score) | per-image statistics, IQR bounds fitted on training rows (27 removed) |
| [x] | Text/structural data normalised (case, whitespace, types) | stems, paths, ints |
| [x] | Before/after summary printed and logged | console + `pipeline_runs` collection + `/pipeline` page (1,610 → 1,583) |

### B3. Feature engineering
| | Requirement | Where |
|---|---|---|
| [x] | ≥ 3 transformations | resize, rover/range mask, gray→3ch, ImageNet standardisation, StandardScaler |
| [x] | Transformers fitted on training data only and saved (joblib); identical at inference | `artifacts/preprocess.joblib`; `/predict` calls the same `pipeline/features.py` functions |

### B4. AI model
| | Requirement | Where |
|---|---|---|
| [x] | Model and transformers loaded once at startup (lifespan), not per request | `app/main.py` lifespan → `ModelRegistry` (log: "Models ready") |
| [x] | Protected `POST /predict` with Pydantic request/response models, prediction + confidence | `app/routers/predict.py` (tested: upload 201, non-image 415, empty 422, no token 401) |
| [x] | Every prediction (user, input, output, timestamp) saved to MongoDB | collection `predictions` |

### B5. Metrics
| | Requirement | Where |
|---|---|---|
| [x] | Accuracy, Precision, Recall, F1, Confusion Matrix (classification) | `pipeline/evaluate.py` (+ IoU and ROC/AUC; tested against scikit-learn) |
| [x] | Computed on a held-out test set, split ≥ 80/20 | 1,288 train / 322 expert test (exact 80/20); 1,265 / 318 after cleaning |
| [x] | Stored in MongoDB with model version and timestamp | collection `metrics` (checkpoint sha256[:12] + dataset version) |
| [x] | Secure `GET /metrics` read by the dashboard charts | `app/routers/metrics.py` (401 without a token) |

### B6. API quality
| | Requirement | Where |
|---|---|---|
| [x] | Full CRUD (GET, POST, PUT, DELETE) on ≥ 1 collection | `predictions` (tested in the browser: create, list, edit, search, delete) |
| [x] | Query and path parameters | `GET /predictions?skip&limit&sort&q&kind`, `/predictions/{id}` |
| [x] | Custom exception handlers with meaningful status codes | `app/errors.py` (`{error:{code,message}}`; 401/403/404/409/413/415/422/503) |

## Tier C — Security

| | Requirement | Where |
|---|---|---|
| [x] | All AI execution and metrics routes blocked for unauthenticated users | tests |
| [x] | C1 `POST /auth/register` with Pydantic validation (unique email/username, password strength) | `app/routers/auth.py` |
| [x] | C1 Passwords hashed with a salted modern algorithm (Argon2id) | `app/core/security.py` |
| [x] | C1 Plain-text passwords never stored, logged or returned | tests; the failed-login log entry holds only the login name |
| [x] | C2 OAuth2 `POST /token` with `OAuth2PasswordRequestForm` | `app/routers/auth.py` |
| [x] | C2 Signed, short-lived JWT (15 min) with user id, role, expiry | `app/core/security.py` |
| [x] | C2 Signing secret loaded from environment variables | `.env` / `app/core/config.py` |
| [x] | C3 `Depends` auth scheme: `/predict`, `/metrics`, history reject missing/invalid/expired tokens with 401 | `app/core/deps.py` (tested: forged token → 401) |
| [x] | C3 `get_current_user` dependency decodes and verifies the token | `app/core/deps.py` |
| [x] | C4 Roles `user` and `admin` | `users.role` |
| [x] | C4 Admin-only: retrain or reload the model, view all users' logs, manage users | `app/routers/admin.py`, `/admin` page |
| [x] | C4 403 when a valid user lacks the role | tests (user token on `/admin/users` → 403) |
| [x] | C6 CORS allows only the frontend origin | `app/main.py` and `export-service/src/app.js` (`FRONTEND_ORIGIN`) |
| [x] | C6 Secrets in `.env`, excluded by `.gitignore` | `.gitignore`, `.env.example` files |
| [x] | C6 All inputs validated; generic error message on failed login | "Incorrect username or password" for both wrong user and wrong password |

## Section 5 — Minimum requirements

### 5.1 Frontend
| | Requirement | Where |
|---|---|---|
| [x] | ≥ 1 custom hook | `frontend/hooks/` (`useAuth`, `useApi`, `useJob`, `useMotion`) |
| [x] | ≥ 5 reusable functional components in `components/` | `frontend/components/` |
| [x] | `useState` and `useEffect` for state and API calls | dashboard, history, metrics, admin |
| [x] | ≥ 4 pages | 12 pages |
| [x] | ≥ 1 controlled form with validation, ≥ 1 list rendered with keys | register/login; history cards, sample gallery |
| [x] | Landing + docs use SSG/SSR; AI dashboard uses CSR | |
| [x] | ≥ 3 model-performance charts loaded from the metrics API | confusion matrix, ROC, overall bars, per-class bars, train-vs-test |
| [x] | Dashboard and metrics pages only after login | `proxy.ts` + `RequireAuth` |

### 5.2 Backend
| | Requirement | Where |
|---|---|---|
| [x] | 5 pipeline stages as separate Python files with docstrings | `backend/pipeline/` |
| [x] | Passwords hashed; short-lived JWT on login | |
| [x] | Model loaded once at FastAPI startup | |
| [x] | Users, prediction logs and model metrics saved in MongoDB | collections `users`, `predictions`, `logs`, `metrics` |
| [x] | Bonus: role-based access (user/admin) | |
| [x] | Bonus: refresh tokens | `POST /auth/refresh` (httpOnly cookie, hashed in MongoDB, rotated on use) |

### 5.3 GitHub repository
| | Requirement | Where |
|---|---|---|
| [x] | One repository with `frontend/` and `backend/` | repo root (+ `export-service/`, `docs/`) |
| [~] | README: title, group members and roll numbers, problem, setup/run steps, ≥ 3 screenshots with final metrics | `README.md` (name and roll number to fill in) |
| [x] | No secrets in Git; `.env.example` provided | `git status` checked before the first commit |
| [x] | Instructor can run the project by following the README | fresh-clone test: tests, lint and build pass from a clean clone; an empty database seeds the committed metrics |

## D5 — Rules and academic integrity
| | Requirement | Where |
|---|---|---|
| [x] | Datasets, libraries and AI-assisted code acknowledged in the report | `docs/WEB_REPORT.md` §11 |
| [x] | Pretrained model allowed: full pipeline (cleaning, features, evaluation) implemented, metrics computed by our own code | `pipeline/`, tests vs scikit-learn |
| [x] | Every part explainable in the viva | `docs/VIVA_NOTES.md` |

## Learning objective — Express services
| | Requirement | Where |
|---|---|---|
| [x] | Frontend, FastAPI and an Express service integrated into one documented system | `export-service/` (CSV + printable report, same JWT; 10 tests) |

## Extras (beyond the requirements)
| | Feature | Where |
|---|---|---|
| [x] | Model switcher and side-by-side comparison of 4 checkpoints | `/dashboard/compare` |
| [x] | Overlay opacity, before/after slider, confidence heatmap, per-class %, hazard score | `/dashboard` |
| [x] | Ground-truth compare on expert test images (with per-image mIoU) | `/dashboard` gallery |
| [x] | Live pipeline progress (server-sent events) | `/admin` → Pipeline (tested: Clean stage streamed live through the Next.js proxy) |
| [x] | Decoder fine-tune job on CPU, new model version | `/admin` → Models (tested: 10 steps → new version, auto-evaluated) |
| [x] | Light/dark neumorphism theme, reduced-motion support | `frontend/app/globals.css` + CSS modules |
