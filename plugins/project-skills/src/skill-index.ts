import type { DiscoveredSkill, LocationScan, RejectedSkill } from "./scanner.ts";

/** The plugin's own skill, shipped in `skills/` and selected for every project. */
export const MANAGEMENT_SKILL_NAME = "project-skills";

export interface SkillIndex {
  locations: LocationScan[];
  /** One skill per name: the first configured location that has it wins. */
  skills: DiscoveredSkill[];
  /** Skills hidden by a same-named skill from an earlier location. */
  shadowed: DiscoveredSkill[];
  /** Skills that fail bb's rules, or use a reserved name. */
  rejected: RejectedSkill[];
}

export const EMPTY_SKILL_INDEX: SkillIndex = {
  locations: [],
  skills: [],
  shadowed: [],
  rejected: [],
};

/**
 * Builds the index from scans given in configured order. bb identifies a
 * skill by its folder name, so two locations cannot both offer `foo`; the
 * earlier location keeps it.
 */
export function buildSkillIndex(scans: readonly LocationScan[]): SkillIndex {
  const skills: DiscoveredSkill[] = [];
  const shadowed: DiscoveredSkill[] = [];
  const rejected: RejectedSkill[] = [];
  const taken = new Set<string>([MANAGEMENT_SKILL_NAME]);

  for (const scan of scans) {
    rejected.push(...scan.rejected);
    for (const skill of scan.skills) {
      if (skill.name === MANAGEMENT_SKILL_NAME) {
        rejected.push({
          folderPath: skill.folderPath,
          location: skill.location,
          reason: `"${MANAGEMENT_SKILL_NAME}" is reserved for this plugin's own skill`,
        });
        continue;
      }
      if (taken.has(skill.name)) {
        shadowed.push(skill);
        continue;
      }
      taken.add(skill.name);
      skills.push(skill);
    }
  }
  return { locations: [...scans], skills, shadowed, rejected };
}

/**
 * Keeps only the skills bb reports it indexed for this plugin. With `null`
 * (bb could not be asked) the index is returned unchanged.
 */
export function restrictToIndexedNames(
  index: SkillIndex,
  indexedNames: ReadonlySet<string> | null,
): SkillIndex {
  if (indexedNames === null) return index;
  const kept: DiscoveredSkill[] = [];
  const dropped: RejectedSkill[] = [];
  for (const skill of index.skills) {
    if (indexedNames.has(skill.name)) {
      kept.push(skill);
    } else {
      dropped.push({
        folderPath: skill.folderPath,
        location: skill.location,
        reason: "bb did not index this skill (see bb plugin logs project-skills)",
      });
    }
  }
  return { ...index, skills: kept, rejected: [...index.rejected, ...dropped] };
}

/** Skill names a project gets from the locations it uses, sorted. */
export function skillNamesForLocations(
  index: SkillIndex,
  locations: readonly string[],
): string[] {
  const wanted = new Set(locations);
  return index.skills
    .filter((skill) => wanted.has(skill.location))
    .map((skill) => skill.name)
    .sort();
}
