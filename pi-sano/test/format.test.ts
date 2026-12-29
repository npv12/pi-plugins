import assert from "node:assert/strict";
import test from "node:test";

import { clock, percent, tokens, until } from "../src/core/format.ts";

test("numbers stay short, and unknown is never zero", () => {
  assert.deepEqual(
    [999, 1000, 31_240, 128_000, 999_900, 1_048_576].map(tokens),
    ["999", "1k", "31.2k", "128k", "1M", "1M"]
  );
  assert.equal(tokens(null), "-");
  assert.equal(percent(undefined), "-");
  assert.equal(percent(0.256, 1), "25.6%");
});

test("times are short, with the day when it was not today", () => {
  const minutes = (count: number) => until(count * 60_000, 0);
  assert.deepEqual([-5, 0, 44, 164, 1440, 8784].map(minutes), [
    "",
    "",
    "44m",
    "2h 44m",
    "1.0d",
    "6.1d",
  ]);
  const now = new Date(2026, 11, 29, 20, 0);
  assert.equal(clock(new Date(2026, 11, 29, 17, 45).getTime(), now), "5:45 PM");
  assert.equal(
    clock(new Date(2026, 11, 28, 9, 5).getTime(), now),
    "28 Dec, 9:05 AM"
  );
});
