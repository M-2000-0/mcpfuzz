import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

export class TimeoutError extends Error {
  constructor(id, ms) {
    super(`no response to ${/^\d+$/.test(String(id)) ? `id ${id}` : id} within ${ms}ms`);
    this.name = "TimeoutError";
    this.id = id;
    this.timeout = ms;
  }
}

export class ExitError extends Error {
  constructor(info) {
    super(`server exited (code ${info.code}, signal ${info.signal ?? "none"})`);
    this.name = "ExitError";
    this.exit = info;
  }
}

export class StdioTransport {
  constructor(command, args = [], options = {}) {
    this.command = command;
    this.args = args;
    this.maxStderr = options.maxStderr ?? 8192;
    this.child = null;
    this.exitInfo = null;
    this.stderr = "";
    this.unsolicited = [];
    this.stale = [];
    this.pending = new Map();
    this.lineWaiters = [];
  }

  start() {
    if (this.child) throw new Error("transport already started");
    this.child = spawn(this.command, this.args, {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });

    this.child.stderr.on("data", (chunk) => {
      if (this.stderr.length < this.maxStderr) {
        this.stderr += chunk.toString("utf8");
      }
    });

    const reader = createInterface({ input: this.child.stdout, crlfDelay: Infinity });
    reader.on("line", (text) => this.#onLine(text));

    this.child.on("exit", (code, signal) => {
      this.exitInfo = { code, signal };
      for (const [id, waiter] of this.pending) {
        clearTimeout(waiter.timer);
        waiter.reject(new ExitError(this.exitInfo));
        this.pending.delete(id);
      }
      for (const waiter of this.lineWaiters.splice(0)) {
        clearTimeout(waiter.timer);
        waiter.reject(new ExitError(this.exitInfo));
      }
    });

    this.child.on("error", (error) => {
      this.exitInfo = { code: null, signal: null, error: error.message };
      for (const [id, waiter] of this.pending) {
        clearTimeout(waiter.timer);
        waiter.reject(new ExitError(this.exitInfo));
        this.pending.delete(id);
      }
      for (const waiter of this.lineWaiters.splice(0)) {
        clearTimeout(waiter.timer);
        waiter.reject(new ExitError(this.exitInfo));
      }
    });
  }

  #onLine(text) {
    if (!text.trim()) return;
    let message;
    try {
      message = JSON.parse(text);
    } catch {
      this.unsolicited.push({ raw: text, parseError: true });
      return;
    }
    if (message && typeof message === "object" && "id" in message) {
      const waiter = this.pending.get(message.id);
      if (waiter) {
        clearTimeout(waiter.timer);
        this.pending.delete(message.id);
        waiter.resolve(message);
        return;
      }
    }
    const next = this.lineWaiters.findIndex((waiter) => waiter.accept(message));
    if (next >= 0) {
      const [waiter] = this.lineWaiters.splice(next, 1);
      clearTimeout(waiter.timer);
      waiter.resolve(message);
      return;
    }
    if (this.unsolicited.length < 100) this.unsolicited.push(message);
  }

  send(payload) {
    const text = typeof payload === "string" ? payload : JSON.stringify(payload);
    this.child.stdin.write(`${text}\n`);
  }

  notify(payload) {
    this.send(payload);
  }

  request(payload, timeout) {
    if (this.exitInfo) return Promise.reject(new ExitError(this.exitInfo));
    const id = payload.id;
    const existing = this.unsolicited.findIndex(
      (message) => message && typeof message === "object" && message.id === id
    );
    if (existing >= 0) {
      const [message] = this.unsolicited.splice(existing, 1);
      return Promise.resolve(message);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new TimeoutError(id, timeout));
      }, timeout);
      this.pending.set(id, { resolve, reject, timer });
      this.send(payload);
    });
  }

  nextMessage(timeout, id = "request", accept = () => true) {
    if (this.exitInfo) return Promise.reject(new ExitError(this.exitInfo));
    if (this.unsolicited.length) return Promise.resolve(this.unsolicited.shift());
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const index = this.lineWaiters.indexOf(waiter);
        if (index >= 0) this.lineWaiters.splice(index, 1);
        reject(new TimeoutError(id, timeout));
      }, timeout);
      const waiter = { resolve, reject, timer, accept };
      this.lineWaiters.push(waiter);
    });
  }

  drain() {
    const drained = this.unsolicited.splice(0);
    if (drained.length) this.stale.push(...drained);
    return drained.length;
  }

  requestRaw(text, timeout) {
    if (this.exitInfo) return Promise.reject(new ExitError(this.exitInfo));
    // Anything already queued predates this request (for example a server
    // answering the initialized notification), so it cannot be the reply.
    this.drain();
    const match = /"id"\s*:\s*(\d+)\s*[,}]/.exec(text);
    const expected = match ? Number(match[1]) : undefined;
    const accept = (message) => {
      if (!message || typeof message !== "object" || Array.isArray(message)) return true;
      if (expected === undefined) return true;
      if (message.id === expected) return true;
      // Parse-level failures are allowed to answer with a null id.
      return Boolean(message.error) && message.id == null;
    };
    const promise = this.nextMessage(
      timeout,
      expected === undefined ? "request" : String(expected),
      accept
    );
    this.send(text);
    return promise;
  }

  async handshake(timeout) {
    const response = await this.request(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "mcpfuzz", version: "0.1.0" },
        },
      },
      timeout
    );
    if (!response || typeof response !== "object" || response.error) {
      throw new Error(`initialize failed: ${JSON.stringify(response)}`);
    }
    const result = response.result;
    if (!result || typeof result !== "object" || !result.serverInfo) {
      throw new Error("initialize response has no serverInfo");
    }
    this.notify({ jsonrpc: "2.0", method: "notifications/initialized" });
    return result;
  }

  stop() {
    if (!this.child) return;
    try {
      this.child.stdin.end();
    } catch {
      // already closed
    }
    if (!this.exitInfo) {
      const child = this.child;
      const timer = setTimeout(() => {
        if (!child.killed) child.kill();
      }, 200);
      timer.unref?.();
    }
  }
}
