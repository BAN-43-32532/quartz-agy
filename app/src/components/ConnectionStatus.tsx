"use client";

import type { AcpNetwork } from "@/lib/acp/types";
import { AlertCircle, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";

const labels: Record<number,string> = {
  400:"Bad request", 401:"Unauthorized", 403:"Forbidden", 408:"Request timeout",
  413:"Request too large", 429:"Rate limit", 500:"Server error", 502:"Bad Gateway",
  503:"Service unavailable", 504:"Gateway timeout", 524:"Upstream timeout",
};

export function ConnectionStatus({ state }: {state?: AcpNetwork}) {
  const [,tick] = useState(0);
  useEffect(() => {
    if (!state || state.phase === "failed") return;
    const timer = setInterval(() => tick(n => n + 1), 1000);
    return () => clearInterval(timer);
  }, [state]);
  if (!state) return null;
  const pending = state.phase === "pending";
  const failed = state.phase === "failed";
  const reason = state.code ? [state.code, labels[state.code]].filter(Boolean).join(" ") : "Connection lost";
  const stage = failed ? "Request failed" : state.phase === "retry" ? "Retry " + state.retries : "Waiting for AGY";
  return <div className="mx-auto w-full max-w-[760px] px-4">
    <div className={"flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border px-3 py-2 text-xs " +
      (failed ? "border-red-500/25 bg-red-500/[0.05]" : "border-amber-500/25 bg-amber-500/[0.06]")}>
      {failed ? <AlertCircle className="h-3.5 w-3.5 text-red-500"/> : <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-500"/>}
      <span role={failed ? "alert":"status"} className="font-medium">{pending ? "Waiting for provider" : stage+" · "+reason}</span>
      {state.phase!=="retry" && state.retries>0 && <span className="opacity-65">{state.retries} {state.retries === 1 ? "retry":"retries"}</span>}
      {failed && state.elapsed != null && state.elapsed>=1000 && <span className="opacity-65">{Math.round(state.elapsed/1000)}s</span>}
      {!failed && <span className="ml-auto tabular-nums opacity-65">{Math.max(0,Math.floor((Date.now()-state.since)/1000))}s</span>}
      {failed && [401,403].includes(state.code) && <button type="button" className="ml-auto cursor-pointer underline" onClick={()=>window.dispatchEvent(new Event("q-key"))}>API key</button>}
    </div>
  </div>;
}
