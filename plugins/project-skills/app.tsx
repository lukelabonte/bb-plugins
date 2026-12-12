import { definePluginApp, experimental_lazy } from "@get-bb/plugin-sdk/app";

const ProjectSkillsSettings = experimental_lazy(() =>
  import("./ui/ProjectSkillsSettings.tsx").then((module) => ({ default: module.ProjectSkillsSettings })),
);

export default definePluginApp((app) => {
  app.slots.settingsSection({
    id: "locations",
    title: "Skill locations",
    description: "Choose which skill folders each project's agents get.",
    component: ProjectSkillsSettings,
  });
});
