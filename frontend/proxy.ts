// Next.js Proxy (formerly "middleware"): runs on the server before a matching page loads.
//
// Private pages need a login. If the browser has no refresh-token cookie at all, there is
// no session to restore, so we redirect to /login straight away (and come back afterwards
// via ?next=). This is a fast first check only: the cookie's value is verified by FastAPI,
// and every private API route checks the JWT itself.

import { NextResponse, type NextRequest } from "next/server";

export function proxy(request: NextRequest) {
  if (!request.cookies.has("mv_refresh")) {
    const url = new URL("/login", request.url);
    url.searchParams.set("next", request.nextUrl.pathname);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/dashboard/:path*", "/metrics/:path*", "/admin/:path*"],
};
