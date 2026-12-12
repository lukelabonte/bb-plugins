---
name: project-skills
description: Choose which skill folders on disk each BB project's agents get, with the bb project-skills CLI or its settings page. Use when adding a skill location, giving a project skills from a location, removing them, or checking why a skill is or is not available in a project.
---

# Project Skills

The Project Skills plugin gives each BB project its own list of skill locations. A location is a folder holding `<skill>/SKILL.md` folders, or category folders of them. A project gets only the skills from the locations on its list.

A project without its own list uses the **default locations**. The default list starts empty, so a new project gets nothing until you choose.

## Settings page

**Settings → Plugins → Project Skills** has a project picker, a one-path-per-line editor for the chosen project, a Browse button for picking a folder, and an editor for the default locations. Each location shows its skill count, and warns when the folder is missing or a skill is hidden or skipped.

## Commands

`--project` takes a project id (`proj_…`) or exact project name. It defaults to the project of the thread running the command. Run `bb project list` to find ids.

- `bb project-skills status [--project <project>] [--json]` lists locations and their skills, the default list, every project's list, skipped skills with the reason, and the skills the given project gets.
- `bb project-skills locations list` lists every location in use and which projects use it.
- `bb project-skills locations add <path>` adds a location to the default list.
- `bb project-skills locations remove <path>` removes a location from the default list and from every project.
- `bb project-skills use <path> [--project <project>]` adds a location to a project's own list. A project on the default list starts its own list from the defaults.
- `bb project-skills unuse <path> [--project <project>]` removes a location from a project's own list.
- `bb project-skills reset [--project <project>]` drops a project's own list, so it goes back to the default locations.
- `bb project-skills sync` rescans now. The plugin also rescans every minute and after every change.

A `<path>` is absolute, `~/…`, or relative to your home folder. Paths are cleaned up when saved: a path inside your home folder is stored as `~/…`, and trailing slashes and duplicates are dropped. So `/Users/me/skills/ios/` and `~/skills/ios` are the same location.

`autoDiscover` is the one remaining form setting (`bb plugin config project-skills set autoDiscover false`). It looks for skills one level down in category folders and is on by default. The location lists live in plugin storage, not in the settings form.

## When changes take effect

bb applies skills when a thread's agent session starts. After a change, start a new thread in that project to see it. A running thread keeps its current skills.

## Things to know

- bb's `/` menu and Skills page list every plugin skill in every project. Only the agent's available skills follow the project's list. If you pick a skill from the menu in a project that doesn't use its location, the agent won't have it.
- Two locations can't both offer a skill with the same name. The location listed first keeps it (default locations first, then projects); `status` lists the hidden one.
- A skill is skipped when its folder name doesn't match its frontmatter `name`, the name isn't lowercase-with-hyphens, `description` is missing, or the folder contains a symlink. `status` shows the reason.
- If a skill of the same name already reaches agents another way (your own bb skills, `sharedSkillRoots`), that one wins, and this plugin's copy is ignored.
- Paths are folders on the machine running the bb server. bb copies the skills to whichever machine runs the thread.
