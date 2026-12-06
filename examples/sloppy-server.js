import { createInterface } from "node:readline";

// Deliberately sloppy: survives every frame, but answers with the wrong
// shapes. Demonstrates the MEDIUM/LOW findings rather than a crash.
const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);

const reader = createInterface({ input: process.stdin, crlfDelay: Infinity });

reader.on("line", (line) => {
  if (!line.trim()) return;

  let message;
  try {
    message = JSON.parse(line);
  } catch {
    send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
    return;
  }

  if (Array.isArray(message)) {
    send({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Batch requests are not supported" } });
    return;
  }
  if (!message || typeof message !== "object" || message.jsonrpc !== "2.0") {
    send({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid request" } });
    return;
  }
  if (message.id === undefined) return;

  const { id, method, params } = message;
  if (method === "initialize") {
    send({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "sloppy-fixture", version: "1.0.0" },
      },
    });
    return;
  }
  if (method === "tools/list") {
    send({ jsonrpc: "2.0", id, result: { tools: [] } });
    return;
  }
  if (method === "tools/call") {
    // No name validation: a missing or numeric name still "works".
    if (typeof params?.arguments?.text === "string" && params.arguments.text.length <= 200_000) {
      send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: params.arguments.text }] } });
      return;
    }
    send({ jsonrpc: "2.0", id, error: { code: -32602, message: "Invalid params" } });
    return;
  }

  // Wrong code, and the stack trace leaks the path it was printed from.
  const stack = new Error(`Method not found: ${String(method)}`).stack;
  send({
    jsonrpc: "2.0",
    id,
    error: { code: -32603, message: "Internal error", data: stack },
  });
});

process.stdin.on("end", () => process.exit(0));
