import type { AcpNetwork } from "./types";

export function createNetworkMonitor(report: (status?: AcpNetwork) => void) {
  let current: AcpNetwork | undefined;
  let buffer = "";
  let started = 0;
  let slow: ReturnType<typeof setTimeout> | undefined;
  function resetTimer() {
    if (slow) clearTimeout(slow);
    slow = undefined;
  }
  function change(next?: AcpNetwork) {
    current = next;
    report(next);
  }
  function line(text: string) {
    const match = /^QNET (start|headers|error|ok) (\d{1,3})$/.exec(text.trim());
    if (!match) return;
    const [, event, value] = match;
    resetTimer();
    if (event === "start") {
      started = Date.now();
      if (current?.phase === "waiting") {
        change({ ...current, phase: "retry", retries: current.retries + 1, since: started });
      } else {
        slow = setTimeout(() => change({phase:"pending",code:0,retries:0,since:started}), 12000);
      }
    } else if (event === "headers") {
      if (current?.phase === "pending") change();
    } else if (event === "error") {
      change({ phase: "waiting", code: Number(value), elapsed:started ? Date.now()-started : undefined, retries: current?.retries ?? 0, since: Date.now() });
    } else if (event === "ok" && current) {
      change();
    }
  }
  return {
    data(chunk: Buffer) {
      const rows = (buffer + chunk.toString("utf8")).split("\n");
      const partial = rows.pop() || "";
      buffer = partial.length < 100 ? partial : "";
      for (const row of rows) line(row);
    },
    finish(cancelled = false, error?: string) {
      resetTimer();
      if (!error && current?.phase==="pending") change();
      if (cancelled) { if (current) change(); return; }
      const code = Number(error?.match(/\b(4\d\d|5\d\d)\b/)?.[1] ?? 0);
      if (current || code || (error && /timeout|timed out|connection|network|fetch failed|ECONN/i.test(error))) {
        change({phase:"failed", code:current?.code || code, elapsed:current?.elapsed, retries:current?.retries ?? 0, since:Date.now()});
      }
      return current;
    }
  };
}
