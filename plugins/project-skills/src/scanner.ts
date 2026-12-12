import fs from "node:fs/promises";
import path from "node:path";
import { checkSkillFolder } from "./skill-folder-check.ts";
import { resolveLocationPath } from "./locations.ts";

export interface DiscoveredSkill {
  name: string;
  /** Absolute path of the skill folder (the one holding SKILL.md). */
  folderPath: string;
  /** The configured location this skill came from, as the user wrote it. */
  location: string;
}

export interface RejectedSkill {
  folderPath: string;
  location: string;
  reason: string;
}

export type LocationState = "ok" | "missing" | "not-a-directory";

export interface LocationScan {
  location: string;
  absolutePath: string;
  state: LocationState;
  skills: DiscoveredSkill[];
  rejected: RejectedSkill[];
}

export interface ScanOptions {
  homeDir: string;
  /** Also look one level down, in category folders such as `skills/research/*`. */
  autoDiscover: boolean;
}

/**
 * Scans one location for skill folders: each child folder holding a SKILL.md
 * is a skill. With `autoDiscover`, a child folder without SKILL.md is treated
 * as a category and its own children are checked the same way.
 */
export async function scanLocation(
  location: string,
  options: ScanOptions,
): Promise<LocationScan> {
  const absolutePath = resolveLocationPath(location, options.homeDir);
  const scan: LocationScan = {
    location,
    absolutePath,
    state: "ok",
    skills: [],
    rejected: [],
  };

  const stat = await fs.stat(absolutePath).catch(() => null);
  if (stat === null) return { ...scan, state: "missing" };
  if (!stat.isDirectory()) return { ...scan, state: "not-a-directory" };

  for (const childPath of await listChildFolders(absolutePath)) {
    if (await hasSkillFile(childPath)) {
      await addCandidate(scan, childPath);
      continue;
    }
    if (!options.autoDiscover) continue;
    for (const grandchildPath of await listChildFolders(childPath)) {
      if (await hasSkillFile(grandchildPath)) {
        await addCandidate(scan, grandchildPath);
      }
    }
  }
  return scan;
}

export async function scanLocations(
  locations: readonly string[],
  options: ScanOptions,
): Promise<LocationScan[]> {
  return Promise.all(locations.map((location) => scanLocation(location, options)));
}

async function addCandidate(scan: LocationScan, folderPath: string): Promise<void> {
  const check = await checkSkillFolder(folderPath);
  if (check.ok) {
    scan.skills.push({
      name: path.basename(folderPath),
      folderPath,
      location: scan.location,
    });
  } else {
    scan.rejected.push({
      folderPath,
      location: scan.location,
      reason: check.reason,
    });
  }
}

async function listChildFolders(directory: string): Promise<string[]> {
  const entries = await fs
    .readdir(directory, { withFileTypes: true })
    .catch(() => []);
  const folders: string[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const entryPath = path.join(directory, entry.name);
    // Follow symlinked folders: many skill collections link skills in.
    const stat = entry.isSymbolicLink()
      ? await fs.stat(entryPath).catch(() => null)
      : entry;
    if (stat?.isDirectory()) folders.push(entryPath);
  }
  return folders.sort();
}

async function hasSkillFile(folderPath: string): Promise<boolean> {
  const stat = await fs.stat(path.join(folderPath, "SKILL.md")).catch(() => null);
  return stat?.isFile() ?? false;
}
