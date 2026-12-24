// Cloudflare Pages Function: forwards /api/* to the FastAPI backend.
// The browser only ever talks to the Pages domain, so the session cookie is first-party and no CORS preflight is needed.
// Set BACKEND_URL in the Pages project, e.g. https://your-service.onrender.com (no /api/v1, no trailing path).
const fail = (status, code, message) => Response.json({ error: { code, message } }, { status });

export async function onRequest({ request, env }) {
  if (!env.BACKEND_URL) return fail(500, "proxy_not_configured", "BACKEND_URL is not set in Cloudflare Pages.");
  const { pathname, search } = new URL(request.url);
  try {
    const target = new URL(pathname + search, env.BACKEND_URL);
    return await fetch(new Request(target, request), { redirect: "manual" });
  } catch {
    return fail(502, "backend_unreachable", "Cannot reach the server. Please try again shortly.");
  }
}
