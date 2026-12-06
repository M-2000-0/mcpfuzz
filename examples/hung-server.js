import { createInterface } from "node:readline";

// Answers cleanly until it is handed a 256 KB payload, then spins forever.
// The interval keeps the process alive while the event loop is free.
const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);
const error = (id, code, message) => send({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

const reader = createInterface({ input: process.stdin, crlfDelay: Infinity });

reader.on("line", (line) => {
  if (!line.trim()) return;

  let message;
  try {
    message = JSON.parse(line);
  } catch {
    error(null, -32700, "Parse error");
    return;
  }

  if (Array.isArray(message)) {
    error(null, -32600, "Batch requests are not supported");
    return;
  }
  if (!message || typeof message !== "object" || message.jsonrpc !== "2.0") {
    error(null, -32600, "Invalid request");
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
        serverInfo: { name: "hung-fixture", version: "1.0.0" },
      },
    });
    return;
  }
  if (method === "tools/list") {
    send({ jsonrpc: "2.0", id, result: { tools: [] } });
    return;
  }
  if (method === "tools/call") {
    const text = params?.arguments?.text;
    if (typeof text === "string" && text.length > 200_000) {
      // Simulated quadratic scan: never returns, never yields.
      for (;;) {
        // spin
      }
    }
    send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: String(text ?? "") }] } });
    return;
  }

  error(id, -32601, `Method not found: ${String(method)}`);
});

setInterval(() => {}, 1000);
process.stdin.on("end", () => process.exit(0));
