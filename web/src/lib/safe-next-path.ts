/** Where to send a visitor after signing in: a page on this site, or the dashboard. */
export function safeNextPath(next: string | null, base: URL): string {
  if (!next || !next.startsWith("/")) return "/";
  const target = new URL(next, base);
  return target.origin === base.origin ? `${target.pathname}${target.search}` : "/";
}
