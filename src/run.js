import { CASES } from "./corpus.js";
import { StdioTransport, TimeoutError, ExitError } from "./transport.js";

export const VERSION = "0.1.0";

const SEVERITY = { low: 0, medium: 1, high: 2, critical: 3 };

const RULES = {
  FUZZ001: { severity: "critical", title: "Server crashed" },
  FUZZ002: { severity: "high", title: "Server stopped responding" },
  FUZZ003: { severity: "medium", title: "Malformed JSON-RPC response" },
  FUZZ004: { severity: "medium", title: "Wrong error code" },
  FUZZ005: { severity: "low", title: "Error leaks internal detail" },
  FUZZ006: { severity: "high", title: "Handshake failed" },
};

const LEAK_PATTERNS = [/node_modules/, /\n\s+at\s/, /\/Users\/[^/]+\//, /[A-Z]:\\Users\\/];

const severityRank = (severity) => SEVERITY[severity] ?? 0;

const withSeverity = (findings) =>
  findings.map((finding) => ({
    severity: RULES[finding.rule].severity,
    ...finding,
  }));

function stderrTail(transport) {
  const text = transport.stderr.trim();
  if (!text) return null;
  return text.split(/\r?\n/).slice(-3).join("\n");
}

function isValidEnvelope(message) {
  if (!message || typeof message !== "object" || Array.isArray(message)) return false;
  if (message.jsonrpc !== "2.0") return false;
  return "result" in message || "error" in message;
}

function classify(caseDef, response, transport) {
  const findings = [];
  const base = { case: caseDef.key, title: caseDef.title };

  if (!response) {
    findings.push({ ...base, rule: "FUZZ003", message: "empty response" });
    return withSeverity(findings);
  }

  if (!isValidEnvelope(response)) {
    findings.push({
      ...base,
      rule: "FUZZ003",
      message: "response is not a JSON-RPC 2.0 envelope",
      evidence: JSON.stringify(response).slice(0, 200),
    });
    return withSeverity(findings);
  }

  if (caseDef.expectCode !== undefined) {
    if (!response.error) {
      findings.push({
        ...base,
        rule: "FUZZ004",
        message: `expected error ${caseDef.expectCode}, got a result`,
        evidence: JSON.stringify(response.result).slice(0, 200),
      });
    } else if (response.error.code !== caseDef.expectCode) {
      findings.push({
        ...base,
        rule: "FUZZ004",
        message: `expected error ${caseDef.expectCode}, got ${response.error.code}`,
        evidence: response.error.message?.slice(0, 200) ?? null,
      });
    }
  }

  if (response.error) {
    const serialized = JSON.stringify(response.error);
    // JSON.stringify escapes newlines, so inspect the unescaped strings too.
    const haystacks = [serialized];
    if (typeof response.error.message === "string") haystacks.push(response.error.message);
    if (typeof response.error.data === "string") haystacks.push(response.error.data);
    if (LEAK_PATTERNS.some((pattern) => haystacks.some((text) => pattern.test(text)))) {
      findings.push({
        ...base,
        rule: "FUZZ005",
        message: "error payload exposes a stack trace or filesystem path",
        evidence: serialized.slice(0, 200),
      });
    }
  }

  void transport;
  return withSeverity(findings);
}

export async function runFuzz({
  command,
  args = [],
  timeout = 2000,
  cases = CASES,
  onProgress = () => {},
} = {}) {
  const findings = [];
  const transport = new StdioTransport(command, args);
  let serverInfo = null;
  let completed = 0;
  let stoppedEarly = false;

  const add = (rule, extra) => {
    findings.push({ rule, severity: RULES[rule].severity, ...extra });
  };

  transport.start();

  try {
    const init = await transport.handshake(timeout);
    serverInfo = init.serverInfo ?? null;
    onProgress({ stage: "handshake", serverInfo });
  } catch (error) {
    if (error instanceof ExitError) {
      add("FUZZ001", {
        case: "initialize",
        title: "Server crashed during initialize",
        message: error.message,
        evidence: stderrTail(transport),
      });
    } else if (error instanceof TimeoutError) {
      add("FUZZ002", {
        case: "initialize",
        title: "Server did not answer initialize",
        message: error.message,
      });
    } else {
      add("FUZZ006", {
        case: "initialize",
        title: "Handshake failed",
        message: error.message,
      });
    }
    transport.stop();
    return {
      version: VERSION,
      target: { command, args, serverInfo },
      cases: cases.length,
      completed: 0,
      findings,
      stoppedEarly: true,
    };
  }

  for (const caseDef of cases) {
    if (transport.exitInfo) {
      stoppedEarly = true;
      break;
    }
    onProgress({ stage: "case", case: caseDef.key });

    try {
      let response;
      if (caseDef.kind === "flood") {
        for (let i = 0; i < caseDef.count; i += 1) {
          transport.notify({
            jsonrpc: "2.0",
            method: "notifications/message",
            params: { level: "info", data: `flood ${i}` },
          });
        }
        response = await transport.request(
          { jsonrpc: "2.0", id: 2000, method: "tools/list" },
          timeout
        );
      } else {
        response = await transport.requestRaw(caseDef.raw, timeout);
      }
      findings.push(...classify(caseDef, response, transport));
      completed += 1;
    } catch (error) {
      if (error instanceof ExitError) {
        add("FUZZ001", {
          case: caseDef.key,
          title: caseDef.title,
          message: error.message,
          evidence: stderrTail(transport),
        });
        stoppedEarly = true;
        break;
      }
      if (error instanceof TimeoutError) {
        add("FUZZ002", {
          case: caseDef.key,
          title: caseDef.title,
          message: error.message,
        });
        stoppedEarly = true;
        break;
      }
      add("FUZZ006", {
        case: caseDef.key,
        title: caseDef.title,
        message: error.message,
      });
    }
  }

  transport.stop();
  return {
    version: VERSION,
    target: { command, args, serverInfo },
    cases: cases.length,
    completed,
    findings,
    stoppedEarly,
  };
}

export function exitCodeFor(findings, failOn = "high") {
  if (failOn === "none") return 0;
  const threshold = severityRank(failOn);
  return findings.some((finding) => severityRank(finding.severity) >= threshold) ? 2 : 0;
}

export { RULES, SEVERITY, severityRank, classify };
