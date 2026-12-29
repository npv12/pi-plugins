import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const src = join(import.meta.dirname, "..", "src");
const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter(
  (path) => path.endsWith(".ts")
);

test("pi-sano never adds tools, prompts, or messages to model context", () => {
  assert.ok(files.length > 0);
  for (const file of files) {
    assert.doesNotMatch(
      readFileSync(join(src, file), "utf8"),
      /registerTool\(|registerMcpServer|sendMessage|sendUserMessage|appendEntry|before_agent_start/,
      file
    );
  }
});
