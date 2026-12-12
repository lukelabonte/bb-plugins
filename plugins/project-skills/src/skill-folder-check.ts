import fs from "node:fs/promises";
import path from "node:path";

/** bb's skill name rule: lowercase letters, digits, single hyphens, 1–64 chars. */
export const SKILL_NAME_PATTERN = /^(?!.*--)[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/u;

const SKILL_FILE_NAME = "SKILL.md";
const MAX_DESCRIPTION_LENGTH = 1024;
const MAX_SKILL_FILE_BYTES = 10 * 1024 * 1024;
const MAX_TREE_FILES = 1000;

export type SkillFolderCheck =
  | { ok: true }
  | { ok: false; reason: string };

/**
 * Checks a skill folder against the rules bb applies to plugin skills, so the
 * plugin never offers bb a skill name bb did not index. bb rejects a plugin's
 * whole `configure()` selection when it names an unknown skill, so this check
 * errs on the strict side: a skill it refuses is skipped and reported in
 * `bb project-skills status`.
 *
 * Mirrors bb 0.52: the folder name must match the frontmatter `name`, the
 * name must match {@link SKILL_NAME_PATTERN}, `description` must be non-empty
 * and at most 1024 characters, and the tree may not contain symlinks.
 */
export async function checkSkillFolder(
  folderPath: string,
): Promise<SkillFolderCheck> {
  const name = path.basename(folderPath);
  if (!SKILL_NAME_PATTERN.test(name)) {
    return {
      ok: false,
      reason:
        "folder name must use lowercase letters, numbers, and single hyphens",
    };
  }

  const skillFilePath = path.join(folderPath, SKILL_FILE_NAME);
  const stat = await fs.stat(skillFilePath).catch(() => null);
  if (!stat?.isFile()) return { ok: false, reason: "SKILL.md is missing" };
  if (stat.size > MAX_SKILL_FILE_BYTES) {
    return { ok: false, reason: "SKILL.md is larger than 10 MB" };
  }

  const frontmatter = readFrontmatter(await fs.readFile(skillFilePath, "utf8"));
  if (frontmatter === null) {
    return {
      ok: false,
      reason: "SKILL.md must start with a --- frontmatter block",
    };
  }
  if (frontmatter.name !== name) {
    return {
      ok: false,
      reason: `frontmatter name "${frontmatter.name ?? ""}" must match the folder name`,
    };
  }
  if (frontmatter.description === null) {
    return { ok: false, reason: "frontmatter description is missing" };
  }
  if (frontmatter.description.length > MAX_DESCRIPTION_LENGTH) {
    return { ok: false, reason: "frontmatter description is over 1024 characters" };
  }

  const treeProblem = await findTreeProblem(folderPath);
  return treeProblem === null ? { ok: true } : { ok: false, reason: treeProblem };
}

interface Frontmatter {
  name: string | null;
  description: string | null;
}

/**
 * Reads the top-level `name` and `description` keys from a SKILL.md
 * frontmatter block. Supports plain and quoted scalars and `|` / `>` block
 * scalars; anything else reads as missing, which skips the skill.
 */
export function readFrontmatter(content: string): Frontmatter | null {
  const match = /^\s*---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/u.exec(content);
  if (match === null) return null;
  const lines = (match[1] ?? "").split(/\r?\n/u);
  return {
    name: readKey(lines, "name"),
    description: readKey(lines, "description"),
  };
}

function readKey(lines: readonly string[], key: string): string | null {
  const index = lines.findIndex((line) => line.startsWith(`${key}:`));
  if (index === -1) return null;
  const rawValue = (lines[index] ?? "").slice(key.length + 1).trim();

  if (/^[|>][+-]?$/u.test(rawValue)) {
    const blockLines: string[] = [];
    for (const line of lines.slice(index + 1)) {
      if (line.trim().length > 0 && !/^\s/u.test(line)) break;
      blockLines.push(line.trim());
    }
    const joined = blockLines.join(rawValue.startsWith(">") ? " " : "\n").trim();
    return joined.length > 0 ? joined : null;
  }

  const unquoted = unquote(rawValue);
  return unquoted !== null && unquoted.trim().length > 0 ? unquoted.trim() : null;
}

function unquote(value: string): string | null {
  const quote = value[0];
  if (quote === '"' || quote === "'") {
    return value.length >= 2 && value.endsWith(quote) ? value.slice(1, -1) : null;
  }
  // Strip a trailing YAML comment from a plain scalar.
  return value.replace(/\s+#.*$/u, "");
}

async function findTreeProblem(rootPath: string): Promise<string | null> {
  let fileCount = 0;
  async function walk(directory: string): Promise<string | null> {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      const entryPath = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) {
        const isRootSkillFile =
          directory === rootPath && entry.name === SKILL_FILE_NAME;
        if (!isRootSkillFile) {
          return `contains a symlink (${path.relative(rootPath, entryPath)}), which bb refuses`;
        }
      }
      if (entry.isDirectory()) {
        const problem = await walk(entryPath);
        if (problem !== null) return problem;
        continue;
      }
      fileCount += 1;
      if (fileCount > MAX_TREE_FILES) {
        return `has more than ${MAX_TREE_FILES} files`;
      }
    }
    return null;
  }
  try {
    return await walk(rootPath);
  } catch (error) {
    return `could not be read: ${error instanceof Error ? error.message : String(error)}`;
  }
}
