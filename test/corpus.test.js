import test from "node:test";
import assert from "node:assert/strict";

import { CASES, EXPECTED } from "../src/corpus.js";

const VALID_CODES = new Set([-32700, -32600, -32601, -32602, -32603]);

test("corpus is not empty and EXPECTED matches", () => {
  assert.ok(CASES.length >= 10);
  assert.equal(EXPECTED, CASES.length);
});

test("case keys are unique", () => {
  const keys = CASES.map((caseDef) => caseDef.key);
  assert.equal(new Set(keys).size, keys.length);
});

test("every case has a title and note", () => {
  for (const caseDef of CASES) {
    assert.equal(typeof caseDef.title, "string", caseDef.key);
    assert.ok(caseDef.title.length > 0, caseDef.key);
    assert.equal(typeof caseDef.note, "string", caseDef.key);
  }
});

test("every non-flood case carries a raw line", () => {
  for (const caseDef of CASES) {
    if (caseDef.kind === "flood") {
      assert.ok(Number.isInteger(caseDef.count) && caseDef.count > 0, caseDef.key);
      continue;
    }
    assert.equal(typeof caseDef.raw, "string", caseDef.key);
    assert.ok(caseDef.raw.length > 0, caseDef.key);
  }
});

test("expected error codes are standard JSON-RPC codes", () => {
  for (const caseDef of CASES) {
    if (caseDef.expectCode === undefined) continue;
    assert.ok(VALID_CODES.has(caseDef.expectCode), `${caseDef.key}: ${caseDef.expectCode}`);
  }
});

test("well-formed cases parse as JSON, truncated one does not", () => {
  for (const caseDef of CASES) {
    if (caseDef.kind === "flood") continue;
    if (caseDef.key === "truncated-json") {
      assert.throws(() => JSON.parse(caseDef.raw));
      continue;
    }
    assert.doesNotThrow(() => JSON.parse(caseDef.raw), caseDef.key);
  }
});

test("deep-nesting case actually nests", () => {
  const caseDef = CASES.find((entry) => entry.key === "deep-nesting");
  const parsed = JSON.parse(caseDef.raw);
  let depth = 0;
  let value = parsed.params.arguments.text;
  while (value && typeof value === "object") {
    depth += 1;
    value = value.nested;
  }
  assert.ok(depth >= 1000, `depth ${depth}`);
});

test("huge-string case is at least 256 KB", () => {
  const caseDef = CASES.find((entry) => entry.key === "huge-string");
  assert.ok(caseDef.raw.length >= 256 * 1024);
});
