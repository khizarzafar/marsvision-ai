# MarsVision AI — Deployment

Three places, because each part needs a different kind of host:

| Part | Host | Why |
|---|---|---|
| Next.js website | **Vercel** (root directory `frontend`) | Vercel is built for Next.js |
| FastAPI + AI models, Express export service | **Render** (`render.yaml`) | They are always-on servers; PyTorch is too big for a Vercel function (250 MB limit) |
| Database | **MongoDB Atlas** (free M0) | Render has no database; Atlas is the hosted MongoDB |

Browsers only ever talk to the Vercel address. Next.js forwards `/api/...` to FastAPI (the `rewrites()` in
`frontend/next.config.ts`), so the login cookie stays a first-party cookie and no CORS setup is needed for the API.

## Order (each step needs the address from the one before)
1. **Atlas**: create a free cluster, a database user, allow network access `0.0.0.0/0`, and copy the
   connection string (`mongodb+srv://...`). The app creates its collections and seeds the committed metrics
   and sample list on first start.
2. **Render**: New → Blueprint → pick this repo. Render reads `render.yaml` and asks for the values marked
   `sync: false`: `MONGODB_URI` (from Atlas), and `FRONTEND_ORIGIN` / `API_URL` (see step 3; use a placeholder
   first and edit them afterwards). `JWT_SECRET` is generated for both services automatically.
3. **Vercel**: Add New → Project → import the repo, **Root Directory = `frontend`**. Environment variables:
   `BACKEND_URL` = the `marsvision-api` address from Render, `NEXT_PUBLIC_EXPORT_URL` = the
   `marsvision-export` address. Deploy.
4. Go back to Render and set `FRONTEND_ORIGIN` (both services) to the Vercel address; they restart.

## Things to know
* **Free-tier limits.** Render's free web services sleep after 15 minutes idle, so the first request takes
  about a minute. The API has 512 MB of RAM, so `MODEL_KEYS` loads only the default model; the compare page and
  model switcher then show one model, while the leaderboard and metrics still show all four (they come from MongoDB).
  Set `MODEL_KEYS` empty on a bigger plan to load all four.
* **Admin account.** Register normally, then promote that user in Atlas (set `role` to `admin` in the `users`
  collection) or run `python scripts/create_admin.py` with `MONGODB_URI` pointing at Atlas.
* **Secrets** (`MONGODB_URI`, `JWT_SECRET`) live only in the hosts' environment settings, never in Git.
