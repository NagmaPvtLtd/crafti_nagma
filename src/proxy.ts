import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import createMiddleware from "next-intl/middleware";

import { MyJWT } from "./types/User/JWT.types";
import {
  rateLimitMiddleware,
  type RateLimitFallback,
} from "./lib/Redis/rateLimiter.redis";
import { UserRole } from "./types/User/UserRow.types";
import {
  LOCALE_SCOPED_PREFIXES,
  AppLocale,
  isAppLocale,
  routing,
  stripLocalePath,
} from "./i18n/routing";

/* Locale resolution mirrors next-intl's middleware: path segment →
 * `NEXT_LOCALE` cookie → `Accept-Language` → default locale. The redirect
 * helpers below use this so an auth bounce keeps the visitor on the page
 * they were reading (e.g. `/hi/cart` → `/hi/login`), not the unprefixed
 * default. */
function localePrefixed(
  req: NextRequest,
  targetPath: string,
): string {
  const prefixMatch = targetPath.match(/^\/(en|hi)\//);
  if (prefixMatch) return targetPath;

  const cookieConfig =
    routing.localeCookie && typeof routing.localeCookie === "object"
      ? routing.localeCookie
      : undefined;
  const cookieName = cookieConfig?.name ?? "NEXT_LOCALE";
  const cookie = req.cookies.get(cookieName);
  if (
    cookie?.value &&
    isAppLocale(cookie.value as AppLocale)
  ) {
    return `/${cookie.value}${targetPath}`;
  }

  const accept = req.headers.get("accept-language");
  if (accept) {
    const headerLocales = accept
      .split(",")
      .map((entry) => {
        const [tag, ...rest] = entry.split(";");
        const q = rest.find((part) => part.startsWith("q="))?.slice(2);
        const priority = q != null ? parseFloat(q) : 1;
        return { tag: tag.trim().toLowerCase(), priority };
      });
    const sorted = headerLocales.sort(
      (a, b) => b.priority - a.priority || a.tag.localeCompare(b.tag),
    );
    for (const entry of sorted) {
      if (isAppLocale(entry.tag as AppLocale)) {
        return `/${entry.tag}${targetPath}`;
      }
    }
    const match = sorted.find((entry) =>
      isAppLocale(entry.tag as AppLocale),
    );
    if (match) return `/${match.tag}${targetPath}`;
  }

  return targetPath;
}

/* =============================================================================
 * PROXY / MIDDLEWARE — REFERENCE
 * =============================================================================
 *
 * ROLE HIERARCHY (low → high):
 *   customer < manager < admin < super_admin
 *   hasRole(user, "admin") is true for admin AND super_admin.
 *
 * API GROUPS (mirror of app/api/* folder layout):
 *   /api/auth          public       NextAuth
 *   /api/public        public       products, webhooks
 *   /api/user          customer+    cart, orders, profile — except a guest
 *                                   `GET /api/user/cart`, which answers 200 with
 *                                   an empty cart (mutations stay 401)
 *   /api/manager       manager+     products, categories, orders
 *   /api/admin         admin+       users, payments, audit logs
 *   /api/admin-super   super_admin  settings, roles
 *
 * PAGE GROUPS:
 *   /admin/settings  super_admin only (settings / access control)
 *   /admin/redis     super_admin only (Redis cache control)
 *   /admin/*       staff (manager and above)
 *   /manager/*     staff (manager and above)
 *   /dashboard/*   any authenticated user
 *   /cart          any authenticated user (login-first cart, no guest carts)
 *   everything else  public — works for logged-in and logged-out visitors
 *
 * AUTH STATE:
 *   Banned / inactive users are treated as logged out on every request.
 *
 * RATE LIMITING:
 *   Applied to every /api/* route except exact paths listed in
 *   RATE_LIMIT_EXCLUDED_PATHS.
 *
 * I18N ROUTING:
 *   The whole frontend is multilingual — English (unprefixed, the default) and
 *   Hindi (`/hi/…`). Auth decisions run first on the locale-stripped path,
 *   then the page is handed to next-intl's middleware, which rewrites
 *   unprefixed URLs to the default locale and redirects visitors to their
 *   cookie / Accept-Language locale. That covers the storefront, the
 *   dashboard and the staff panels (/login, /manager, /admin). Only `/api/*`
 *   is never locale-rewritten.
 * ========================================================================== */

/**
 * next-intl's request handler: resolves the locale (path segment →
 * `NEXT_LOCALE` cookie → `Accept-Language` → default), rewrites unprefixed
 * URLs to the default locale and sets the locale cookie. Invoked for every
 * page in the app, never for the APIs.
 */
const handleI18nRouting = createMiddleware(routing);

const ROLE_WEIGHT: Record<UserRole, number> = {
  customer: 0,
  manager: 1,
  admin: 2,
  super_admin: 3,
};

function hasRole(user: MyJWT | null, minRole: UserRole): boolean {
  if (!user?.role) return false;
  const userWeight = ROLE_WEIGHT[user.role as UserRole] ?? -1;
  return userWeight >= ROLE_WEIGHT[minRole];
}

const API_AUTH = "/api/auth";
const API_PUBLIC = "/api/public";
const API_USER = "/api/user";
/** The one guest-readable user path: `GET /api/user/cart` returns an empty
 *  cart with 200 for a visitor who is not signed in. Every other method and
 *  every other `/api/user/*` path still needs a signed-in user. */
const API_CART = "/api/user/cart";
const API_MANAGER = "/api/manager";
const API_ADMIN = "/api/admin";
const API_ADMIN_SUPER = "/api/admin-super";

const PAGES_ADMIN = "/admin";
/** Pages under /admin that a plain admin must not reach — super_admin only. */
const PAGES_ADMIN_SUPER: readonly string[] = ["/admin/settings", "/admin/redis"];
const PAGES_DASHBOARD = "/dashboard";
const PAGES_CART = "/cart";
const PAGES_MANAGER = "/manager";

// Add exact API paths here to opt them out of rate limiting.
const RATE_LIMIT_EXCLUDED_PATHS: ReadonlySet<string> = new Set([
  `${API_AUTH}/session`,
  `${API_AUTH}/csrf`,
  /* Razorpay retries a webhook on failure; a 429 would delay the retry. */
  `${API_PUBLIC}/webhooks/razorpay`,
]);

/**
 * One rate-limit rule. `fallback` is what the rule does while Redis is down:
 * `degraded` (the default) keeps throttling from an in-process bucket, `open`
 * lets the request through, `closed` answers 429.
 *
 * Sign-in, profile updates and review submits are `closed`: an outage must not
 * hand out an unmetered password oracle or a spam cannon. Reading routes
 * degrade, so a Redis hiccup slows the storefront down instead of breaking it.
 */
interface RateLimitRule {
  prefix: string;
  maxRequests: number;
  windowMs: number;
  blockTimeMs: number;
  fallback?: RateLimitFallback;
}

const RATE_LIMIT_RULES: readonly RateLimitRule[] = [
  {
    prefix: `${API_AUTH}/callback/credentials`,
    maxRequests: 250,
    windowMs: 60_000,
    blockTimeMs: 5 * 60_000,
    fallback: "closed",
  },
  {
    prefix: `${API_AUTH}/profile/update-profile`,
    maxRequests: 250,
    windowMs: 60_000,
    blockTimeMs: 5 * 60_000,
    fallback: "closed",
  },
  {
    prefix: `${API_AUTH}/profile/update-upi`,
    maxRequests: 250,
    windowMs: 60_000,
    blockTimeMs: 5 * 60_000,
    fallback: "closed",
  },
  {
    prefix: API_AUTH,
    maxRequests: 250,
    windowMs: 60_000,
    blockTimeMs: 5 * 60_000,
  },
  {
    prefix: `${API_USER}/review-submit`,
    maxRequests: 10,
    windowMs: 60_000,
    blockTimeMs: 5 * 60_000,
    fallback: "closed",
  },
  {
    prefix: API_PUBLIC,
    maxRequests: 60,
    windowMs: 60_000,
    blockTimeMs: 60_000,
  },
  {
    // Sending a suggestion is a write that reaches a human inbox, so it is
    // metered tighter than the rest of `/api/user` and stays closed while
    // Redis is down. First match wins, so it sits above the generic rule.
    prefix: `${API_USER}/suggestions`,
    maxRequests: 10,
    windowMs: 60_000,
    blockTimeMs: 5 * 60_000,
    fallback: "closed",
  },
  {
    prefix: API_USER,
    maxRequests: 250,
    windowMs: 60_000,
    blockTimeMs: 5 * 60_000,
  },
  {
    prefix: API_MANAGER,
    maxRequests: 150,
    windowMs: 60_000,
    blockTimeMs: 5 * 60_000,
  },
  {
    prefix: API_ADMIN,
    maxRequests: 100,
    windowMs: 60_000,
    blockTimeMs: 5 * 60_000,
  },
  {
    prefix: API_ADMIN_SUPER,
    maxRequests: 60,
    windowMs: 60_000,
    blockTimeMs: 5 * 60_000,
  },
];

type ApiGroup =
  | "auth"
  | "public"
  | "user"
  | "manager"
  | "admin"
  | "admin-super"
  | "unknown";

function isApi(path: string): boolean {
  return path.startsWith("/api/");
}

function matchesPrefix(path: string, prefixes: readonly string[]): boolean {
  return prefixes.some((p) => path === p || path.startsWith(p + "/"));
}

function apiGroup(path: string): ApiGroup {
  if (matchesPrefix(path, [API_AUTH])) return "auth";
  if (matchesPrefix(path, [API_PUBLIC])) return "public";
  if (matchesPrefix(path, [API_USER])) return "user";
  if (matchesPrefix(path, [API_MANAGER])) return "manager";
  if (matchesPrefix(path, [API_ADMIN_SUPER])) return "admin-super";
  if (matchesPrefix(path, [API_ADMIN])) return "admin";
  return "unknown";
}

function shouldRateLimit(path: string): boolean {
  if (!isApi(path)) return false;
  return !RATE_LIMIT_EXCLUDED_PATHS.has(path);
}

function rateLimitOverrideFor(path: string): RateLimitRule | undefined {
  return RATE_LIMIT_RULES.find((r) => matchesPrefix(path, [r.prefix]));
}

function respondUnauthorized(req: NextRequest, path: string): NextResponse {
  if (isApi(path)) {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401 },
    );
  }
  const url = req.nextUrl.clone();
  url.pathname = localePrefixed(req, "/login");
  url.searchParams.set(
    "callbackUrl",
    req.nextUrl.pathname + req.nextUrl.search,
  );
  return NextResponse.redirect(url);
}

function respondForbidden(req: NextRequest, path: string): NextResponse {
  if (isApi(path)) {
    return NextResponse.json({ error: "Access denied" }, { status: 403 });
  }
  const url = req.nextUrl.clone();
  url.pathname = localePrefixed(req, "/");
  return NextResponse.redirect(url);
}

function handleApi(
  req: NextRequest,
  path: string,
  user: MyJWT | null,
): NextResponse {
  const group = apiGroup(path);

  switch (group) {
    case "auth":
    case "public":
      return NextResponse.next();

    case "user":
      if (!user) {
        if (req.method === "GET" && path === API_CART) {
          return NextResponse.next();
        }
        return respondUnauthorized(req, path);
      }
      return NextResponse.next();

    case "manager":
      if (!user) return respondUnauthorized(req, path);
      if (!hasRole(user, "manager")) {
        console.warn(`Manager API denied → ${user.email} → ${path}`);
        return respondForbidden(req, path);
      }
      return NextResponse.next();

    case "admin":
      if (!user) return respondUnauthorized(req, path);
      if (!hasRole(user, "admin")) {
        console.warn(`Admin API denied → ${user.email} → ${path}`);
        return respondForbidden(req, path);
      }
      return NextResponse.next();

    case "admin-super":
      if (!user) return respondUnauthorized(req, path);
      if (!hasRole(user, "super_admin")) {
        console.warn(`Super-admin API denied → ${user.email} → ${path}`);
        return respondForbidden(req, path);
      }
      return NextResponse.next();

    case "unknown":
    default:
      console.warn(`Unknown API route hit: ${path}`);
      return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
}

/**
 * Page guards. Returns the redirect to send when access is denied, or `null`
 * when the request may continue (the caller then runs locale routing).
 *
 * `path` must be the LOCALE-STRIPPED path — `/hi/cart` is checked as `/cart`.
 */
function pageGuard(
  req: NextRequest,
  path: string,
  user: MyJWT | null,
): NextResponse | null {
  if (matchesPrefix(path, PAGES_ADMIN_SUPER)) {
    if (!user) return respondUnauthorized(req, path);
    if (!hasRole(user, "super_admin")) {
      console.warn(`Super-admin page denied → ${user.email} → ${path}`);
      return respondForbidden(req, path);
    }
    return null;
  }

  if (matchesPrefix(path, [PAGES_ADMIN])) {
    if (!user) return respondUnauthorized(req, path);
    if (!hasRole(user, "manager")) {
      console.warn(`Admin page denied → ${user.email} → ${path}`);
      return respondForbidden(req, path);
    }
    return null;
  }

  if (matchesPrefix(path, [PAGES_DASHBOARD])) {
    if (!user) return respondUnauthorized(req, path);
    return null;
  }

  if (matchesPrefix(path, [PAGES_CART])) {
    if (!user) return respondUnauthorized(req, path);
    return null;
  }

  if (matchesPrefix(path, [PAGES_MANAGER])) {
    if (!user) return respondUnauthorized(req, path);
    if (!hasRole(user, "manager")) {
      console.warn(`Manager page denied → ${user.email} → ${path}`);
      return respondForbidden(req, path);
    }
    return null;
  }

  return null;
}

/**
 * Every page lives under `[locale]` now, so next-intl's middleware owns all
 * of them. Home is included by being the empty prefix case.
 */
function isLocaleScopedPage(path: string): boolean {
  return matchesPrefix(path, LOCALE_SCOPED_PREFIXES);
}

function homePageFor(user: MyJWT): string {
  switch (user.role) {
    case "super_admin":
    case "admin":
    case "manager":
      return "/admin";
    default:
      return "/dashboard";
  }
}

export async function proxy(req: NextRequest): Promise<NextResponse> {
  const path = req.nextUrl.pathname.replace(/\/+$/, "") || "/";

  if (shouldRateLimit(path)) {
    const rl = await rateLimitMiddleware(req, rateLimitOverrideFor(path));
    if (rl) {
      return new NextResponse(rl.body, {
        status: rl.status,
        headers: rl.headers,
      });
    }
  }

  const token = await getToken({
    req,
    secret: process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET,
  });
  const rawUser = (token as MyJWT) ?? null;
  const user = rawUser && rawUser.status === "active" ? rawUser : null;

  if (isApi(path)) {
    return handleApi(req, path, user);
  }

  /* Auth guards see the locale-stripped path, so `/hi/cart` is protected
     exactly like `/cart`, and the login round-trip keeps the original
     (locale-prefixed) URL as its callback. */
  const pagePath = stripLocalePath(path);

  /* `/login` is checked on the stripped path too, so `/hi/login` behaves
     exactly like `/login`: a signed-in visitor is bounced away from the login
     page, everyone else gets the locale-aware login page. */
  if (pagePath === "/login") {
    if (!user) return handleI18nRouting(req);

    /* Coming back from sign-in with a `callbackUrl`, the visitor returns to
       the page they were reading (`/collection/…?variant=…`); otherwise staff
       get their panel and customers their dashboard. */
    const callback = req.nextUrl.searchParams.get("callbackUrl");
    const url = req.nextUrl.clone();
    url.search = "";
    url.pathname = homePageFor(user);

    if (callback) {
      try {
        const target = new URL(callback, req.nextUrl.origin);
        const targetPath = stripLocalePath(
          target.pathname.replace(/\/+$/, "") || "/",
        );
        if (
          target.origin === req.nextUrl.origin &&
          targetPath !== "/" &&
          targetPath !== "/login"
        ) {
          url.pathname = target.pathname;
          url.search = target.search;
        }
      } catch {
        /* A malformed callback falls back to the visiting role's home. */
      }
    }

    return NextResponse.redirect(url);
  }
  const denied = pageGuard(req, pagePath, user);
  if (denied) return denied;

  if (pagePath === "/") return handleI18nRouting(req);
  if (isLocaleScopedPage(pagePath)) return handleI18nRouting(req);

  /* APIs never reach here; unknown paths are left untouched. */
  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|map|woff|woff2|ttf|eot|txt|xml)$).*)",
  ],
};
