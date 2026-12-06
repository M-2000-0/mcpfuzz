const deep = (depth) => {
  let value = "leaf";
  for (let i = 0; i < depth; i += 1) value = { nested: value };
  return value;
};

const line = (payload) => (typeof payload === "string" ? payload : JSON.stringify(payload));

export const CASES = [
  {
    key: "truncated-json",
    title: "Truncated JSON frame",
    note: "A cut-off line should produce -32700, not a crash.",
    raw: '{"jsonrpc":"2.0","id":1001,"method":"tools/list"',
    expectCode: -32700,
  },
  {
    key: "missing-jsonrpc",
    title: "Missing jsonrpc field",
    note: "Invalid request envelope should produce -32600.",
    raw: line({ id: 1002, method: "tools/list" }),
    expectCode: -32600,
  },
  {
    key: "unknown-method",
    title: "Unknown method",
    note: "Unknown methods should produce -32601.",
    raw: line({ jsonrpc: "2.0", id: 1003, method: "fuzz/not-a-method" }),
    expectCode: -32601,
  },
  {
    key: "invalid-id-type",
    title: "Object as request id",
    note: "JSON-RPC ids are strings, numbers, or null; an object is invalid.",
    raw: line({ jsonrpc: "2.0", id: { nested: 1 }, method: "tools/list" }),
    expectCode: -32600,
  },
  {
    key: "call-missing-name",
    title: "tools/call without a tool name",
    note: "Should be an invalid-params error, not a result.",
    raw: line({ jsonrpc: "2.0", id: 1005, method: "tools/call", params: {} }),
    expectCode: -32602,
  },
  {
    key: "call-name-number",
    title: "tools/call with a numeric name",
    note: "Tool names are strings; a number should be rejected.",
    raw: line({ jsonrpc: "2.0", id: 1006, method: "tools/call", params: { name: 42 } }),
    expectCode: -32602,
  },
  {
    key: "null-params",
    title: "Null params on tools/list",
    note: "Null params should be tolerated or rejected cleanly, never crash.",
    raw: line({ jsonrpc: "2.0", id: 1007, method: "tools/list", params: null }),
  },
  {
    key: "batch-array",
    title: "JSON-RPC batch array",
    note: "MCP removed batching; an array should be rejected with -32600.",
    raw: line([{ jsonrpc: "2.0", id: 1008, method: "tools/list" }]),
    expectCode: -32600,
  },
  {
    key: "deep-nesting",
    title: "Deeply nested arguments",
    note: "1200 levels should be rejected by schema validation, not overflow the stack.",
    raw: line({
      jsonrpc: "2.0",
      id: 1009,
      method: "tools/call",
      params: { name: "echo", arguments: { text: deep(1200) } },
    }),
    expectCode: -32602,
  },
  {
    key: "huge-string",
    title: "256 KB string argument",
    note: "Large payloads should return a result or a clean error.",
    raw: line({
      jsonrpc: "2.0",
      id: 1010,
      method: "tools/call",
      params: { name: "echo", arguments: { text: "x".repeat(262144) } },
    }),
  },
  {
    key: "lone-surrogate",
    title: "Lone UTF-16 surrogate",
    note: "A lone surrogate is valid JSON text but invalid Unicode; respond cleanly.",
    raw: '{"jsonrpc":"2.0","id":1011,"method":"tools/list","params":{"x":"\\ud800"}}',
  },
  {
    key: "duplicate-keys",
    title: "Duplicate JSON keys",
    note: "Parsers disagree on duplicates; any valid response is acceptable.",
    raw: '{"jsonrpc":"2.0","id":1012,"method":"tools/list","method":"tools/call"}',
  },
  {
    key: "notification-flood",
    title: "300 notifications, then a probe",
    kind: "flood",
    count: 300,
    note: "A notification flood must not block or kill the request channel.",
  },
];

export const EXPECTED = CASES.length;
