---
name: project-skills
description: Choose which skill folders on disk each BB project's agents get, with the bb project-skills CLI. Use when adding a skill location, giving a project skills from a location, removing them, or checking why a skill is or is not available in a project.
---

# Project Skills

The Project Skills plugin gives each BB project its own set of skill locations. A location is a folder holding `<skill>/SKILL.md` folders, or category folders of them. A project gets only the skills from the locations it uses.

## Commands

`--project` takes a project id (`proj_…`) or exact project name. It defaults to the project of the thread running the command. Run `bb project list` to find ids.

- `bb project-skills status [--project <project>] [--json]` lists locations and their skills, the default, every project's pick, skipped skills with the reason, and the skills the given project gets.
- `bb project-skills locations list` lists configured locations with their numbers.
- `bb project-skills locations add <path>` adds a location. No project uses it until you run `use`.
- `bb project-skills locations remove <location>` removes a location and drops it from every project's pick.
- `bb project-skills use <location> [--project <project>]` gives a project a location's skills.
- `bb project-skills unuse <location> [--project <project>]` takes them away.
- `bb project-skills sync` rescans now. The plugin also rescans every minute and whenever settings change.

A `<location>` is the path as listed, an equivalent path (`~/x` or `/Users/me/x`), or its number from `locations list`.

## Settings

Edit in **Settings → Plugins → Project Skills**, or with `bb plugin config project-skills set <key> <value>`:

- `locations`: one location per line.
- `autoDiscover`: also find skills one level down in category folders. On by default.
- `defaultLocations`: locations for projects without their own pick. Empty by default, so a project gets nothing until you pick.
- `projectLocations`: JSON object from project id to locations. `use` and `unuse` edit it for you. A project listed with `[]` gets nothing, even if `defaultLocations` is set.

## When changes take effect

bb applies skills when a thread's agent session starts. After `use` or `unuse`, start a new thread in that project to see the change. A running thread keeps its current skills.

## Things to know

- bb's `/` menu and Skills page list every plugin skill in every project. Only the agent's available skills follow the project's pick. If you pick a skill from the menu in a project that does not use its location, the agent won't have it.
- Two locations can't both offer a skill with the same name. The earlier location in `locations` keeps it; `status` lists the hidden one.
- A skill is skipped when its folder name doesn't match its frontmatter `name`, the name isn't lowercase-with-hyphens, `description` is missing, or the folder contains a symlink. `status` shows the reason.
- If a skill of the same name already reaches agents another way (your own bb skills, `sharedSkillRoots`), that one wins, and this plugin's copy is ignored.
- Paths are read on the machine running the bb server. bb copies the skills to whichever machine runs the thread.
