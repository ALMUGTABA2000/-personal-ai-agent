export function normalizeFilePath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const path = value.trim().replace(/^\\/+/, "");
  if (!path || path.length > 240 || path.includes("\\\\") || path.includes("\\0")) return null;
  const segments = path.split("/");
  if (segments.some((segment) => !segment || segment === "." || segment === "..")) return null;
  if (/(^|\\/)(\\.env(?:\\.|$)|\\.npmrc|\\.pypirc|id_rsa|id_ed25519)(\\/|$)/i.test(path)) return null;
  if (/(secret|credential|private[-_]?key|access[-_]?token|\\.pem$|\\.p12$)/i.test(path)) return null;
  return path;
}
