import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const PUBLIC = ["/login", "/auth/signout"];
// Reachable with no login at all: the public client results pages and the scheduled sender (which checks its own secret).
const OPEN = ["/r", "/api/cron"];

/**
 * A client's own address, for example usp.victorysync.com/client, shows that client's public results page.
 * Any client works the same way: the first part of the host name is the page address.
 */
function clientHost(request: NextRequest): string | null {
  const host = (request.headers.get("host") ?? "").toLowerCase().split(":")[0];
  const app = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/^https?:\/\//, "").split(/[/:]/)[0].toLowerCase();
  const m = /^([a-z0-9][a-z0-9-]{1,60})\.victorysync\.com$/.exec(host);
  if (!m || host === app || ["www", "app", "os", "join", "dash"].includes(m[1])) return null;
  return m[1];
}

export async function proxy(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC.some((p) => path === p || path.startsWith(`${p}/`));

  const slug = clientHost(request);
  if (slug && (path === "/client" || path === "/")) {
    const to = request.nextUrl.clone();
    to.pathname = `/r/${slug}`;
    return NextResponse.rewrite(to);
  }
  if (OPEN.some((p) => path === p || path.startsWith(`${p}/`))) return NextResponse.next();

  // Not configured yet: only the login page (which explains what is missing) is reachable.
  if (!url || !key) {
    return isPublic ? NextResponse.next() : NextResponse.redirect(new URL("/login", request.url));
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        for (const { name, value } of list) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of list) response.cookies.set(name, value, options);
      },
    },
  });

  // Checks the login and refreshes it when it is about to expire. The token's signature is checked
  // here against the project's public signing key (cached for 10 minutes), so a normal page load
  // does not wait for a call to Supabase. A forged or expired token is rejected all the same.
  const { data } = await supabase.auth.getClaims();

  if (!data?.claims?.sub && !isPublic) {
    const login = new URL("/login", request.url);
    const redirect = NextResponse.redirect(login);
    for (const c of response.cookies.getAll()) redirect.cookies.set(c);
    return redirect;
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
