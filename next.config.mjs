// Security headers. The CSP lets the page load only its own scripts, styles and fonts,
// talk only to its own server, and never be framed. So even if something slipped into
// the page, it couldn't send a key anywhere else.
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

/** @type {import('next').NextConfig} */
export default {
  // Don't write AGENTS.md files into the repo during dev/build.
  agentRules: false,
  experimental: { agentUpgrade: false },
  poweredByHeader: false,
  async headers() {
    const prod = process.env.NODE_ENV === 'production';
    return [
      {
        source: '/(.*)',
        headers: [
          ...(prod ? [{ key: 'Content-Security-Policy', value: csp }] : []),
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
      { source: '/api/(.*)', headers: [{ key: 'Cache-Control', value: 'no-store' }] },
    ];
  },
};
