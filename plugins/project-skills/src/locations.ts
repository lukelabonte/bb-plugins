import path from "node:path";

/**
 * Splits the `locations` (or `defaultLocations`) setting into entries.
 * Entries are separated by newlines or commas; blank lines and lines starting
 * with `#` are ignored. Duplicates keep their first position.
 */
export function parseLocationList(rawInput: string): string[] {
  const entries: string[] = [];
  for (const piece of rawInput.split(/[\r\n,]+/u)) {
    const trimmed = piece.trim();
    if (trimmed.length === 0 || trimmed.startsWith("#")) continue;
    if (!entries.includes(trimmed)) entries.push(trimmed);
  }
  return entries;
}

export function formatLocationList(locations: readonly string[]): string {
  return locations.join("\n");
}

/**
 * Turns a location as the user wrote it into an absolute path on the bb
 * server machine. `~` and `~/x` expand to the home directory; other relative
 * paths are relative to the home directory too.
 */
export function resolveLocationPath(location: string, homeDir: string): string {
  if (location === "~") return path.resolve(homeDir);
  if (location.startsWith("~/")) {
    return path.resolve(homeDir, location.slice(2));
  }
  return path.isAbsolute(location)
    ? path.resolve(location)
    : path.resolve(homeDir, location);
}

/**
 * Finds the configured location a user means: the exact entry, an entry that
 * resolves to the same directory (`~/x` vs `/Users/me/x`), or its 1-based
 * number from `locations list`. Returns null when nothing matches.
 */
export function matchConfiguredLocation(
  query: string,
  configured: readonly string[],
  homeDir: string,
): string | null {
  const trimmed = query.trim();
  if (configured.includes(trimmed)) return trimmed;
  if (/^\d+$/u.test(trimmed)) {
    return configured[Number(trimmed) - 1] ?? null;
  }
  const target = resolveLocationPath(trimmed, homeDir);
  return (
    configured.find(
      (location) => resolveLocationPath(location, homeDir) === target,
    ) ?? null
  );
}
