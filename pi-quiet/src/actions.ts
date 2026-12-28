import type { Verbosity } from "./metrics.ts";
import type { SidebarTab } from "./state.ts";

export interface QuietActions {
	changed(render?: boolean): void;
	toggleSidebar(): void;
	focusSidebar(): void;
	blurSidebar(): void;
	setSidebarTab(tab: SidebarTab): void;
	setVerbosity(verbosity: Verbosity): void;
	cycleVerbosity(): void;
	openModelPicker(): void;
	openThinkingPicker(): void;
	openContextDetails(): void;
	openDiffInspector(): void;
	openToolDetails(toolCallId: string): void;
	openToolsPicker(): void;
	openSkillsPicker(): void;
	compactContext(): void;
	openQuietHelp(): void;
}
