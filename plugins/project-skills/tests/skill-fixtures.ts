import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export async function makeTempDir(prefix = "project-skills-"): Promise<string> {
  return fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), prefix)));
}

/** Writes `<parent>/<name>/SKILL.md` with valid frontmatter unless overridden. */
export async function writeSkill(
  parent: string,
  name: string,
  frontmatter = `name: ${name}\ndescription: Test skill ${name}.`,
): Promise<string> {
  const folder = path.join(parent, name);
  await fs.mkdir(folder, { recursive: true });
  await fs.writeFile(path.join(folder, "SKILL.md"), `---\n${frontmatter}\n---\n\n# ${name}\n`);
  return folder;
}
