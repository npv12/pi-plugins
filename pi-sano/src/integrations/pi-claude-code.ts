/** pi-claude-code calls the model your Claude plan starts with "Default (Claude Opus 5.6)". */
export const plainModelName = (name: string): string =>
  name.replace(/^Default \((.+)\)$/, "$1");
