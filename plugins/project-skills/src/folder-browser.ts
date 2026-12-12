import fs from "node:fs/promises";
import path from "node:path";
import { normalizeLocation, resolveLocationPath } from "./locations.ts";

const MAX_ENTRIES = 500;

export interface FolderEntry {
  name: string;
  /** Normalized location form (`~/…` or absolute). */
  location: string;
  hidden: boolean;
  /** The folder is itself a skill (holds SKILL.md). */
  isSkill: boolean;
  /** Skill folders directly inside, or inside its category folders. */
  skillCount: number;
}

export interface FolderListing {
  location: string;
  absolutePath: string;
  /** Null at the filesystem root. */
  parent: string | null;
  breadcrumbs: Array<{ name: string; location: string }>;
  entries: FolderEntry[];
  truncated: boolean;
}

/**
 * Lists the subfolders of a folder on the bb server machine, with how many
 * skills each would give as a location. Starts at the home folder.
 */
export async function listFolder(
  location: string | null,
  options: { homeDir: string; showHidden: boolean },
): Promise<FolderListing> {
  const absolutePath = resolveLocationPath(location ?? "~", options.homeDir);
  const stat = await fs.stat(absolutePath).catch(() => null);
  if (stat === null) throw new Error(`${location} does not exist`);
  if (!stat.isDirectory()) throw new Error(`${location} is not a folder`);

  const dirents = await fs.readdir(absolutePath, { withFileTypes: true });
  const folders: string[] = [];
  for (const dirent of dirents) {
    if (!options.showHidden && dirent.name.startsWith(".")) continue;
    const childPath = path.join(absolutePath, dirent.name);
    const isFolder = dirent.isDirectory() ||
      (dirent.isSymbolicLink() && (await fs.stat(childPath).catch(() => null))?.isDirectory() === true);
    if (isFolder) folders.push(dirent.name);
  }
  folders.sort((a, b) => a.localeCompare(b));
  const shown = folders.slice(0, MAX_ENTRIES);

  const entries = await Promise.all(
    shown.map(async (name): Promise<FolderEntry> => {
      const childPath = path.join(absolutePath, name);
      return {
        name,
        location: normalizeLocation(childPath, options.homeDir) ?? childPath,
        hidden: name.startsWith("."),
        isSkill: await hasSkillFile(childPath),
        skillCount: await countSkills(childPath),
      };
    }),
  );

  const parentPath = path.dirname(absolutePath);
  return {
    location: normalizeLocation(absolutePath, options.homeDir) ?? absolutePath,
    absolutePath,
    parent: parentPath === absolutePath ? null : normalizeLocation(parentPath, options.homeDir),
    breadcrumbs: breadcrumbs(absolutePath, options.homeDir),
    entries,
    truncated: folders.length > shown.length,
  };
}

/**
 * Skill folders inside `folder`, counting one level of category folders.
 * Looks into at most `maxCategories` category folders, so a huge folder
 * such as ~/Library doesn't stall the listing.
 */
export async function countSkills(folder: string, maxCategories = 50): Promise<number> {
  let count = 0;
  let categoriesLeft = maxCategories;
  for (const child of await childFolders(folder)) {
    if (await hasSkillFile(child)) {
      count += 1;
      continue;
    }
    if (categoriesLeft === 0) continue;
    categoriesLeft -= 1;
    for (const grandchild of await childFolders(child)) {
      if (await hasSkillFile(grandchild)) count += 1;
    }
  }
  return count;
}

function breadcrumbs(absolutePath: string, homeDir: string): Array<{ name: string; location: string }> {
  const home = path.resolve(homeDir);
  const insideHome = absolutePath === home || absolutePath.startsWith(`${home}${path.sep}`);
  const start = insideHome ? home : path.parse(absolutePath).root;
  const crumbs = [{ name: insideHome ? "~" : start, location: insideHome ? "~" : start }];
  const relative = path.relative(start, absolutePath);
  let current = start;
  for (const part of relative.split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    crumbs.push({ name: part, location: normalizeLocation(current, homeDir) ?? current });
  }
  return crumbs;
}

async function childFolders(folder: string): Promise<string[]> {
  const dirents = await fs.readdir(folder, { withFileTypes: true }).catch(() => []);
  const result: string[] = [];
  for (const dirent of dirents) {
    if (dirent.name.startsWith(".") || dirent.name === "node_modules") continue;
    const childPath = path.join(folder, dirent.name);
    if (dirent.isDirectory()) {
      result.push(childPath);
    } else if (dirent.isSymbolicLink() && (await fs.stat(childPath).catch(() => null))?.isDirectory()) {
      result.push(childPath);
    }
  }
  return result;
}

async function hasSkillFile(folder: string): Promise<boolean> {
  return (await fs.stat(path.join(folder, "SKILL.md")).catch(() => null))?.isFile() ?? false;
}
