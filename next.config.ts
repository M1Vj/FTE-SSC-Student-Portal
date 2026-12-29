import type { NextConfig } from "next";

const scriptSources =
  process.env.NODE_ENV === "development"
    ? "'self' 'unsafe-inline' 'unsafe-eval'"
    : "'self' 'unsafe-inline'";

const supabaseUrl =
  process.env.SUPABASE_URL?.trim() || process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
let supabaseConnect = "";
let supabaseParsedUrl: URL | null = null;
try {
  if (supabaseUrl) {
    supabaseParsedUrl = new URL(supabaseUrl);
    supabaseConnect = ` ${supabaseParsedUrl.origin}`;
  }
} catch {
  supabaseConnect = "";
  supabaseParsedUrl = null;
}

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  {
    key: "Content-Security-Policy",
    value: `default-src 'self'; img-src 'self' https: data:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src ${scriptSources}; connect-src 'self'${supabaseConnect}; frame-ancestors 'self'; base-uri 'self'; form-action 'self'; object-src 'self'`,
  },
];

const nextConfig: NextConfig = {
  experimental: {
    serverActions: { bodySizeLimit: "4mb" },
    // The sandbox's persisted Turbopack cache can trigger an HMR reload loop.
    ...(process.env.NODE_ENV === "development" &&
      process.env.FTE_DATA_MODE === "sandbox" && { turbopackFileSystemCacheForDev: false }),
  },
  reactStrictMode: true,
  poweredByHeader: false,
  expireTime: 3600,
  env: {
    ...(supabaseConnect ? { NEXT_PUBLIC_SUPABASE_ORIGIN: supabaseConnect.trim() } : {}),
  },
  typescript: { tsconfigPath: process.env.NEXT_TSCONFIG_PATH?.trim() || "tsconfig.json" },
  // Lets a second local dev server (for example a Supabase-free admin
  // sandbox) run beside the main one without sharing the build lock.
  distDir: process.env.NEXT_DIST_DIR?.trim() || ".next",
  // Keep Next.js DevTools floating pill from covering bottom-left mobile links
  // during Playwright E2E runs (zero effect on production or normal dev).
  ...(process.env.NEXT_DIST_DIR === ".next/e2e" ? { devIndicators: false as const } : {}),
  // Dev-only safeguard: Next blocks cross-origin dev-resource requests and
  // 127.0.0.1 is not in the default allowlist, so headless probes served
  // from 127.0.0.1 get 403 chunks. No production effect.
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns: [
      { protocol: "https", hostname: "www.vsu.edu.ph" },
      ...(supabaseParsedUrl
        ? [
            {
              protocol: supabaseParsedUrl.protocol.slice(0, -1) as "https" | "http",
              hostname: supabaseParsedUrl.hostname,
              port: supabaseParsedUrl.port,
              pathname: "/storage/v1/object/public/officer-portraits/**",
              search: "",
            },
            {
              protocol: supabaseParsedUrl.protocol.slice(0, -1) as "https" | "http",
              hostname: supabaseParsedUrl.hostname,
              port: supabaseParsedUrl.port,
              pathname: "/storage/v1/object/public/admin-public-media/**",
              search: "",
            },
          ]
        : []),
    ],
  },
  redirects() {
    return [
      { source: "/funds", destination: "/#funds", permanent: false },
      { source: "/records", destination: "/#records", permanent: false },
      { source: "/reports", destination: "/#reports", permanent: false },
      { source: "/board-team", destination: "/#officers", permanent: false },
    ];
  },
  async headers() {
    return [
      { source: "/((?!admin/event-attendance/[^/]+/scan$).*)", headers: securityHeaders },
      {
        source: "/admin/event-attendance/:code/scan",
        headers: securityHeaders.map((header) =>
          header.key === "Permissions-Policy"
            ? { ...header, value: "camera=(self), microphone=(), geolocation=()" }
            : header.key === "Content-Security-Policy"
              ? { ...header, value: `${header.value}; worker-src 'self' blob:` }
              : header,
        ),
      },
      {
        source: "/admin/payments/:path*",
        // Private proof previews use local blob URLs. Keep this allowance out
        // of public pages and other admin sections.
        headers: securityHeaders
          .filter((header) => header.key === "Content-Security-Policy")
          .map((header) => ({
            ...header,
            value: header.value.replace("img-src 'self'", "img-src 'self' blob:"),
          })),
      },
      {
        source: "/admin/:path*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          { key: "Cache-Control", value: "private, no-store" },
        ],
      },
      {
        source: "/access/:path*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          { key: "Cache-Control", value: "private, no-store" },
        ],
      },
      { source: "/api/:path*", headers: [{ key: "Cache-Control", value: "private, no-store" }] },
      {
        source: "/admin/clearance/:path*",
        headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
      },
      {
        source: "/api/admin/clearance/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
      {
        source: "/fonts/:file*.woff2",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
    ];
  },
};

export default nextConfig;
