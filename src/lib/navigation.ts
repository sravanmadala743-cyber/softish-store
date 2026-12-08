function containsControlCharacters(value: string) {
  return Array.from(value).some((character) => {
    const code = character.codePointAt(0) ?? 0;
    return code <= 0x1f || (code >= 0x7f && code <= 0x9f);
  });
}

export function safeInAppReturnTo(value: string | null | undefined) {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\") || containsControlCharacters(value)) return "/";
  try {
    const destination = new URL(value, window.location.origin);
    if (destination.origin !== window.location.origin) return "/";
    const base = import.meta.env.BASE_URL;
    const pathname = base !== "/" && destination.pathname.startsWith(base)
      ? `/${destination.pathname.slice(base.length)}`
      : destination.pathname;
    return `${pathname}${destination.search}${destination.hash}`;
  } catch {
    return "/";
  }
}
