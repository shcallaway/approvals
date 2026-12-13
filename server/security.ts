/** Response headers every approvals response carries (Vercel route headers and the Railway server). */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  // Radix (dialogs) injects small <style> tags; scripts stay same-origin only.
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

export const securityHeaders: Record<string, string> = {
  "content-security-policy": CSP,
  "x-frame-options": "DENY",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "strict-transport-security": "max-age=63072000; includeSubDomains",
  "permissions-policy":
    "publickey-credentials-get=(self), publickey-credentials-create=(self), camera=(), microphone=(), geolocation=()",
  "cross-origin-opener-policy": "same-origin",
};

/**
 * Per-file headers for the PWA files (Vercel route headers and the Railway
 * server). The service worker must never be cached by the browser or a CDN
 * (an update is a new sw.js), and it is served same-origin at the root so its
 * scope is the whole app.
 */
export const staticFileHeaders: Record<string, Record<string, string>> = {
  "/sw.js": {
    "content-type": "text/javascript; charset=utf-8",
    "cache-control": "no-cache, no-store, must-revalidate",
    "service-worker-allowed": "/",
  },
  "/manifest.webmanifest": {
    "content-type": "application/manifest+json; charset=utf-8",
    "cache-control": "no-cache",
  },
};
