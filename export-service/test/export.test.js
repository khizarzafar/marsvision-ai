// Run: npm test   (Node's built-in test runner; FastAPI is replaced by a fake fetch)
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import jwt from "jsonwebtoken";
import { createApp } from "../src/app.js";
import { csvCell, escapeHtml, toCsv } from "../src/format.js";

const SECRET = "test-secret-that-is-at-least-32-characters-long";
const ITEM = {
  id: "abc", created_at: "2026-12-01T10:00:00Z", title: "=HYPERLINK(\"x\")", notes: "a, \"quoted\"\nline",
  kind: "single", source: "upload", model_name: "SegFormer-B0", confidence: 0.91,
  class_percentages: { soil: 50, bedrock: 30, sand: 15, big_rock: 5 },
  hazard: { drivability: 70, hazard_level: "moderate" },
};

const token = (claims = {}, secret = SECRET, opts = { expiresIn: "15m" }) =>
  jwt.sign({ sub: "u1", username: "alice", role: "user", type: "access", ...claims }, secret, opts);

let server, base, apiCalls;
before(async () => {
  apiCalls = [];
  const fakeFetch = async (url, init) => {
    apiCalls.push({ url, auth: init.headers.Authorization });
    const skip = Number(new URL(url).searchParams.get("skip"));
    // 150 predictions in total -> the service must ask for two pages
    const items = Array.from({ length: skip === 0 ? 100 : 50 }, (_, i) => ({ ...ITEM, id: `p${skip + i}` }));
    return new Response(JSON.stringify({ items, total: 150, skip, limit: 100 }), { status: 200 });
  };
  const app = createApp({ jwtSecret: SECRET, apiUrl: "http://api.test", frontendOrigin: "http://localhost:3000", fetchImpl: fakeFetch });
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

describe("authentication", () => {
  it("401 without a token", async () => {
    const res = await fetch(`${base}/export/history.csv`);
    assert.equal(res.status, 401);
    assert.equal((await res.json()).error.code, "not_authenticated");
  });
  it("401 for a token signed with another secret", async () => {
    const res = await fetch(`${base}/export/history.csv`, {
      headers: { Authorization: `Bearer ${token({}, "another-secret-that-is-also-32-chars-long!!")}` } });
    assert.equal(res.status, 401);
  });
  it("401 for an expired token", async () => {
    const expired = token({ exp: Math.floor(Date.now() / 1000) - 60 }, SECRET, {});
    const res = await fetch(`${base}/export/report`, { headers: { Authorization: `Bearer ${expired}` } });
    assert.equal(res.status, 401);
  });
  it("401 for a refresh-type token", async () => {
    const res = await fetch(`${base}/export/report`, { headers: { Authorization: `Bearer ${token({ type: "refresh" })}` } });
    assert.equal(res.status, 401);
  });
});

describe("exports", () => {
  it("CSV has every prediction (two API pages) and forwards the token", async () => {
    apiCalls.length = 0;
    const t = token();
    const res = await fetch(`${base}/export/history.csv`, { headers: { Authorization: `Bearer ${t}` } });
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type"), /text\/csv/);
    assert.match(res.headers.get("content-disposition"), /attachment; filename="?marsvision-history-\d{4}-\d{2}-\d{2}\.csv/);
    const lines = (await res.text()).trim().split("\r\n");
    // header + 150 rows (the "\n" inside a quoted note is not a row break: rows end in "\r\n")
    assert.equal(lines.length, 1 + 150);
    assert.equal(apiCalls.length, 2);
    assert.ok(apiCalls.every((c) => c.auth === `Bearer ${t}`));
  });
  it("HTML report escapes user text", async () => {
    const res = await fetch(`${base}/export/report`, { headers: { Authorization: `Bearer ${token()}` } });
    const html = await res.text();
    assert.equal(res.status, 200);
    assert.match(html, /MarsVision AI — Prediction history report/);
    assert.ok(html.includes("&quot;quoted&quot;"));
    assert.match(res.headers.get("content-security-policy"), /default-src 'none'/);
  });
  it("CORS allows only the frontend origin", async () => {
    const ok = await fetch(`${base}/health`, { headers: { Origin: "http://localhost:3000" } });
    assert.equal(ok.headers.get("access-control-allow-origin"), "http://localhost:3000");
    const other = await fetch(`${base}/health`, { headers: { Origin: "http://evil.example" } });
    assert.notEqual(other.headers.get("access-control-allow-origin"), "http://evil.example");
  });
});

describe("formatting", () => {
  it("defuses spreadsheet formulas and quotes special characters", () => {
    assert.equal(csvCell("=1+1"), "'=1+1");
    assert.equal(csvCell("-5"), "'-5");
    assert.equal(csvCell('say "hi", ok'), '"say ""hi"", ok"');
    assert.equal(csvCell(null), "");
  });
  it("escapes HTML", () => {
    assert.equal(escapeHtml("<script>alert('x')</script>"), "&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt;");
  });
  it("CSV starts with a UTF-8 BOM and a header", () => {
    const csv = toCsv([]);
    assert.ok(csv.startsWith("﻿id,created_at,title"));
  });
});
