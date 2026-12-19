import type { NextRequest } from "next/server";
import { proxy as handleProxy } from "./src/proxy";

export function proxy(request: NextRequest) {
  return handleProxy(request);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icons/|api/|feed/|sitemap\\.xml|robots\\.txt|manifest\\.webmanifest|manifest\\.json).*)"],
};
