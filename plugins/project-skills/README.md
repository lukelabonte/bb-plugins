# Project Skills

A [bb](https://getbb.app) plugin that lets each bb project pick which skill folders on disk its agents get.

You list skill locations once (folders that hold `<skill>/SKILL.md` folders). Then each project picks the locations it uses. A thread in that project gets those skills and nothing from the other locations.

## Install

From a checkout of this repository:

```sh
cd plugins/project-skills
npm install
bb plugin build
bb plugin install . --yes
```

From Git:

```sh
bb plugin install git:https://github.com/lukelabonte/bb-plugins.git@main --plugin project-skills --yes
```

## Use

```sh
# Add a folder of skills (absolute, ~/…, or relative to your home folder)
bb project-skills locations add ~/skills/ios

# Give a project that folder's skills (--project defaults to the current thread's project)
bb project-skills use ~/skills/ios --project "Doximity - iOS"

# Take them away again
bb project-skills unuse ~/skills/ios --project "Doximity - iOS"

# See locations, skills, picks, and anything skipped
bb project-skills status --project "Doximity - iOS"
```

Changes apply when a thread's agent session starts, so start a new thread to see them.

The full command and settings reference is in [skills/project-skills/SKILL.md](skills/project-skills/SKILL.md). Agents get that skill in every project.

### Settings

**Settings → Plugins → Project Skills**, or `bb plugin config project-skills set <key> <value>`:

| Setting | What it does |
| --- | --- |
| `locations` | One location per line. |
| `autoDiscover` | Also find skills one level down, in category folders. On by default. |
| `defaultLocations` | Locations for projects without their own pick. Empty by default, so a new project gets nothing. |
| `projectLocations` | JSON object from project id to locations. `use` and `unuse` edit it. |

## How it works

1. The plugin scans each location for skill folders, with the same name and frontmatter rules bb uses.
2. It links every skill it finds into `generated-skills/` inside the plugin folder. `package.json` lists that folder in `bb.skills`, so bb indexes the linked skills as this plugin's own skills.
3. For every thread, `bb.agents.configure()` returns only the skills from the locations the thread's project uses, plus the `project-skills` skill.
4. It rescans when settings change, on `bb project-skills sync`, and every minute. Edits inside an existing skill show up without a rescan because the links point at the real folders.

The plugin doesn't touch `~/.bb/config.json` or `sharedSkillRoots`, and it never writes into project checkouts.

### Why this design

I checked bb 0.52 before building this:

- **`configure()` is the only per-project skill hook.** bb passes its skill selection into the thread's skill catalog (`apps/server/src/services/threads/thread-runtime-config.ts`). bb has no per-project picker for skill locations. `sharedSkillRoots` applies to every project, and project skills come only from each checkout's `.bb/skills`.
- **`configure()` can only pick this plugin's own skills**, so the skills have to be plugin skills. A `bb.skills` path can't leave the plugin folder, but bb's scanner follows symlinked skill folders inside it (`packages/skill-index`). bb rereads plugin skill folders every time it sets up a thread, so new links work without reloading the plugin.
- **A symlink inside a skill folder is refused** by bb's skill packager, so the plugin skips those skills and says why in `status`.
- **bb drops the plugin's whole selection** if `configure()` names a skill bb didn't index. The plugin checks each skill against bb's rules, and after each sync it asks bb (`bb.sdk.skills.list`) which of its skills bb actually indexed. Only those can be picked.

## Limits

- **The `/` menu and Skills page still list every skill in every project.** bb builds those lists without `configure()`, and plugins can't filter them. Only the skills the agent actually gets follow the project's pick. If you pick a skill from the menu in a project that doesn't use its location, the agent won't have it.
- **Skill names are global.** If two locations have a skill with the same name, the earlier location wins and `status` lists the hidden one. If a skill with that name already reaches agents another way (your own bb skills or `sharedSkillRoots`), bb uses that one.
- **Paths are on the bb server machine.** The plugin reads locations with Node's file APIs on the machine running the bb server. bb copies each skill to whichever machine runs the thread, so remote machines still get the skills, but the folders have to exist on the server machine.
- **A running thread keeps its skills** until its agent session restarts.

## Development

```sh
npm install
npm run typecheck
npm test
bb plugin build
```

## Credits

The idea and the starting point came from [Workspace Skills](https://github.com/VanDalkvist/bb-plugin-workspace-skills) by VanDalkvist _(on the [bb marketplace](https://getbb.app/marketplace/workspace-skills))_. It scans configured folders for skills and adds them to bb's global `sharedSkillRoots`. This plugin keeps its ideas: configurable scan paths, home-relative path parsing, category folder discovery, and a status/sync/add CLI. It scopes the skills per project instead.

That repository has no license, so no code was copied from it. This plugin is a new implementation, released under this repository's [MIT license](../../LICENSE).
