export function isOriginAllowed(
  origin: string | undefined,
  host: string | undefined,
  allowedOrigins: string[] | "*",
): boolean {
  if (!origin) return true;
  if (allowedOrigins === "*") return true;

  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;

  if (allowedOrigins.length > 0) {
    return allowedOrigins.includes(parsed.origin);
  }

  if (!host) return false;
  return parsed.host.toLowerCase() === host.toLowerCase();
}
