import { type NextRequest, NextResponse } from "next/server";

/** One shared password. There are no user accounts yet, so real data must not be served without it. */
export function proxy(request: NextRequest) {
  const password = process.env.APP_PASSWORD;
  if (!password) {
    if (process.env.NODE_ENV === "production" && process.env.DATABASE_URL) {
      return new NextResponse("APP_PASSWORD를 설정해야 합니다.", { status: 503, headers: { "content-type": "text/plain; charset=utf-8" } });
    }
    return NextResponse.next();
  }
  const [scheme, value] = (request.headers.get("authorization") ?? "").split(" ");
  if (scheme === "Basic" && value) {
    try {
      const given = new TextDecoder().decode(Uint8Array.from(atob(value), (c) => c.charCodeAt(0)));
      if (given.slice(given.indexOf(":") + 1) === password) return NextResponse.next();
    } catch {
      // not Base64: ask again
    }
  }
  return new NextResponse("비밀번호가 필요합니다.", {
    status: 401, headers: { "www-authenticate": 'Basic realm="ERP", charset="UTF-8"', "content-type": "text/plain; charset=utf-8" },
  });
}
export const config = { matcher: "/((?!_next/static|_next/image).*)" };
