/** Accept only a canonical HTTPS Gumroad product page; never arbitrary redirects. */
export function normalizeGumroadProductUrl(value: string): string | null {
  const input = value.trim();
  if (!input) return null;
  try {
    const url = new URL(input);
    const allowedHost = url.hostname === "gumroad.com" || /^[a-z0-9-]+\.gumroad\.com$/i.test(url.hostname);
    if (url.protocol !== "https:" || !allowedHost || url.username || url.password || url.port || url.search || url.hash) return null;
    if (!/^\/l\/[a-z0-9_-]+\/?$/i.test(url.pathname)) return null;
    return url.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}
