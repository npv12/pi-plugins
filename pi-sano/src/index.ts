import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import { attachApp } from "./app/lifecycle.ts";

export * from "./kit/index.ts";

export default function piSano(pi: ExtensionAPI): void {
  attachApp(pi);
}
