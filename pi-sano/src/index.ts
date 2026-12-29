import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import { attachApp } from "./app/lifecycle.ts";
import { subagentReports } from "./integrations/pi-subagents/reports.ts";
import { shellReports } from "./transcript/shell-reports.ts";

export * from "./kit/index.ts";

export default function piSano(pi: ExtensionAPI): void {
  attachApp(pi, { reports: [subagentReports, shellReports] });
}
