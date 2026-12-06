import { parseArgs } from "node:util";

import { CASES, EXPECTED } from "./corpus.js";
import { exitCodeFor, runFuzz, VERSION } from "./run.js";
import { explainRule, renderRules, renderText } from "./report.js";

const HELP = `mcpfuzz ${VERSION} — black-box protocol fuzzer for MCP servers

Usage:
  mcpfuzz run -- <command> [args...]
  mcpfuzz run [options] -- <command> [args...]
  mcpfuzz rules
  mcpfuzz explain <RULE>
  mcpfuzz version

Options:
  --timeout <ms>      Response timeout per case (default 2000)
  --fail-on <level>   low, medium, high, critical, none (default high)
  --cases <a,b>       Run only the named cases
  --json              Print the raw result as JSON
  --quiet             Omit the severity summary

Exit codes: 0 clean, 1 usage error, 2 findings at or above --fail-on.

Examples:
  mcpfuzz run -- node server.js
  mcpfuzz run --timeout 500 -- node examples/hung-server.js
  mcpfuzz run --json -- npx -y @modelcontextprotocol/server-filesystem /tmp
`;

function fail(message) {
  process.stderr.write(`mcpfuzz: ${message}\n`);
  return 1;
}

export async function main(argv = process.argv.slice(2)) {
  const [command, ...rest] = argv;

  if (!command || command === "help" || command === "--help" || command === "-h") {
    process.stdout.write(`${HELP}\n`);
    return 0;
  }
  if (command === "version" || command === "--version") {
    process.stdout.write(`${VERSION}\n`);
    return 0;
  }
  if (command === "rules") {
    process.stdout.write(`${renderRules()}\n`);
    return 0;
  }
  if (command === "explain") {
    const text = explainRule(rest[0]);
    if (!text) return fail(`unknown rule ${rest[0] ?? ""}`.trim());
    process.stdout.write(`${text}\n`);
    return 0;
  }
  if (command !== "run") return fail(`unknown command ${command}`);

  const separator = rest.indexOf("--");
  if (separator < 0) return fail("missing -- before the server command");
  const optionArgs = rest.slice(0, separator);
  const serverCommand = rest.slice(separator + 1);
  if (!serverCommand.length) return fail("missing server command after --");

  let values;
  try {
    ({ values } = parseArgs({
      args: optionArgs,
      options: {
        timeout: { type: "string", default: "2000" },
        "fail-on": { type: "string", default: "high" },
        cases: { type: "string" },
        json: { type: "boolean", default: false },
        quiet: { type: "boolean", default: false },
      },
      strict: true,
      allowPositionals: false,
    }));
  } catch (error) {
    return fail(error.message);
  }

  const timeout = Number(values.timeout);
  if (!Number.isFinite(timeout) || timeout <= 0) return fail("--timeout must be a positive number");
  if (!["low", "medium", "high", "critical", "none"].includes(values["fail-on"])) {
    return fail("--fail-on must be low, medium, high, critical, or none");
  }

  let cases = CASES;
  if (values.cases) {
    const wanted = new Set(values.cases.split(",").map((name) => name.trim()));
    cases = CASES.filter((caseDef) => wanted.has(caseDef.key));
    if (!cases.length) return fail(`no cases matched ${values.cases}`);
  }

  const [binary, ...args] = serverCommand;
  const result = await runFuzz({ command: binary, args, timeout, cases });

  if (values.json) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else {
    process.stdout.write(`${renderText(result, { quiet: values.quiet })}\n`);
  }

  return exitCodeFor(result.findings, values["fail-on"]);
}

export { EXPECTED };
