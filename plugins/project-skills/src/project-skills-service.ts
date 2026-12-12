import {
  allLocations,
  EMPTY_LOCATION_STATE,
  locationsForProject,
  type LocationState,
  type ProjectLocationChoice,
} from "./location-state.ts";
import { scanLocations } from "./scanner.ts";
import {
  buildSkillIndex,
  EMPTY_SKILL_INDEX,
  restrictToIndexedNames,
  skillNamesForLocations,
  type SkillIndex,
} from "./skill-index.ts";
import { syncSkillLinks, type SkillLinkSyncResult } from "./skill-links.ts";

export interface ProjectSkillsServiceDeps {
  homeDir: string;
  loadState: () => Promise<LocationState>;
  saveState: (state: LocationState) => Promise<void>;
  readAutoDiscover: () => Promise<boolean>;
  /** Folder listed in `bb.skills` that holds the generated skill links. */
  resolveLinkRoot: () => Promise<string>;
  /**
   * Skill names bb indexed for this plugin, or null when bb could not be
   * asked. Called after the links change.
   */
  listIndexedSkillNames: () => Promise<ReadonlySet<string> | null>;
  /** Called after every state change and sync, so open settings pages refresh. */
  onChanged: () => void;
  now: () => Date;
  log: { info(message: string): void; warn(message: string): void };
}

export interface SyncReport {
  index: SkillIndex;
  links: SkillLinkSyncResult;
  verifiedByBb: boolean;
}

export interface LastSync {
  at: string;
  trigger: string;
  error: string | null;
  verifiedByBb: boolean;
}

/**
 * Owns the location state, keeps the generated skill links in step with it,
 * and answers synchronously which skills a project gets. `configure()`
 * cannot await, so it reads the snapshot from the last sync.
 */
export class ProjectSkillsService {
  readonly #deps: ProjectSkillsServiceDeps;
  #state: LocationState = EMPTY_LOCATION_STATE;
  #index: SkillIndex = EMPTY_SKILL_INDEX;
  #autoDiscover = true;
  #lastSync: LastSync | null = null;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(deps: ProjectSkillsServiceDeps) {
    this.#deps = deps;
  }

  get state(): LocationState {
    return this.#state;
  }

  get index(): SkillIndex {
    return this.#index;
  }

  get autoDiscover(): boolean {
    return this.#autoDiscover;
  }

  get lastSync(): LastSync | null {
    return this.#lastSync;
  }

  /** Loads stored state so selection works before the first sync finishes. */
  async load(): Promise<void> {
    this.#state = await this.#deps.loadState();
  }

  /**
   * Applies a change to the stored state, saves it, and rescans. Changes run
   * one at a time, so two quick edits can't overwrite each other.
   */
  update(change: (state: LocationState) => LocationState, trigger: string): Promise<SyncReport> {
    return this.#enqueue(async () => {
      const next = change(this.#state);
      await this.#deps.saveState(next);
      this.#state = next;
      return this.#sync(trigger);
    });
  }

  /** Saves the project the settings page last showed; no rescan needed. */
  rememberProject(projectId: string): Promise<void> {
    return this.#enqueue(async () => {
      const next = { ...this.#state, lastProjectId: projectId };
      await this.#deps.saveState(next);
      this.#state = next;
    });
  }

  /** Rescans every location and rebuilds the links. */
  sync(trigger: string): Promise<SyncReport> {
    return this.#enqueue(() => this.#sync(trigger));
  }

  locationsFor(projectId: string): ProjectLocationChoice {
    return locationsForProject(this.#state, projectId);
  }

  skillNamesFor(projectId: string): string[] {
    return skillNamesForLocations(this.#index, this.locationsFor(projectId).locations);
  }

  #enqueue<T>(work: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(work);
    this.#queue = run.catch(() => undefined);
    return run;
  }

  async #sync(trigger: string): Promise<SyncReport> {
    try {
      const report = await this.#scanAndLink(trigger);
      this.#lastSync = {
        at: this.#deps.now().toISOString(),
        trigger,
        error: null,
        verifiedByBb: report.verifiedByBb,
      };
      return report;
    } catch (error) {
      this.#lastSync = {
        at: this.#deps.now().toISOString(),
        trigger,
        error: error instanceof Error ? error.message : String(error),
        verifiedByBb: false,
      };
      throw error;
    } finally {
      this.#deps.onChanged();
    }
  }

  async #scanAndLink(trigger: string): Promise<SyncReport> {
    this.#autoDiscover = await this.#deps.readAutoDiscover();
    const scans = await scanLocations(allLocations(this.#state), {
      homeDir: this.#deps.homeDir,
      autoDiscover: this.#autoDiscover,
    });
    const scannedIndex = buildSkillIndex(scans);

    // configure() must never name a skill bb has not indexed. While links
    // change, offer only skills that were offered before and are still found.
    this.#index = restrictToIndexedNames(
      scannedIndex,
      new Set(this.#index.skills.map((skill) => skill.name)),
    );
    const links = await syncSkillLinks(await this.#deps.resolveLinkRoot(), scannedIndex.skills);
    const indexedNames = await this.#deps.listIndexedSkillNames();
    this.#index = restrictToIndexedNames(scannedIndex, indexedNames);

    for (const scan of scans) {
      if (scan.state !== "ok") this.#deps.log.warn(`location ${scan.location} is ${scan.state}`);
    }
    if (links.added.length > 0 || links.removed.length > 0) {
      this.#deps.log.info(
        `sync (${trigger}): ${this.#index.skills.length} skills from ${scans.length} locations; linked ${links.added.length}, unlinked ${links.removed.length}`,
      );
    }
    return { index: this.#index, links, verifiedByBb: indexedNames !== null };
  }
}
