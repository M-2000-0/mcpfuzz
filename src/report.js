import { RULES, severityRank } from "./run.js";

const ORDER = ["critical", "high", "medium", "low"];

export function summarize(findings) {
  const counts = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const finding of findings) counts[finding.severity] += 1;
  return counts;
}

export function renderText(result, { quiet = false } = {}) {
  const lines = [];
  const name = result.target.serverInfo?.name ?? result.target.command;
  const version = result.target.serverInfo?.version;
  lines.push(`mcpfuzz ${result.version} · ${name}${version ? ` ${version}` : ""}`);
  lines.push(
    `${result.cases} cases · ${result.completed} completed · ${result.findings.length} finding(s)` +
      (result.stoppedEarly ? " · stopped early" : "")
  );

  if (!result.findings.length) {
    lines.push("");
    lines.push("No findings.");
    return lines.join("\n");
  }

  if (!quiet) {
    const counts = summarize(result.findings);
    lines.push(
      ORDER.filter((level) => counts[level]).map((level) => `${counts[level]} ${level}`).join(" · ")
    );
  }

  lines.push("");
  for (const finding of result.findings) {
    lines.push(
      `${finding.severity.toUpperCase()} ${finding.rule}  ${finding.case} — ${RULES[finding.rule].title}`
    );
    lines.push(`  ${finding.message}`);
    if (finding.evidence) {
      for (const evidenceLine of finding.evidence.split(/\r?\n/)) {
        lines.push(`  > ${evidenceLine}`);
      }
    }
    lines.push("");
  }

  return lines.join("\n").trimEnd();
}

export function renderRules() {
  const lines = ["mcpfuzz rules", ""];
  for (const [id, rule] of Object.entries(RULES)) {
    lines.push(`${id}  ${rule.severity.padEnd(8)}  ${rule.title}`);
  }
  return lines.join("\n");
}

export function explainRule(id) {
  const rule = RULES[id];
  if (!rule) return null;
  const meaning = {
    FUZZ001:
      "The server process exited while handling a malformed or edge-case message. A remote client can kill the process by sending the same input.",
    FUZZ002:
      "The server accepted a message but never answered within the timeout. Either the request channel is blocked or the case triggered an infinite loop.",
    FUZZ003:
      "A response was not a valid JSON-RPC 2.0 envelope, or it was not valid JSON at all. Clients cannot match or trust it.",
    FUZZ004:
      "The response used a different error code than the protocol requires for this case, or returned a result where an error was expected.",
    FUZZ005:
      "An error payload contains a stack trace, a dependency path, or a home-directory path. That is information disclosure.",
    FUZZ006:
      "The initialize exchange failed before fuzzing started. Check the command, the transport, and the server logs.",
  }[id];
  return `${id}  ${rule.severity}  ${rule.title}\n${meaning}`;
}

export { severityRank };
