/** @type {import('next').NextConfig} */
// Security headers on every page: no framing (clickjacking), no MIME sniffing, a strict referrer,
// only the browser features the site uses (the mic for collab voice; the camera and the screen for
// live streams), HTTPS pinned in production.
const securityHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(self), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), microphone=(self), display-capture=(self)' },
  // (allow-popups: the Google sign-in window must be able to report back)
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
  // Scripts only from the site and the services it really uses (Firebase / Google sign-in, Pyodide):
  // an injected <script src="https://evil…"> or an inline onerror="…" handler is refused by the browser.
  // ('unsafe-inline': Next.js's own inline boot scripts; 'unsafe-eval': the Pine engine compiles
  // expressions to functions; 'wasm-unsafe-eval' + blob:: Pyodide and the chart workers)
  { key: 'Content-Security-Policy', value: [
    "frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'self'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob: https://apis.google.com https://www.gstatic.com https://*.firebaseapp.com https://cdn.jsdelivr.net",
    "script-src-attr 'none'",
  ].join('; ') },
  ...(process.env.NODE_ENV === 'production' ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }] : []),
];

const nextConfig = {
  // The site doesn't use next/image: the image optimizer (and its attack surface) stays off
  images: {
    unoptimized: true,
  },
  poweredByHeader: false,
  // The live site's browser console stays empty: every console.* call in the site's own code is
  // left out of the production build (the libraries' are silenced in layout.tsx); `next dev` keeps them
  compiler: {
    removeConsole: process.env.NODE_ENV === 'production',
  },
  // The phone apps (mobile/) against the dev server: the Android emulator (10.0.2.2) and phones on
  // this PC's Wi-Fi (private addresses). Development only; production has no such check
  allowedDevOrigins: ["10.0.2.2", "192.168.*.*", "10.*.*.*", "172.*.*.*"],
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
  // Development only (TP_DEV_PROXY=https://…): the backend reached through this server, so a local
  // page can use a deployed backend (its CORS doesn't allow localhost)
  ...(process.env.NODE_ENV !== 'production' && process.env.TP_DEV_PROXY ? {
    // (URLs passed on exactly as sent: Django's need their trailing slash, POSTs too)
    skipTrailingSlashRedirect: true,
    async rewrites() { return [
      { source: '/tp-backend/:path(.*)', destination: `${process.env.TP_DEV_PROXY}/:path` },
      { source: '/api/users/:path(.*)', destination: `${process.env.TP_DEV_PROXY}/api/users/:path` },
    ]; },
  } : {}),
  webpack: (config) => {
    // Ignore node-specific modules when bundling for the browser
    config.resolve.alias = {
      ...config.resolve.alias,
      canvas: false,
    };
    return config;
  },
  turbopack: {},
  typescript: {
    // !! WARN !!
    // Dangerously allow production builds to successfully complete even if
    // your project has type errors.
    // !! WARN !!
    ignoreBuildErrors: true,
  },
}

module.exports = nextConfig
