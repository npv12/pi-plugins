/** What the sidebar shows. To add something, write its section and list it under a tab. */
import type { App } from "../app/app.ts";
import { type Tab, Tabs } from "../core/config.ts";
import type { Tab as KitTab } from "../kit/index.ts";
import { activityTab } from "./sections/activity.ts";
import { contextSection } from "./sections/context.ts";
import { modelSection } from "./sections/model.ts";
import { quotaSection } from "./sections/quota.ts";
import {
  linksSection,
  moreDetailsButton,
  skillsSection,
} from "./sections/resources.ts";
import { serversSection } from "./sections/servers.ts";
import { shellsSection } from "./sections/shells.ts";
import { subagentsSection } from "./sections/subagents.ts";

export function sidebarTabs(app: App): KitTab<Tab>[] {
  return [
    {
      id: Tabs.Overview,
      title: "Overview",
      children: [
        contextSection(app),
        modelSection(app),
        quotaSection(app),
        subagentsSection(app),
        shellsSection(app),
      ],
    },
    { id: Tabs.Activity, title: "Activity", ...activityTab(app) },
    {
      id: Tabs.Resources,
      title: "Resources",
      children: [
        linksSection(app),
        skillsSection(app),
        serversSection(app),
        moreDetailsButton(app),
      ],
    },
  ];
}
