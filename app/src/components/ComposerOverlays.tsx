"use client";

import type { AcpBackgroundTask, AcpPlanEntry, PendingPermissionRequest } from "@/lib/acp/types";
import { Check, ChevronRight, Loader2, ShieldAlert, X } from "lucide-react";
import { useEffect, useState } from "react";

function formatElapsed(startedAt: number, now: number): string {
  const sec = Math.max(0, Math.floor((now - startedAt) / 1000));
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${min}m ${rem}s`;
}

export function BackgroundTasksStrip({ tasks }: { tasks: AcpBackgroundTask[] }) {
  const [now, setNow] = useState(() => Date.now());
  const [dismissed, setDismissed] = useState("");
  const live = tasks.filter((task) => !task.endedAt).length;
  const key = tasks.map((t) => t.id + t.startedAt).join(",");
  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [live]);
  if (!tasks.length || (!live && dismissed === key)) return null;
  return (
    <div className="mx-auto w-full max-w-[760px] px-4">
      <div className={"rounded-xl border px-3 py-2 text-xs " + (live ? "border-amber-500/25 bg-amber-500/[0.06]" : "border-black/10 dark:border-white/10")}>
        <div className="flex items-center gap-1.5 font-medium opacity-85">
          {live > 0 && <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-500" aria-hidden="true" />}
          <span role="status">{live ? "Active tasks" : "Recent tasks"}</span>
          <span className="tabular-nums opacity-60">{live || tasks.length}</span>
          {!live && (
            <button type="button" aria-label="Dismiss task details" className="ml-auto cursor-pointer opacity-60 hover:opacity-100" onClick={() => setDismissed(key)}>
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <div className="mt-1 max-h-[26dvh] overflow-y-auto">
          {tasks.map((task) => (
            <details key={task.id + task.startedAt} className="group py-0.5 [overflow-wrap:anywhere]">
              <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-md px-1 py-1 hover:bg-black/5 dark:hover:bg-white/5">
                <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60 group-open:rotate-90" />
                <span className="min-w-0 flex-1">{task.label}</span>
                <span className={task.status === "Failed" ? "text-red-500" : "opacity-70"}>{task.status}</span>
                <span className="shrink-0 tabular-nums opacity-60">{formatElapsed(task.startedAt, task.endedAt ?? now)}</span>
              </summary>
              <div className="ml-6 space-y-1.5 py-1 text-[11px]">
                <div className="flex flex-wrap gap-x-3 opacity-70">
                  <span>Started {new Date(task.startedAt).toLocaleTimeString()}</span>
                  <span>{task.endedAt ? "Ended " + new Date(task.endedAt).toLocaleTimeString() : "Last update " + formatElapsed(task.updatedAt, now) + " ago"}</span>
                  <span>{task.name} · {task.taskId || task.id}</span>
                </div>
                {task.command && task.command !== task.label && <pre className="whitespace-pre-wrap rounded-md bg-black/5 p-2 dark:bg-white/5">{task.command}</pre>}
                {task.output ? <pre className="whitespace-pre-wrap opacity-85">{task.output}</pre> :
                  <span className="opacity-60">{task.endedAt ? "No result received" : "Waiting for output"}</span>}
              </div>
            </details>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Renders the live ACP execution plan progress strip above the composer. */
export function PlanProgressStrip({ planEntries }: { planEntries: AcpPlanEntry[] }) {
  if (planEntries.length === 0) return null;

  return (
    <div className="mx-auto w-full max-w-[760px] px-4">
      <div className="rounded-xl border border-black/10 dark:border-white/10 bg-black/[0.03] dark:bg-white/[0.04] px-3 py-2 text-xs">
        <div className="mb-1 flex items-center justify-between font-medium opacity-80">
          <span>Execution Plan</span>
          <span>
            {planEntries.filter((p) => p.status === "completed").length}/{planEntries.length}
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {planEntries.map((entry, idx) => (
            <span
              key={`${entry.content}-${idx}`}
              className="inline-flex items-center gap-1 rounded-md border border-black/10 dark:border-white/10 px-2 py-0.5"
            >
              <span
                aria-hidden="true"
                className={
                  entry.status === "completed"
                    ? "text-emerald-500"
                    : entry.status === "in_progress"
                      ? "text-amber-500 motion-safe:animate-pulse"
                      : "opacity-50"
                }
              >
                {entry.status === "completed"
                  ? "✓"
                  : entry.status === "in_progress"
                    ? "●"
                    : "○"}
              </span>
              <span className="max-w-[240px] truncate">{entry.content}</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Renders pending ACP tool permission approval cards above the composer. */
export function PendingPermissionsBanner({
  pendingPermissions,
  resolvingPermId,
  onDecision,
}: {
  pendingPermissions: PendingPermissionRequest[];
  resolvingPermId: string | null;
  onDecision: (perm: PendingPermissionRequest, optionId: string | null) => void;
}) {
  if (pendingPermissions.length === 0) return null;

  return (
    <>
      {pendingPermissions.map((perm) => (
        <div key={perm.requestId} className="mx-auto w-full max-w-[760px] px-4">
          <div
            role="region"
            aria-label="Tool Permission Request"
            className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-sm shadow-sm"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2 min-w-0">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="font-semibold">
                    Permission Required:{" "}
                    {perm.toolCall.name ?? perm.toolCall.title ?? "Tool Action"}
                  </div>
                  {perm.toolCall.title && (
                    <div className="max-h-28 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] text-xs opacity-80 font-mono">
                      {perm.toolCall.title}
                    </div>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {perm.options.map((opt) => {
                  const isReject = opt.kind.startsWith("reject");
                  return (
                    <button
                      key={opt.optionId}
                      type="button"
                      disabled={resolvingPermId === perm.requestId}
                      onClick={() => onDecision(perm, opt.optionId)}
                      className={
                        isReject
                          ? "inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 py-1 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40 cursor-pointer disabled:opacity-50"
                          : "inline-flex min-h-[30px] items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50 cursor-pointer disabled:opacity-50"
                      }
                    >
                      {isReject ? <X className="h-3.5 w-3.5" /> : <Check className="h-3.5 w-3.5" />}
                      {opt.name}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      ))}
    </>
  );
}
