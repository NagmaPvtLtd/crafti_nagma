import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

import { ONE_DAY } from "./src/utils/TTL.util";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

/**
 * Security headers for every response the server sends: pages, API routes and
 * static assets — guarding against MIME sniffing, clickjacking, referrer
 * leakage and script injection.
 *
 * The CSP keeps `'unsafe-inline'` because Next streams the RSC bootstrap and the
 * pages carry inline JSON-LD, and it names each cross-origin asset service
 * explicitly. `next dev` additionally needs the eval devtool and the HMR socket,
 * which are dropped from a production build. HSTS is only added where the host
 * does not already send it: a duplicate makes browsers discard both (RFC 6797
 * §8.1).
 */
const isDev = process.env.NODE_ENV === "development";

const platformSendsHsts = Boolean(process.env.VERCEL);

const scriptSrc = isDev
  ? "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://va.vercel-scripts.com https://checkout.razorpay.com https://accounts.google.com/gsi/client"
  : "script-src 'self' 'unsafe-inline' https://va.vercel-scripts.com https://checkout.razorpay.com https://accounts.google.com/gsi/client";

const connectSrc = isDev
  ? "connect-src 'self' ws: http://localhost:* https://va.vercel-scripts.com https://api.razorpay.com https://lumberjack.razorpay.com https://accounts.google.com/gsi/"
  : "connect-src 'self' https://va.vercel-scripts.com https://api.razorpay.com https://lumberjack.razorpay.com https://accounts.google.com/gsi/";

const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "frame-src 'self' https://api.razorpay.com https://checkout.razorpay.com https://accounts.google.com/gsi/",
  "form-action 'self'",
  "manifest-src 'self'",
  "worker-src 'self' blob:",
  scriptSrc,
  "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
  "img-src 'self' data: blob: https://ik.imagekit.io https://lh3.googleusercontent.com https://cdn.razorpay.com",
  "font-src 'self' data:",
  connectSrc,
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  ...(platformSendsHsts
    ? []
    : [
        {
          key: "Strict-Transport-Security",
          value: "max-age=63072000; includeSubDomains",
        },
      ]),
];

const nextConfig: NextConfig = {
  devIndicators: false,
  trailingSlash: false,

  async headers() {
    return [
      {
        /* Dynamic route, so cache the XML at the edge for a day. */
        source: "/sitemap.xml",
        headers: [
          {
            key: "Cache-Control",
            value:
              `public, max-age=0, s-maxage=${ONE_DAY}, stale-while-revalidate=${ONE_DAY}`,
          },
        ],
      },
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "lh3.googleusercontent.com",
        pathname: "/**",
      },

      {
        protocol: "https",
        hostname: "ik.imagekit.io",
        pathname: "/nagmapvtltd/**",
      },
    ],
  },
};

export default withNextIntl(nextConfig);
