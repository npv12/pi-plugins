/**
 * Test-only module resolution hook so `node --test` resolves Pi's peer packages
 * (`@earendil-works/pi-ai`, `@earendil-works/pi-coding-agent`, `typebox`) from the local Pi install
 * without needing a duplicate `node_modules` copy inside `pi-memory`.
 */
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const PI_ROOT =
  "/opt/homebrew/opt/pi-coding-agent/libexec/lib/node_modules/@earendil-works/pi-coding-agent";
const MAP = new Map([
  ["@earendil-works/pi-coding-agent", join(PI_ROOT, "dist/index.js")],
  [
    "@earendil-works/pi-ai",
    join(PI_ROOT, "node_modules/@earendil-works/pi-ai/dist/index.js"),
  ],
  ["typebox", join(PI_ROOT, "node_modules/typebox/build/index.mjs")],
]);

registerHooks({
  resolve(specifier, context, nextResolve) {
    const target = MAP.get(specifier);
    if (target && existsSync(target)) {
      return { shortCircuit: true, url: pathToFileURL(target).href };
    }
    return nextResolve(specifier, context);
  },
});
