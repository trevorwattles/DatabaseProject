// Optimistic auth check: send visitors with no session cookie to /signin
// before rendering. The real check (session row + membership) happens in
// requireMember(); this only avoids rendering pages for signed-out users.
import { NextResponse, type NextRequest } from "next/server";

const SESSION_COOKIES = ["authjs.session-token", "__Secure-authjs.session-token"];

export function proxy(request: NextRequest) {
  const hasSession = SESSION_COOKIES.some((name) => request.cookies.has(name));
  if (!hasSession) {
    return NextResponse.redirect(new URL("/signin", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/waste/:path*",
    "/counts/:path*",
    "/orders/:path*",
    "/recipes/:path*",
    "/ingredients/:path*",
    "/suppliers/:path*",
    "/onboarding/:path*",
  ],
};
