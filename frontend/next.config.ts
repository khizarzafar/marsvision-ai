import type { NextConfig } from "next";

// Where FastAPI runs. Used on the Next.js server only (rewrites and server-side fetches).
const BACKEND_URL = process.env.BACKEND_URL ?? "http://127.0.0.1:8000";

const nextConfig: NextConfig = {
  // We use the classic rendering model (route segment config: `revalidate`, `dynamic`),
  // which maps one-to-one onto the SSG / SSR / ISR / CSR table of the course. The newer,
  // optional `cacheComponents` model is therefore left off (see docs/WEB_REPORT.md §3).
  cacheComponents: false,

  // The browser calls /api/... on this site; Next.js forwards it to FastAPI (a reverse
  // proxy). Browser and API then share one origin, so the httpOnly refresh-token cookie is
  // a first-party cookie that proxy.ts can also see.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${BACKEND_URL}/:path*` }];
  },

  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },
};

export default nextConfig;
