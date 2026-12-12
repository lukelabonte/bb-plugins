import fs from "node:fs/promises";
import path from "node:path";

export interface SkillLinkTarget {
  name: string;
  folderPath: string;
}

export interface SkillLinkSyncResult {
  added: string[];
  removed: string[];
  /** Entries in the link folder that are not symlinks; left alone. */
  ignored: string[];
}

/**
 * Makes `linkRoot` hold exactly one symlink per skill, named after the skill
 * and pointing at its folder. Only symlinks are created or removed, so a
 * stray real folder is never deleted.
 */
export async function syncSkillLinks(
  linkRoot: string,
  targets: readonly SkillLinkTarget[],
): Promise<SkillLinkSyncResult> {
  await fs.mkdir(linkRoot, { recursive: true });
  const wanted = new Map(targets.map((target) => [target.name, target.folderPath]));
  const result: SkillLinkSyncResult = { added: [], removed: [], ignored: [] };

  for (const entry of await fs.readdir(linkRoot, { withFileTypes: true })) {
    const entryPath = path.join(linkRoot, entry.name);
    if (!entry.isSymbolicLink()) {
      result.ignored.push(entry.name);
      continue;
    }
    const currentTarget = await fs.readlink(entryPath);
    if (wanted.get(entry.name) === currentTarget) {
      wanted.delete(entry.name);
      continue;
    }
    await fs.unlink(entryPath);
    result.removed.push(entry.name);
  }

  for (const [name, folderPath] of wanted) {
    if (result.ignored.includes(name)) continue;
    await fs.symlink(folderPath, path.join(linkRoot, name), "dir");
    result.added.push(name);
  }

  result.added.sort();
  result.removed.sort();
  return result;
}
