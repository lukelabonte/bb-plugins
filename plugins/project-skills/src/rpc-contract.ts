import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";

const locationInput = z.string().trim().min(1).max(4096);
const projectIdInput = z.string().trim().min(1).max(200);

const locationStateSchema = z.enum(["ok", "missing", "not-a-directory"]);

export const locationInfoSchema = z.object({
  location: z.string(),
  absolutePath: z.string(),
  state: locationStateSchema,
  /** Skills this location gives its projects. */
  skills: z.array(z.string()),
  /** Skills hidden because an earlier location has one with the same name. */
  hidden: z.array(z.object({ name: z.string(), by: z.string() })),
  /** Skill folders bb would refuse, with the reason. */
  skipped: z.array(z.object({ name: z.string(), reason: z.string() })),
});
export type LocationInfo = z.infer<typeof locationInfoSchema>;

export const overviewSchema = z.object({
  projects: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      source: z.enum(["project", "default"]),
      locations: z.array(z.string()),
      skills: z.array(z.string()),
    }),
  ),
  defaultLocations: z.array(z.string()),
  locations: z.array(locationInfoSchema),
  lastProjectId: z.string().nullable(),
  lastSync: z
    .object({
      at: z.string(),
      error: z.string().nullable(),
      verifiedByBb: z.boolean(),
    })
    .nullable(),
  autoDiscover: z.boolean(),
  server: z.object({ hostname: z.string(), platform: z.string() }),
});
export type Overview = z.infer<typeof overviewSchema>;

export const locationCheckSchema = z.object({
  location: z.string(),
  absolutePath: z.string(),
  state: locationStateSchema,
  skills: z.array(z.string()),
  skippedCount: z.number(),
});
export type LocationCheck = z.infer<typeof locationCheckSchema>;

export const folderListingSchema = z.object({
  location: z.string(),
  absolutePath: z.string(),
  parent: z.string().nullable(),
  breadcrumbs: z.array(z.object({ name: z.string(), location: z.string() })),
  entries: z.array(
    z.object({
      name: z.string(),
      location: z.string(),
      hidden: z.boolean(),
      isSkill: z.boolean(),
      skillCount: z.number(),
    }),
  ),
  truncated: z.boolean(),
});
export type FolderListing = z.infer<typeof folderListingSchema>;

export const folderPickSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("picked"), path: z.string() }),
  z.object({ status: z.literal("cancelled") }),
  z.object({ status: z.literal("unavailable"), reason: z.string() }),
]);
export type FolderPick = z.infer<typeof folderPickSchema>;

export const rpcContract = defineRpcContract({
  overview: { input: z.null(), output: overviewSchema },
  setProjectLocations: {
    input: z.object({
      projectId: projectIdInput,
      /** null returns the project to the default locations. */
      locations: z.array(locationInput).max(200).nullable(),
    }),
    output: overviewSchema,
  },
  addProjectLocation: {
    input: z.object({ projectId: projectIdInput, location: locationInput }),
    output: overviewSchema,
  },
  setDefaultLocations: {
    input: z.object({ locations: z.array(locationInput).max(200) }),
    output: overviewSchema,
  },
  checkLocation: { input: z.object({ location: locationInput }), output: locationCheckSchema },
  browseFolder: {
    input: z.object({ location: locationInput.nullable(), showHidden: z.boolean() }),
    output: folderListingSchema,
  },
  pickFolder: { input: z.null(), output: folderPickSchema },
  rescan: { input: z.null(), output: overviewSchema },
  rememberProject: { input: z.object({ projectId: projectIdInput }), output: z.object({ ok: z.literal(true) }) },
});

/** Realtime channel published after every change, so open settings pages refetch. */
export const CHANGED_CHANNEL = "changed";
