# MarsVision AI — Terrain Segmentation Web App

A secure full-stack AI web application that turns a photo from NASA's Curiosity rover into a
terrain map. A deep-learning model labels every pixel as **soil, bedrock, sand or big rock**;
the app shows the map over the photo with its confidence, the terrain mix and a drivability
score, saves every prediction to the user's history, and visualises how accurate each model
is on held-out expert-labelled photos.

**Group members**

| Name | Roll number |
|---|---|
| _your name_ | _your roll number_ |

**Stack:** Next.js 16 (App Router, React 19, TypeScript) · FastAPI · MongoDB · Express ·
PyTorch (CPU) · Recharts

## The problem

Rovers must avoid loose sand (wheels sink) and big rocks (obstacles). Human planners label
terrain in rover photos by hand. This app runs that classification automatically, per pixel,
on a normal laptop CPU, using models trained on the **AI4Mars** dataset (NASA JPL, CC BY 4.0).
The model training itself was a separate deep-learning project; this web app reuses its
four trained checkpoints and implements the full data pipeline, serving, security and
evaluation as a web system.

## Final metrics

Own evaluation of every model on the cleaned expert test set (318 photos, pixels on which
at least 3 experts agreed), computed by `backend/pipeline/evaluate.py`:

| # | Model | Test mIoU | Pixel acc. | Precision | Recall | F1 | Big-rock IoU | Train mIoU | CPU s / photo |
|---|---|---|---|---|---|---|---|---|---|
| 1 | SegFormer-B0 (cross-entropy) | **0.896** | 98.4% | 91.1% | 98.1% | 94.0% | 0.688 | 0.934 | 0.11 |
| 2 | U-Net + EfficientNet-B0 | 0.847 | 98.5% | 86.1% | 98.0% | 90.2% | 0.496 | 0.956 | 0.24 |
| 3 | U-Net (trained from scratch) | 0.825 | 98.1% | 84.6% | 96.0% | 88.4% | 0.431 | 0.767 | 0.48 |
| 4 | SegFormer-B0 (weighted CE + Dice) — *app default* | 0.823 | 98.3% | 83.7% | 98.1% | 88.0% | 0.405 | 0.892 | 0.13 |

Precision, recall and F1 are macro averages over the four classes. Every number matches the
deep-learning project's own test results to within 0.001, an independent check of the
pipeline. The app's default model was chosen on the **validation** set (best validation mIoU,
0.849), never on the test set; the plain cross-entropy SegFormer turns out stronger on test.
Cleaning removed 4 test photos with almost no labelled pixels, which changes mIoU by less than
0.00001. Full charts (confusion matrix, ROC curves, per-class bars) are on `/metrics`.

## Screenshots

**Metrics dashboard** (CSR, after login): headline scores, accuracy/precision/recall/F1 bars,
confusion matrix and ROC curves, all loaded from `GET /metrics`.

![Metrics dashboard](docs/screenshots/04-metrics.png)

**Leaderboard** (ISR, refreshed at most once a minute): the final metrics of all four models.

![Leaderboard](docs/screenshots/05-leaderboard.png)

**Workspace**: a sample photo analysed by the default model, with the terrain overlay, the
before/after slider, the terrain mix, the drivability score and the comparison with the
experts' labels (mIoU 0.870 on this photo).

![Workspace result](docs/screenshots/02-workspace-result.png)

More: [landing page](docs/screenshots/01-landing.png) ·
[all four models side by side](docs/screenshots/03-compare.png) ·
[data pipeline (SSR)](docs/screenshots/06-pipeline.png) ·
[history on a phone, light theme](docs/screenshots/07-history-phone-light.png).
The screenshots are taken by `frontend/scripts/screenshots.mjs`.

## Architecture

```
Browser ──/api/*──► Next.js :3000 ──rewrite──► FastAPI :8000 ──► MongoDB :27017
   │                (SSG / ISR / SSR pages)       ▲
   └──/export/* + JWT──► Express :4000 ──same JWT─┘
```

| Folder | What it is |
|---|---|
| `frontend/` | Next.js app: pages in `app/`, components, hooks, API client |
| `backend/app/` | FastAPI: auth (OAuth2 + JWT + refresh cookie), RBAC, predictions CRUD, metrics, admin, jobs |
| `backend/pipeline/` | The five AI stages: `gather.py`, `clean.py`, `features.py`, `model.py`, `evaluate.py` |
| `backend/ml/` | Network and loss code copied from the DL project (origin in each file header) |
| `backend/models/` | The four trained checkpoints (copied from the DL project) |
| `export-service/` | Express service: CSV + printable report of a user's history |
| `docs/` | `WEB_REPORT.md` (report), `REQUIREMENTS_CHECKLIST.md`, `VIVA_NOTES.md`, screenshots |

## Setup (Windows, CPU only)

You need **Python 3.12**, **Node.js 22+**, **MongoDB Community Server 8** (running as a
service on `mongodb://127.0.0.1:27017`) and, only to re-download the data, a **Kaggle
account** with an API token in `C:\Users\<you>\.kaggle\`.

### 1. Backend (FastAPI)
```powershell
cd backend
python -m venv .venv
.venv\Scripts\python -m pip install --upgrade pip
.venv\Scripts\python -m pip install -r requirements.txt
copy .env.example .env
```
Edit `backend\.env` and set `JWT_SECRET` to a long random value, e.g. the output of:
```powershell
.venv\Scripts\python -c "import secrets; print(secrets.token_urlsafe(48))"
```
Create your admin account (it asks for a password):
```powershell
.venv\Scripts\python -m scripts.create_admin --username admin --email admin@example.com
```
Start the API (loads the four models once, then listens on port 8000):
```powershell
.venv\Scripts\python -m uvicorn app.main:app --port 8000
```
On a fresh database the app seeds the committed evaluation results, so the charts work
before you run the pipeline. API docs: http://127.0.0.1:8000/docs

### 2. Export service (Express)
```powershell
cd export-service
npm install
copy .env.example .env
```
Put the **same** `JWT_SECRET` as in `backend\.env` into `export-service\.env`, then:
```powershell
npm start
```

### 3. Frontend (Next.js)
```powershell
cd frontend
npm install
copy .env.example .env.local
npm run dev
```
Open http://localhost:3000, register an account and analyse a sample photo.
For a production build: `npm run build` then `npm start`.

**Ports already in use?** Every address comes from an environment variable. For example, with
the API on 8001 and the site on 3001: start uvicorn with `--port 8001`, set
`BACKEND_URL=http://127.0.0.1:8001` for the frontend (`.env.local`), set
`API_URL=http://127.0.0.1:8001` and `FRONTEND_ORIGIN=http://localhost:3001` for the export
service, set `FRONTEND_ORIGIN=http://localhost:3001` in `backend\.env`, and run `npx next dev --port 3001`.

### 4. (Optional) Re-run the data pipeline
Downloads 1,610 photos (~570 MB) from Kaggle, then cleans, prepares and evaluates. The
admin page can run the same stages with live progress.
```powershell
cd backend
.venv\Scripts\python -m pipeline.run_all
```
Stages can also be run one at a time, e.g. `python -m pipeline.clean`.

## Tests
```powershell
cd backend;  .venv\Scripts\python -m pytest -q
cd export-service;  npm test
cd frontend;  npm run lint;  npm run build
```

## Data and credits
* **AI4Mars** dataset — NASA Jet Propulsion Laboratory, CC BY 4.0 (Kaggle mirror
  `darshannnnnn/ai4mars-raw`). The gallery photos in `backend/samples/` are resized copies.
* Models and training code: the author's own deep-learning project (separate subject).
* Full acknowledgements of libraries and AI-assisted code: `docs/WEB_REPORT.md`.
