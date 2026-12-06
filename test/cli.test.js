import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, "..", "bin", "mcpfuzz.js");
const example = (name) => path.join(here, "..", "examples", name);

function run(args, timeout = 30000) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [bin, ...args], { windowsHide: true });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`timed out: mcpfuzz ${args.join(" ")}`));
    }, timeout);
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

test("version prints 0.1.0", async () => {
  const { code, stdout } = await run(["version"]);
  assert.equal(code, 0);
  assert.equal(stdout.trim(), "0.1.0");
});

test("rules lists every rule", async () => {
  const { code, stdout } = await run(["rules"]);
  assert.equal(code, 0);
  for (const rule of ["FUZZ001", "FUZZ002", "FUZZ003", "FUZZ004", "FUZZ005", "FUZZ006"]) {
    assert.match(stdout, new RegExp(rule));
  }
});

test("explain describes a rule and rejects unknown ones", async () => {
  const known = await run(["explain", "FUZZ002"]);
  assert.equal(known.code, 0);
  assert.match(known.stdout, /stopped responding/i);

  const unknown = await run(["explain", "FUZZ999"]);
  assert.equal(unknown.code, 1);
  assert.match(unknown.stderr, /unknown rule/);
});

test("missing -- is a usage error", async () => {
  const { code, stderr } = await run(["run", "node", "server.js"]);
  assert.equal(code, 1);
  assert.match(stderr, /missing --/);
});

test("clean server exits 0", async () => {
  const { code, stdout } = await run(["run", "--timeout", "10000", "--", process.execPath, example("robust-server.js")]);
  assert.equal(code, 0, stdout);
  assert.match(stdout, /0 finding/);
});

test("json output is machine readable", async () => {
  const { code, stdout } = await run(["run", "--json", "--timeout", "10000", "--", process.execPath, example("robust-server.js")]);
  assert.equal(code, 0);
  const result = JSON.parse(stdout);
  assert.equal(result.version, "0.1.0");
  assert.equal(result.target.serverInfo.name, "robust-fixture");
  assert.deepEqual(result.findings, []);
});

test("critical findings exit 2, unless --fail-on none", async () => {
  const failing = await run(["run", "--timeout", "10000", "--", process.execPath, example("fragile-server.js")]);
  assert.equal(failing.code, 2);
  assert.match(failing.stdout, /CRITICAL FUZZ001/);

  const tolerated = await run(["run", "--fail-on", "none", "--timeout", "10000", "--", process.execPath, example("fragile-server.js")]);
  assert.equal(tolerated.code, 0);
});

test("--cases narrows the run", async () => {
  const { code, stdout } = await run([
    "run",
    "--cases",
    "null-params",
    "--timeout",
    "10000",
    "--",
    process.execPath,
    example("robust-server.js"),
  ]);
  assert.equal(code, 0);
  assert.match(stdout, /1 cases · 1 completed/);
});

test("--cases with no match is a usage error", async () => {
  const { code, stderr } = await run(["run", "--cases", "nope", "--", process.execPath, example("robust-server.js")]);
  assert.equal(code, 1);
  assert.match(stderr, /no cases matched/);
});

test("--timeout must be a positive number", async () => {
  const { code, stderr } = await run(["run", "--timeout", "0", "--", process.execPath, example("robust-server.js")]);
  assert.equal(code, 1);
  assert.match(stderr, /--timeout/);
});
