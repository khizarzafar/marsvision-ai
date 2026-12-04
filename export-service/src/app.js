// MarsVision AI — export service (Express).
//
// A small second backend that turns a user's prediction history into a CSV file or a
// printable HTML report. It never touches MongoDB itself:
//   1. it checks the caller's JWT access token with the SAME secret FastAPI signs it with
//      (so a forged or expired token is refused here, with 401, before any work);
//   2. it asks FastAPI for the history, forwarding that same token, so FastAPI applies its
//      own rules (a user only ever sees their own predictions).

import cors from "cors";
import express from "express";
import jwt from "jsonwebtoken";
import { toCsv, toReportHtml } from "./format.js";

const MAX_ITEMS = 1000; // safety cap: 10 pages of 100
const PAGE = 100;

class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function createApp(config) {
  const { jwtSecret, apiUrl, frontendOrigin, fetchImpl = fetch } = config;
  if (!jwtSecret || jwtSecret.length < 32) throw new Error("JWT_SECRET must be set (at least 32 characters)");

  const app = express();
  app.disable("x-powered-by");
  // Only our frontend may call this service from a browser.
  app.use(cors({
    origin: frontendOrigin,
    methods: ["GET"],
    allowedHeaders: ["Authorization"],
    exposedHeaders: ["Content-Disposition"],
  }));
  app.use((req, res, next) => {
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Cache-Control", "no-store"); // personal data: never cache
    next();
  });

  // Middleware: require a valid access token, put its claims on req.user.
  function requireAuth(req, res, next) {
    const header = req.get("Authorization") ?? "";
    const token = header.startsWith("Bearer ") ? header.slice(7).trim() : null;
    if (!token) return next(new HttpError(401, "not_authenticated", "Log in to export your history"));
    try {
      const claims = jwt.verify(token, jwtSecret, { algorithms: ["HS256"], requiredClaims: ["exp", "sub"] });
      if (claims.type !== "access") throw new Error("wrong token type");
      req.user = claims;
      req.token = token;
      next();
    } catch {
      next(new HttpError(401, "invalid_token", "Your session has expired or the token is invalid"));
    }
  }

  async function loadHistory(token) {
    const items = [];
    for (let skip = 0; skip < MAX_ITEMS; skip += PAGE) {
      let res;
      try {
        res = await fetchImpl(`${apiUrl}/predictions?skip=${skip}&limit=${PAGE}&sort=-created_at`, {
          headers: { Authorization: `Bearer ${token}` },
        });
      } catch {
        throw new HttpError(502, "api_unreachable", "The main API is not reachable");
      }
      if (res.status === 401) throw new HttpError(401, "invalid_token", "Your session has expired");
      if (!res.ok) throw new HttpError(502, "api_error", `The main API answered ${res.status}`);
      const page = await res.json();
      items.push(...page.items);
      if (items.length >= page.total || page.items.length < PAGE) break;
    }
    return items;
  }

  app.get("/health", (req, res) => res.json({ status: "ok" }));

  app.get("/export/history.csv", requireAuth, async (req, res) => {
    const items = await loadHistory(req.token);
    const date = new Date().toISOString().slice(0, 10);
    res.type("text/csv; charset=utf-8");
    res.attachment(`marsvision-history-${date}.csv`);
    res.send(toCsv(items));
  });

  app.get("/export/report", requireAuth, async (req, res) => {
    const items = await loadHistory(req.token);
    res.type("html");
    // The report is static: no scripts, no outside resources.
    res.set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'");
    res.send(toReportHtml(items, {
      username: req.user.username ?? req.user.sub,
      generatedAt: new Date().toISOString().slice(0, 16).replace("T", " ") + " UTC",
    }));
  });

  app.use((req, res) => res.status(404).json({ error: { code: "not_found", message: "Not found" } }));

  // Error handler: the same JSON error shape as FastAPI, and no stack traces to the client.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err instanceof HttpError ? err.status : 500;
    if (status === 500) console.error(err);
    if (status === 401) res.set("WWW-Authenticate", "Bearer");
    res.status(status).json({
      error: { code: err.code ?? "server_error", message: status === 500 ? "Export failed" : err.message },
    });
  });

  return app;
}
