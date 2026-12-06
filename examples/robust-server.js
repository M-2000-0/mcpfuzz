import { createInterface } from "node:readline";

const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);
const error = (id, code, message) => send({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

const tools = [
  {
    name: "echo",
    description: "Echo a string back.",
    inputSchema: {
      type: "object",
      properties: { text: { type: "string" } },
      required: ["text"],
    },
  },
];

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
  if (!message || typeof message !== "object") {
    error(null, -32600, "Invalid request");
    return;
  }
  if (message.jsonrpc !== "2.0") {
    error(null, -32600, "Invalid request");
    return;
  }
  if (message.id !== undefined && message.id !== null) {
    if (typeof message.id !== "string" && typeof message.id !== "number") {
      error(null, -32600, "Invalid request id");
      return;
    }
  }

  const isNotification = message.id === undefined;
  if (isNotification) return;

  const { id, method, params } = message;
  if (method === "initialize") {
    send({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "robust-fixture", version: "1.0.0" },
      },
    });
    return;
  }
  if (method === "ping") {
    send({ jsonrpc: "2.0", id, result: {} });
    return;
  }
  if (method === "tools/list") {
    send({ jsonrpc: "2.0", id, result: { tools } });
    return;
  }
  if (method === "tools/call") {
    if (!params || typeof params !== "object" || typeof params.name !== "string") {
      error(id, -32602, "Invalid params: name is required");
      return;
    }
    if (params.name !== "echo") {
      error(id, -32602, `Unknown tool: ${params.name}`);
      return;
    }
    const text = params.arguments?.text;
    if (typeof text !== "string") {
      error(id, -32602, "Invalid params: text must be a string");
      return;
    }
    send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text }] } });
    return;
  }

  error(id, -32601, `Method not found: ${String(method)}`);
});

process.stdin.on("end", () => process.exit(0));
