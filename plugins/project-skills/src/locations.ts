import path from "node:path";

/**
 * Splits text with one location per line (commas also separate) into
 * entries. Blank lines and lines starting with `#` are ignored.
 */
export function parseLocationList(rawInput: string): string[] {
  const entries: string[] = [];
  for (const piece of rawInput.split(/[\r\n,]+/u)) {
    const trimmed = piece.trim();
    if (trimmed.length === 0 || trimmed.startsWith("#")) continue;
    entries.push(trimmed);
  }
  return entries;
}

/**
 * Turns a location into an absolute path on the bb server machine. `~` and
 * `~/x` expand to the home folder; other relative paths are relative to it.
 */
export function resolveLocationPath(location: string, homeDir: string): string {
  const trimmed = location.trim();
  if (trimmed === "~") return path.resolve(homeDir);
  if (trimmed.startsWith("~/")) return path.resolve(homeDir, trimmed.slice(2));
  return path.isAbsolute(trimmed)
    ? path.resolve(trimmed)
    : path.resolve(homeDir, trimmed);
}

/**
 * The stored form of a location: `~/…` inside the home folder, an absolute
 * path elsewhere, with `.`/`..` resolved and no trailing slash. Two spellings
 * of one folder normalize to the same string. Returns null for empty input.
 */
export function normalizeLocation(location: string, homeDir: string): string | null {
  if (location.trim().length === 0) return null;
  const absolutePath = resolveLocationPath(location, homeDir);
  const home = path.resolve(homeDir);
  if (absolutePath === home) return "~";
  const relative = path.relative(home, absolutePath);
  if (relative.length > 0 && !relative.startsWith("..") && !path.isAbsolute(relative)) {
    return `~/${relative.split(path.sep).join("/")}`;
  }
  return absolutePath;
}

/** Normalizes and dedupes locations, keeping the first position of each. */
export function normalizeLocations(locations: readonly string[], homeDir: string): string[] {
  const result: string[] = [];
  for (const location of locations) {
    const normalized = normalizeLocation(location, homeDir);
    if (normalized !== null && !result.includes(normalized)) result.push(normalized);
  }
  return result;
}
