import { createInterface } from "node:readline";

// Deliberately fragile: a single malformed line takes the process down.
const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);

const reader = createInterface({ input: process.stdin, crlfDelay: Infinity });

reader.on("line", (line) => {
  if (!line.trim()) return;

  const message = JSON.parse(line); // no try/catch on purpose

  if (message.method === "initialize") {
    send({
      jsonrpc: "2.0",
      id: message.id,
      result: {
        protocolVersion: "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "fragile-fixture", version: "1.0.0" },
      },
    });
    return;
  }

  // Everything else "succeeds", including requests that should be errors.
  send({ jsonrpc: "2.0", id: message.id, result: { ok: true } });
});

process.stdin.on("end", () => process.exit(0));
