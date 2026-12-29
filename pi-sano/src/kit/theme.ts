import type { ThemeBg, ThemeColor } from "@earendil-works/pi-coding-agent";

export const Fg = {
  Text: "text",
  Muted: "muted",
  Dim: "dim",
  Accent: "accent",
  Success: "success",
  Warning: "warning",
  Error: "error",
  Border: "border",
  BorderMuted: "borderMuted",
  BashMode: "bashMode",
  ToolTitle: "toolTitle",
  ToolOutput: "toolOutput",
  ScrollbarTrack: "scrollbarTrack",
  ScrollbarThumb: "scrollbarThumb",
} as const satisfies Record<string, ThemeColor>;

export const Bg = {
  Panel: "customMessageBg",
  Selected: "selectedBg",
  ToolPending: "toolPendingBg",
  ToolSuccess: "toolSuccessBg",
  ToolError: "toolErrorBg",
} as const satisfies Record<string, ThemeBg>;
