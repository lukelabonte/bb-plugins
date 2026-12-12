# Project Skills

A [bb](https://getbb.app) plugin that lets each bb project pick which skill folders on disk its agents get.

Each project gets its own list of skill locations (folders that hold `<skill>/SKILL.md` folders). A thread in that project gets those skills and nothing from other projects' locations. Projects without their own list use the default locations, which start empty.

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

Open **Settings → Plugins → Project Skills**:

1. Pick a project. The page remembers the last one you chose.
2. Under **Skills come from**, choose **Its own locations**.
3. Add folders: type a path, or press **Browse…** to pick one, then **Add to Project**. You can also edit the list as text, one path per line, and press **Save**.

Each location shows how many skills it has. Expand it to see their names and any warnings, such as a missing folder or a skill hidden by another location. **Default locations** works the same way and applies to every project without its own list. **Rescan now** rescans every location and shows when the last scan ran.

The same from the command line:

```sh
# Give a project a folder's skills (--project defaults to the current thread's project)
bb project-skills use ~/skills/ios --project "Doximity - iOS"

# Take them away again
bb project-skills unuse ~/skills/ios --project "Doximity - iOS"

# Put the project back on the default locations
bb project-skills reset --project "Doximity - iOS"

# See locations, skills, each project's list, and anything skipped
bb project-skills status --project "Doximity - iOS"
```

Changes apply when a thread's agent session starts, so start a new thread to see them.

The full command reference is in [skills/project-skills/SKILL.md](skills/project-skills/SKILL.md). Agents get that skill in every project.

### Paths

Paths are folders on the machine running the bb server. They're cleaned up when saved: a path inside your home folder is stored as `~/…`, and trailing slashes and duplicates are dropped.

### Picking a folder

**Browse…** opens the system folder dialog on the bb server machine: `osascript` on macOS, `zenity` or `kdialog` on Linux, PowerShell on Windows. The page uses it only when you open bb on that same machine (a `localhost` address), because the dialog appears on the server's screen. From another machine, or when no dialog tool is installed, **Browse…** opens a folder browser inside the page instead. **Browse in bb** always opens that browser. It shows breadcrumbs and how many skills each folder holds.

bb has its own folder picker, but plugins can't use it. The server only runs it when the request comes from the same machine's host daemon (`apps/server/src/routes/hosts.ts`), and the plugin page can't learn the daemon's id. bb's picker is also macOS-only (`apps/host-daemon/src/command-handlers/native-folder-picker.ts`).

### Settings and storage

The location lists live in plugin storage (`bb.storage.kv`), not in the settings form, because bb can't hide form fields. The form keeps one setting:

| Setting | What it does |
| --- | --- |
| `autoDiscover` | Also find skills one level down, in category folders. On by default. |

Earlier builds kept `locations`, `defaultLocations`, and `projectLocations` in the settings form. On its first start, the plugin moves them into storage, keeps every project's picks, clears the old fields, and reloads itself once so they disappear from the form.

## How it works

1. The plugin scans each location for skill folders, with the same name and frontmatter rules bb uses.
2. It links every skill it finds into `generated-skills/` inside the plugin folder. `package.json` lists that folder in `bb.skills`, so bb indexes the linked skills as this plugin's own skills.
3. For every thread, `bb.agents.configure()` returns only the skills from the thread's project's locations, plus the `project-skills` skill.
4. It rescans after every change, on **Rescan now** or `bb project-skills sync`, and every minute. Edits inside an existing skill show up without a rescan because the links point at the real folders.

The plugin doesn't touch `~/.bb/config.json` or `sharedSkillRoots`, and it never writes into project checkouts.

### Why this design

I checked bb 0.52 before building this:

- **`configure()` is the only per-project skill hook.** bb passes its skill selection into the thread's skill catalog (`apps/server/src/services/threads/thread-runtime-config.ts`). bb has no per-project picker for skill locations. `sharedSkillRoots` applies to every project, and project skills come only from each checkout's `.bb/skills`.
- **`configure()` can only pick this plugin's own skills**, so the skills have to be plugin skills. A `bb.skills` path can't leave the plugin folder, but bb's scanner follows symlinked skill folders inside it (`packages/skill-index`). bb rereads plugin skill folders every time it sets up a thread, so new links work without reloading the plugin.
- **A symlink inside a skill folder is refused** by bb's skill packager, so the plugin skips those skills and says why in `status`.
- **bb drops the plugin's whole selection** if `configure()` names a skill bb didn't index. The plugin checks each skill against bb's rules, and after each sync it asks bb (`bb.sdk.skills.list`) which of its skills bb actually indexed. Only those can be picked.

## Limits

- **The `/` menu and Skills page still list every skill in every project.** bb builds those lists without `configure()`, and plugins can't filter them. Only the skills the agent actually gets follow the project's list. If you pick a skill from the menu in a project that doesn't use its location, the agent won't have it.
- **Skill names are global.** If two locations have a skill with the same name, the one listed first wins (default locations first, then projects) and `status` lists the hidden one. If a skill with that name already reaches agents another way (your own bb skills or `sharedSkillRoots`), bb uses that one.
- **Paths are on the bb server machine.** The plugin reads locations with Node's file APIs on the machine running the bb server. bb copies each skill to whichever machine runs the thread, so remote machines still get the skills, but the folders have to exist on the server machine.
- **The system folder dialog is untested on Linux and Windows.** It was checked on macOS only. The in-page folder browser works everywhere.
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
