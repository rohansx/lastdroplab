/** Resolve it the way the browser would, then keep it only if it stays on this origin ("/\\evil.com" does not). */
export function safePath(wanted: string | null): string {
  if (!wanted) return "/";
  try {
    const url = new URL(wanted, window.location.origin);
    return url.origin === window.location.origin ? url.pathname + url.search + url.hash : "/";
  } catch {
    return "/";
  }
}
