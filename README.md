# mcpfuzz

Black-box protocol fuzzer for MCP servers.

Static scanners read your source. They cannot tell you what the process does when a client sends a truncated frame, a 256 KB argument, or 300 notifications in a row. `mcpfuzz` launches the server, speaks raw JSON-RPC to it over stdio, and reports crashes, hangs, malformed responses, wrong error codes, and leaked internals.

```bash
git clone https://github.com/M-2000-0/mcpfuzz
cd mcpfuzz
node bin/mcpfuzz.js run -- node examples/robust-server.js
```

The package itself has no dependencies; `npx mcpfuzz` will work once the name is published to npm. Until then, clone and run from source, or link it: `npm link` exposes `mcpfuzz` on your PATH.

Live replay of the three fixture runs: **https://m-2000-0.github.io/mcpfuzz/**

```
mcpfuzz 0.1.0 · sloppy-fixture 1.0.0
13 cases · 13 completed · 3 finding(s)
2 medium · 1 low

MEDIUM FUZZ004  unknown-method — Wrong error code
  expected error -32601, got -32603

LOW FUZZ005  unknown-method — Error leaks internal detail
  error payload exposes a stack trace or filesystem path
```

## Why

MCP servers are often a thin translation layer over something fragile: a CLI, a database, a `JSON.parse` without a `try`, a file path from the environment. Those failure modes only appear at runtime, and a client controls every byte on the other side of the pipe.

The corpus is deliberately small and readable. It covers the message shapes that break naive servers, not every line of the spec.

## Usage

```
mcpfuzz run -- <command> [args...]
mcpfuzz run [options] -- <command> [args...]
mcpfuzz rules
mcpfuzz explain <RULE>
mcpfuzz version
```

Options:

| flag | default | meaning |
| --- | --- | --- |
| `--timeout <ms>` | `2000` | per-message response timeout |
| `--fail-on <level>` | `high` | exit 2 at or above this severity, or `none` |
| `--cases <a,b>` | all | run only the named cases |
| `--json` | off | emit the raw result object |
| `--quiet` | off | omit the severity summary |

Exit codes: `0` clean, `1` usage error, `2` findings at or above `--fail-on`.

The server command runs exactly as written. Nothing is installed and no network calls are made by the tool itself.

`--timeout` bounds how long a single corpus message may take to be answered. The `initialize` handshake gets an extra five seconds of headroom on top of it, so a slow cold start (for example `npx` resolving a package) is not misreported as a hang.

### CI

```yaml
- run: npx mcpfuzz run --timeout 5000 -- node dist/server.js
```

A crash is `FUZZ001` (critical) and fails the default threshold. If the server needs environment variables or a working directory, pass them the same way you would to any process.

## Cases

| case | expected behaviour |
| --- | --- |
| `truncated-json` | `-32700`, never a crash |
| `missing-jsonrpc` | `-32600` |
| `unknown-method` | `-32601` |
| `invalid-id-type` | `-32600` |
| `call-missing-name` | `-32602` |
| `call-name-number` | `-32602` |
| `null-params` | tolerated or rejected cleanly |
| `batch-array` | `-32600`; MCP removed batching |
| `deep-nesting` | rejected by validation, not a stack overflow |
| `huge-string` | a result or a clean error, not a hang |
| `lone-surrogate` | any valid response |
| `duplicate-keys` | any valid response |
| `notification-flood` | 300 notifications, then a probe must still answer |

Responses are matched by request id, so a server that answers `notifications/initialized` (a protocol violation) cannot poison the next case.

## Rules

| id | severity | finding |
| --- | --- | --- |
| `FUZZ001` | critical | server crashed |
| `FUZZ002` | high | server stopped responding |
| `FUZZ003` | medium | malformed or non-envelope response |
| `FUZZ004` | medium | wrong error code, or a result where an error is required |
| `FUZZ005` | low | error payload leaks a stack trace or absolute path |
| `FUZZ006` | high | handshake failed, or the server process could not be started |

`mcpfuzz explain FUZZ002` prints the full description.

## Fixtures

Four servers under `examples/` are deliberately broken in different ways, and the test suite runs against all of them:

```bash
node bin/mcpfuzz.js run -- node examples/robust-server.js   # 0 findings, exit 0
node bin/mcpfuzz.js run -- node examples/sloppy-server.js   # FUZZ004 + FUZZ005, exit 0
node bin/mcpfuzz.js run -- node examples/fragile-server.js  # FUZZ001, exit 2
node bin/mcpfuzz.js run --timeout 800 -- node examples/hung-server.js  # FUZZ002, exit 2
```

The fragile fixture parses stdin without a `try` block:

```js
const message = JSON.parse(line); // no try/catch on purpose
```

That one line is enough to kill the process, and clients can send it.

## What it does not do

- It is not a conformance suite. The official MCP conformance tests check the protocol more broadly; this checks resilience to hostile input.
- It does not authenticate, call real tools, or inspect capabilities. It only sends the corpus and reads what comes back.
- It cannot prove a server is safe. A pass means these thirteen shapes were handled.
- It assumes newline-delimited JSON-RPC over stdio. SSE and HTTP transports are out of scope.

Pair it with [agentvet](https://github.com/M-2000-0/agentvet): agentvet reads the tool surface for dangerous verbs and injection text, mcpfuzz checks how the process behaves when a client misbehaves.

## Development

```bash
npm test          # 31 tests, including four live fixtures
npm run demo      # fuzz the robust fixture
```

Node 20 or later. MIT.
