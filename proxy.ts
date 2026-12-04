import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { loginUrl, readAuth, SESSION_COOKIE } from "@/lib/session";

// Logging in happens at auth.hackerfabiitb.org (the shared hackerfab login);
// this app's old /login and /setup pages just send people there.
const OLD_LOGIN_PATHS = ["/login", "/setup"];

export async function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;

  // Let API routes handle their own auth
  if (path.startsWith("/api/")) return NextResponse.next();

  const auth = await readAuth(req.cookies.get(SESSION_COOKIE)?.value);
  const home = new URL("/", req.url).toString();

  if (OLD_LOGIN_PATHS.some((p) => path === p || path.startsWith(p + "/"))) {
    return NextResponse.redirect(auth.kind === "ok" ? home : loginUrl(home, auth.kind === "no-access"));
  }

  // Not logged in (or no inventory access) → the shared login, then back here
  if (auth.kind !== "ok") {
    return NextResponse.redirect(loginUrl(req.nextUrl.href, auth.kind === "no-access"));
  }

  // Admin-only route guard
  if (path.startsWith("/admin") && !auth.session.isAdmin) {
    return NextResponse.redirect(new URL("/", req.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
