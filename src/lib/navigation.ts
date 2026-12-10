function containsControlCharacters(value: string) {
  return Array.from(value).some((character) => {
    const code = character.codePointAt(0) ?? 0;
    return code <= 0x1f || (code >= 0x7f && code <= 0x9f);
  });
}

const LEGACY_PAGES_HOST = "sravanmadala743-cyber.github.io";
const LEGACY_PAGES_PREFIX = "/softish-store";

export function getAppBasename() {
  const { hostname, pathname } = window.location;
  if (hostname.toLowerCase() === LEGACY_PAGES_HOST
      && (pathname === LEGACY_PAGES_PREFIX || pathname.startsWith(`${LEGACY_PAGES_PREFIX}/`))) {
    return LEGACY_PAGES_PREFIX;
  }
  return "/";
}

export function getAppPath(path: string) {
  const base = getAppBasename();
  return `${base === "/" ? "" : base}/${path.replace(/^\/+/, "")}`;
}

export function safeInAppReturnTo(value: string | null | undefined) {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\") || containsControlCharacters(value)) return "/";
  try {
    const destination = new URL(value, window.location.origin);
    if (destination.origin !== window.location.origin) return "/";
    const base = getAppBasename();
    const pathname = base !== "/"
      && (destination.pathname === base || destination.pathname.startsWith(`${base}/`))
      ? destination.pathname.slice(base.length) || "/"
      : destination.pathname;
    return `${pathname}${destination.search}${destination.hash}`;
  } catch {
    return "/";
  }
}
