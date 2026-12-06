import {safeReturn} from "@/lib/treasures/catalog";
import { assertRehearsalSupabase, isDeliveryRehearsal } from '@/lib/preview-isolation';
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

// Routes that require authentication
const protectedRoutes = [
  "/perfil",
  "/mis-tesoros",
  "/mis-pedidos",
  "/mis-puntos",
  "/mi-membresia",
  "/mis-favoritos",
  "/checkout",
];

// Routes that require admin role
const adminRoutes = ["/admin"];

// Routes that are only for unauthenticated users (login, register, etc).
// NOTE: /reset-password is intentionally excluded — the password recovery
// flow leaves the user with a valid session (created by verifyOtp in the
// /auth/callback route), and the page needs that session active to call
// supabase.auth.updateUser({ password }).
const authRoutes = ["/login", "/register"];

export async function middleware(request: NextRequest) {
  try { assertRehearsalSupabase(); } catch {
    return NextResponse.json({ error: 'Invalid isolated environment' }, { status: 503 });
  }
  if (isDeliveryRehearsal() && (
    request.nextUrl.pathname.startsWith('/api/cron/') ||
    request.nextUrl.pathname.startsWith('/api/webhooks/') ||
    request.nextUrl.pathname === '/api/revalidate'
  )) {
    return NextResponse.json({ error: 'Disabled in isolated rehearsal' }, { status: 503 });
  }
  const { pathname } = request.nextUrl;

  // Check if this is a protected route
  const isProtectedRoute = pathname.startsWith("/tesoro-") || protectedRoutes.some((route) =>
    pathname.startsWith(route),
  );
  const isAdminRoute = adminRoutes.some((route) => pathname.startsWith(route));
  const isAuthRoute = authRoutes.some((route) => pathname.startsWith(route));

  // Create Supabase client to verify session
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    console.error("Missing Supabase environment variables");
    return NextResponse.redirect(new URL("/login", request.url));
  }

  // Create a response to modify
  let response = NextResponse.next();

  // Create Supabase server client with cookie handling
  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) => {
          request.cookies.set(name, value);
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  // Get session - this will also refresh the token if needed
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  const isAuthenticated = !!user && !error;

  // Debug log in development
  if (process.env.NODE_ENV === "development") {
    console.log(
      `[Auth Middleware] Path: ${pathname}, Auth: ${isAuthenticated}, Error: ${error?.message}`,
    );
  }

  // Redirect authenticated users away from auth routes
  if (isAuthRoute && isAuthenticated) {
    return NextResponse.redirect(new URL(safeReturn(request.nextUrl.searchParams.get("redirect")), request.url));
  }

  // Redirect unauthenticated users to login for protected routes
  if (isProtectedRoute && !isAuthenticated) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("redirect", safeReturn(pathname + request.nextUrl.search));
    return NextResponse.redirect(loginUrl);
  }

  // Admin routes require special handling
  if (isAdminRoute && !isAuthenticated) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("redirect", pathname);
    return NextResponse.redirect(loginUrl);
  }

  const privatePage = isProtectedRoute || isAdminRoute || pathname === "/carrito" || pathname.startsWith("/api/");
  response.headers.set("Cache-Control", privatePage ? "private, no-store" : "public, max-age=0, must-revalidate");
  if(privatePage) response.headers.set("X-Robots-Tag", "noindex, nofollow");
  // Add security headers to all responses
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set("X-XSS-Protection", "1; mode=block");

  // HSTS header only in production
  if (process.env.NODE_ENV === "production") {
    response.headers.set(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains; preload",
    );
  }

  return response;
}

// Configure which paths the middleware runs on
export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static, _next/image (Next internals)
     * - favicon.ico, robots.txt, sitemap.xml (root metadata files)
     * - fonts, images, svg (top-level public/ folders served from root)
     * - any file with a static asset extension (defensive)
     * - api routes (except protected ones)
     * - marketing pages (public)
     * - blog content (public)
     */
    "/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|fonts/|images/|svg/|.*\\.(?:ttf|otf|woff|woff2|eot|png|jpg|jpeg|gif|webp|svg|ico|mp4|webm|avif)$|api/(?!admin|checkout)|blog|servicios|alkimya|membresia).*)",
  ],
};
