import type { NextConfig } from "next";

const isProduction = process.env.NODE_ENV === "production";

/**
 * Production CSP. Inline scripts stay allowed because Next injects its bootstrap and streaming
 * payload as inline scripts, and nonces need per-request rendering, which Cache Components
 * rules out. Nothing else is open: no remote script, style, image, font or frame source, no
 * plugin content, no framing, and requests may only go to this origin. The app renders no
 * user-supplied HTML, so the inline allowance has no injection path.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "media-src 'none'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  // Every source above is this origin, so this only matters on a host that is always HTTPS. The
  // container image may sit behind a plain HTTP load balancer, where it would block every asset.
  ...(process.env.CLAIMSCOPE_STANDALONE === "1" ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const SECURITY_HEADERS = [
  ...(isProduction ? [{ key: "Content-Security-Policy", value: CSP }] : []),
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  },
];

const nextConfig: NextConfig = {
  // The Docker image ships the traced server only; Vercel builds without this.
  ...(process.env.CLAIMSCOPE_STANDALONE === "1" ? { output: "standalone" as const } : {}),
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  reactStrictMode: true,
  // The loaders in lib/data, lib/aml and lib/law read join(process.cwd(), "data", file) at run time.
  // That path is dynamic, so file tracing cannot see it and would leave the artifacts out of the
  // deployed functions. Listing the folder ships every JSON artifact with every route.
  outputFileTracingIncludes: { "/*": ["./data/**/*"] },
  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns: [],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
};

export default nextConfig;
