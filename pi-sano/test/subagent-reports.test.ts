import assert from "node:assert/strict";
import test from "node:test";

import { subagentReports } from "../src/integrations/pi-subagents/reports.ts";

const ended = (id: string, status: string) => ({
  id,
  description: `Task ${id}`,
  status,
  durationMs: 19_000,
  resultPreview: "9 files",
  toolUses: 3,
});

test("every agent in a pi-subagents message becomes a report", () => {
  const reports = subagentReports.read({
    ...ended("one", "completed"),
    others: [ended("two", "error"), ended("three", "steered")],
  })!;
  assert.deepEqual(
    reports.map(({ id, target, failed }) => [id, target, failed]),
    [
      ["one:19000", "Task one", false],
      ["two:19000", "Task two", true],
      ["three:19000", "Task three", false],
    ]
  );
  const [first] = reports;
  assert.equal(first!.text, "9 files");
  assert.equal(first!.ms, 19_000);
  assert.equal(first!.did(2), "2 agents finished");
});

test("a message pi-subagents has changed is left to Pi", () => {
  const { description, ...renamed } = ended("one", "completed");
  for (const details of [
    undefined,
    null,
    {},
    { ...renamed, title: description },
    { ...ended("one", "completed"), others: [{}] },
    { ...ended("one", "completed"), others: "two" },
  ]) {
    assert.equal(subagentReports.read(details), undefined);
  }
});
