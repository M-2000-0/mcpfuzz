import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { CASES } from "../src/corpus.js";
import { classify, exitCodeFor, runFuzz, RULES } from "../src/run.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const example = (name) => path.join(here, "..", "examples", name);

const caseDef = { key: "unit", title: "Unit case" };

test("empty response is FUZZ003", () => {
  const findings = classify(caseDef, null);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].rule, "FUZZ003");
  assert.equal(findings[0].severity, RULES.FUZZ003.severity);
});

test("non-envelope response is FUZZ003", () => {
  const findings = classify(caseDef, { id: 1, result: {} });
  assert.equal(findings.length, 1);
  assert.equal(findings[0].rule, "FUZZ003");
});

test("result where an error is required is FUZZ004", () => {
  const findings = classify({ ...caseDef, expectCode: -32601 }, { jsonrpc: "2.0", id: 1, result: {} });
  assert.equal(findings.length, 1);
  assert.equal(findings[0].rule, "FUZZ004");
});

test("wrong error code is FUZZ004", () => {
  const findings = classify(
    { ...caseDef, expectCode: -32601 },
    { jsonrpc: "2.0", id: 1, error: { code: -32603, message: "nope" } }
  );
  assert.equal(findings.length, 1);
  assert.equal(findings[0].rule, "FUZZ004");
  assert.match(findings[0].message, /-32603/);
});

test("correct error code produces no finding", () => {
  const findings = classify(
    { ...caseDef, expectCode: -32601 },
    { jsonrpc: "2.0", id: 1, error: { code: -32601, message: "Method not found" } }
  );
  assert.deepEqual(findings, []);
});

test("stack traces in errors are FUZZ005", () => {
  const findings = classify(
    { ...caseDef, expectCode: -32603 },
    {
      jsonrpc: "2.0",
      id: 1,
      error: { code: -32603, message: "boom", data: "Error\n    at handler (/app/src/server.js:10:3)" },
    }
  );
  assert.equal(findings.length, 1);
  assert.equal(findings[0].rule, "FUZZ005");
});

test("exitCodeFor honours the fail-on threshold", () => {
  const findings = [{ severity: "medium" }, { severity: "low" }];
  assert.equal(exitCodeFor(findings, "high"), 0);
  assert.equal(exitCodeFor(findings, "medium"), 2);
  assert.equal(exitCodeFor(findings, "none"), 0);
  assert.equal(exitCodeFor([{ severity: "critical" }], "high"), 2);
});

test("robust fixture passes every case", async () => {
  const result = await runFuzz({ command: process.execPath, args: [example("robust-server.js")], timeout: 10000 });
  assert.equal(result.findings.length, 0, JSON.stringify(result.findings));
  assert.equal(result.completed, CASES.length);
  assert.equal(result.stoppedEarly, false);
  assert.equal(result.target.serverInfo?.name, "robust-fixture");
});

test("fragile fixture is caught as a crash", async () => {
  const result = await runFuzz({ command: process.execPath, args: [example("fragile-server.js")], timeout: 10000 });
  assert.equal(result.findings.length, 1);
  assert.equal(result.findings[0].rule, "FUZZ001");
  assert.equal(result.findings[0].severity, "critical");
  assert.equal(result.findings[0].case, "truncated-json");
  assert.equal(result.stoppedEarly, true);
});

test("sloppy fixture reports wrong codes and a leak", async () => {
  const result = await runFuzz({ command: process.execPath, args: [example("sloppy-server.js")], timeout: 10000 });
  const rules = new Set(result.findings.map((finding) => finding.rule));
  assert.ok(rules.has("FUZZ004"), "expected a wrong-code finding");
  assert.ok(rules.has("FUZZ005"), "expected a leak finding");
  assert.ok(!rules.has("FUZZ001"), "sloppy server should not crash");
  assert.equal(result.completed, CASES.length);
});

test("hung fixture times out on the large payload and stops early", async () => {
  const only = CASES.filter((entry) => entry.key === "huge-string");
  const result = await runFuzz({
    command: process.execPath,
    args: [example("hung-server.js")],
    timeout: 5000,
    cases: only,
  });
  assert.equal(result.findings.length, 1);
  assert.equal(result.findings[0].rule, "FUZZ002");
  assert.equal(result.findings[0].case, "huge-string");
  assert.equal(result.completed, 0);
  assert.equal(result.stoppedEarly, true);
});
