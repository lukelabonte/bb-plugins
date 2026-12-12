import { parseLocationList } from "./locations.ts";
import {
  locationsForProject,
  parseProjectPicks,
  type ProjectLocationChoice,
  type ProjectPicks,
} from "./project-picks.ts";
import { scanLocations } from "./scanner.ts";
import {
  buildSkillIndex,
  EMPTY_SKILL_INDEX,
  restrictToIndexedNames,
  skillNamesForLocations,
  type SkillIndex,
} from "./skill-index.ts";
import { syncSkillLinks, type SkillLinkSyncResult } from "./skill-links.ts";

export interface ProjectSkillsSettings {
  locations: string;
  autoDiscover: boolean;
  defaultLocations: string;
  projectLocations: string;
}

export interface ParsedSettings {
  locations: string[];
  autoDiscover: boolean;
  defaultLocations: string[];
  picks: ProjectPicks;
}

export interface ProjectSkillsServiceDeps {
  homeDir: string;
  readSettings: () => Promise<ProjectSkillsSettings>;
  /** Folder listed in `bb.skills` that holds the generated skill links. */
  resolveLinkRoot: () => Promise<string>;
  /**
   * Skill names bb indexed for this plugin, or null when bb could not be
   * asked. Called after the links change.
   */
  listIndexedSkillNames: () => Promise<ReadonlySet<string> | null>;
  log: { info(message: string): void; warn(message: string): void };
}

export interface SyncReport {
  index: SkillIndex;
  links: SkillLinkSyncResult;
  verifiedByBb: boolean;
}

export function parseSettings(raw: ProjectSkillsSettings): ParsedSettings {
  return {
    locations: parseLocationList(raw.locations),
    autoDiscover: raw.autoDiscover,
    defaultLocations: parseLocationList(raw.defaultLocations),
    picks: parseProjectPicks(raw.projectLocations),
  };
}

/**
 * Keeps the generated skill links in step with the configured locations and
 * answers, synchronously, which skills a project gets. `configure()` cannot
 * await, so it reads the snapshot from the last sync.
 */
export class ProjectSkillsService {
  readonly #deps: ProjectSkillsServiceDeps;
  #index: SkillIndex = EMPTY_SKILL_INDEX;
  #settings: ParsedSettings = {
    locations: [],
    autoDiscover: true,
    defaultLocations: [],
    picks: {},
  };
  #queue: Promise<unknown> = Promise.resolve();

  constructor(deps: ProjectSkillsServiceDeps) {
    this.#deps = deps;
  }

  get index(): SkillIndex {
    return this.#index;
  }

  get settings(): ParsedSettings {
    return this.#settings;
  }

  /** Rescans every location and rebuilds the links. Calls run one at a time. */
  sync(trigger: string): Promise<SyncReport> {
    const run = this.#queue.then(() => this.#sync(trigger));
    this.#queue = run.catch(() => undefined);
    return run;
  }

  /** Applies new settings to selection right away, before the rescan finishes. */
  updateSettings(raw: ProjectSkillsSettings): void {
    this.#settings = parseSettings(raw);
  }

  locationsFor(projectId: string): ProjectLocationChoice {
    return locationsForProject({
      projectId,
      picks: this.#settings.picks,
      defaultLocations: this.#settings.defaultLocations,
      configuredLocations: this.#settings.locations,
    });
  }

  skillNamesFor(projectId: string): string[] {
    return skillNamesForLocations(this.#index, this.locationsFor(projectId).locations);
  }

  async #sync(trigger: string): Promise<SyncReport> {
    const settings = parseSettings(await this.#deps.readSettings());
    this.#settings = settings;
    const scans = await scanLocations(settings.locations, {
      homeDir: this.#deps.homeDir,
      autoDiscover: settings.autoDiscover,
    });
    const scannedIndex = buildSkillIndex(scans);

    // configure() must never name a skill bb has not indexed. While links
    // change, offer only skills that were offered before and are still found.
    this.#index = restrictToIndexedNames(
      scannedIndex,
      new Set(this.#index.skills.map((skill) => skill.name)),
    );
    const links = await syncSkillLinks(
      await this.#deps.resolveLinkRoot(),
      scannedIndex.skills,
    );
    const indexedNames = await this.#deps.listIndexedSkillNames();
    this.#index = restrictToIndexedNames(scannedIndex, indexedNames);

    for (const scan of scans) {
      if (scan.state !== "ok") {
        this.#deps.log.warn(`location ${scan.location} is ${scan.state}`);
      }
    }
    if (links.added.length > 0 || links.removed.length > 0) {
      this.#deps.log.info(
        `sync (${trigger}): ${this.#index.skills.length} skills from ${scans.length} locations; linked ${links.added.length}, unlinked ${links.removed.length}`,
      );
    }
    return { index: this.#index, links, verifiedByBb: indexedNames !== null };
  }
}
