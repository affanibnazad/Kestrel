import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";

// Security headers on every page and route. The browser only talks to this site and to Supabase (sign-in, data);
// everything else (the payment checkouts except /pay below, Google sign-in, AI companies, Hunter) is reached by the server or by a full
// page change, never loaded inside our pages. 'unsafe-inline' scripts are needed by Next.js's own inline page data
// (no per-request nonce with cached pages); the other rules still stop frames, plugins, foreign scripts and form hijacks.
const supabase = (() => { try { return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || "").origin; } catch { return ""; } })();
const sentry = (() => { try { return new URL(process.env.NEXT_PUBLIC_SENTRY_DSN || "").origin; } catch { return ""; } })();
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'" + (process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""),
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src 'self'${supabase ? ` ${supabase} ${supabase.replace(/^https/, "wss")}` : ""}${sentry ? ` ${sentry}` : ""}`,
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "upgrade-insecure-requests",
].join("; ");
// /pay only: Paddle's checkout (database 20261207b). Paddle.js comes from Paddle's CDN and shows the card form in a frame
// from Paddle's own site, so this one page allows those two, and nothing else changes.
const PADDLE = "https://cdn.paddle.com https://buy.paddle.com https://sandbox-buy.paddle.com https://checkout-service.paddle.com https://sandbox-checkout-service.paddle.com";
const PAY_CSP = CSP
  .replace("script-src 'self'", "script-src 'self' https://cdn.paddle.com")
  // In test mode Paddle.js loads its overlay stylesheet from sandbox-cdn (seen in the 7 Dec 2026 sandbox payment).
  .replace("style-src 'self'", "style-src 'self' https://cdn.paddle.com https://sandbox-cdn.paddle.com")
  .replace(/connect-src 'self'/, `connect-src 'self' ${PADDLE}`)
  .replace("frame-src 'none'", "frame-src https://buy.paddle.com https://sandbox-buy.paddle.com");
const SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: CSP },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // microphone=(self): Kestrel AI's mic button (Phase 3D) may ask for the microphone on Kestrel's own pages; nothing else can.
  { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=(), payment=(), usb=(), interest-cohort=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
];

const nextConfig: NextConfig = {
  async headers() {
    return [
      { source: "/:path*", headers: SECURITY_HEADERS },
      // Later entries win for the same header name.
      { source: "/pay", headers: [{ key: "Content-Security-Policy", value: PAY_CSP },
        { key: "Permissions-Policy", value: 'camera=(), microphone=(), geolocation=(), payment=(self "https://buy.paddle.com" "https://sandbox-buy.paddle.com"), usb=(), interest-cohort=()' }] },
    ];
  },
  // A separate build folder for local checks (KESTREL_DIST=.next-local), so two servers never share files.
  distDir: process.env.KESTREL_DIST || ".next",
  // The private downloads (extension and Claude Code kit) ship with the download route only.
  outputFileTracingIncludes: { "/app/download/[file]": ["./downloads-private/**"], "/connect/update": ["./downloads-private/kestrel-mcp.*"] },
  /* config options here */
  devIndicators: false,
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
        condition: { not: { path: /\.module\.css$/ } },
      },
    },
  },
};

export default process.env.NEXT_PUBLIC_SENTRY_DSN
  ? withSentryConfig(nextConfig, {
      org: process.env.SENTRY_ORG,
      project: process.env.SENTRY_PROJECT,
      authToken: process.env.SENTRY_AUTH_TOKEN,
      sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN },
      silent: !process.env.CI,
      telemetry: false,
    })
  : nextConfig;
