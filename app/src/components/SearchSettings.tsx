"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useState } from "react";

type SearchConfig = { address: string; model: string; level: string };
const levels: Record<string, string[]> = {
  "gemini-4-hydrogen": ["low", "medium", "high", "xhigh"],
  "gemini-4-neon": ["low", "high"],
  "gemini-helium": ["minimal", "low", "medium", "high", "xhigh"],
  custom: ["minimal", "low", "medium", "high", "xhigh"],
};
const levelLabel: Record<string, string> = {
  minimal: "Minimal", low: "Low", medium: "Medium", high: "High", xhigh: "Extra high",
};
const field = "w-full rounded-lg border border-black/15 bg-white px-3 py-2 text-sm text-zinc-900 dark:border-white/15 dark:bg-zinc-900 dark:text-zinc-100";

function Choice({ id, label, value, update, children }: {
  id: string; label: string; value: string; update: (v:string) => void; children: React.ReactNode;
}) {
  return <div className="mb-3">
    <label className="mb-1 block text-xs font-medium" htmlFor={id}>{label}</label>
    <div className="relative">
      <select id={id} className={field + " cursor-pointer appearance-none pr-8"} value={value}
        onChange={e => update(e.currentTarget.value)}>{children}</select>
      <ChevronDown className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 opacity-60"/>
    </div>
  </div>;
}

export function SearchSettings({ busy, setBusy, close }: {
  busy: boolean; setBusy: (v:boolean) => void; close: () => void;
}) {
  const [config,setConfig] = useState<SearchConfig>();
  const [choice,setChoice] = useState("");
  const [custom,setCustom] = useState("");
  const [level,setLevel] = useState("");
  const [error,setError] = useState("");
  const model = choice === "custom" ? custom.trim().replace(/^models\//,"") : choice;
  const options = Object.hasOwn(levels,model) && model !== "custom" ? levels[model] : levels.custom;

  useEffect(() => {
    const signal = new AbortController();
    fetch("/web/search", { cache:"no-store", signal: signal.signal }).then(async res => {
      if (!res.ok) throw Error();
      const saved: SearchConfig = await res.json();
      if (signal.signal.aborted) return;
      const isCustom = !!saved.model && !Object.hasOwn(levels, saved.model);
      setChoice(isCustom ? "custom" : saved.model);
      setCustom(isCustom ? saved.model : "");
      setLevel(saved.level);
      setConfig(saved);
    }).catch(() => {
      if (!signal.signal.aborted) setError("Could not load search settings. Check your provider.");
    });
    return () => signal.abort();
  }, []);

  async function save() {
    if (!config || busy) return;
    if (choice && !/^[A-Za-z0-9][A-Za-z0-9._-]{0,126}$/.test(model)) {
      setError("Enter a model ID, such as gemini-4-hydrogen."); return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/web/search", {
        method: "POST", headers: {"Content-Type":"application/json","X-Quartz-Search":"save"},
        body: JSON.stringify({address:config.address,model,level:choice ? level : ""}),
        cache:"no-store",redirect:"error",
      });
      if (res.status===409) {setError("Provider changed. Reopen Web search.");return;}
      if (!res.ok) throw Error();
      close();
    } catch {setError("Could not save search settings. Try again.");}
    finally {setBusy(false);}
  }

  return <form onSubmit={e=>{e.preventDefault();void save();}} autoComplete="off">
    {config ? <fieldset disabled={busy} className="min-w-0">
      <p className="mb-3 break-all text-xs opacity-60">{config.address}</p>
      <Choice id="q-search-model" label="Search model" value={choice} update={next=>{
        setChoice(next); setError("");
        setLevel(next === "gemini-4-neon" || next === "gemini-4-hydrogen" ? "low" : "");
      }}>
        <option value="">AGY default</option>
        <option value="gemini-4-hydrogen">Gemini 4 Hydrogen</option>
        <option value="gemini-4-neon">Gemini 4 Neon</option>
        <option value="gemini-helium">Gemini Helium</option>
        <option value="custom">Custom model…</option>
      </Choice>
      {choice === "custom" && <div className="mb-3">
        <label className="mb-1 block text-xs font-medium" htmlFor="q-search-id">Model ID</label>
        <input id="q-search-id" className={field} value={custom} maxLength={135} required
          autoCapitalize="none" spellCheck={false} placeholder="gemini-4-hydrogen"
          onChange={e=>{setCustom(e.target.value);setLevel("");setError("");}}/>
      </div>}
      {choice && <Choice id="q-search-level" label="Thinking level" value={level} update={setLevel}>
        <option value="">Model default</option>
        {options.map(x=><option value={x} key={x}>{levelLabel[x]}</option>)}
      </Choice>}
      <p className="mb-4 text-xs leading-5 opacity-65">
        {choice ? "Applies to web searches in all chats on this provider." : "AGY chooses the search model and thinking level."}
      </p>
    </fieldset> : !error && <p className="mb-4 text-xs opacity-70">Loading…</p>}
    {error && <p role="alert" className="mb-3 text-xs text-red-500">{error}</p>}
    <div className="flex justify-end gap-2">
      <button type="button" className="cursor-pointer rounded-lg px-3 py-1.5 hover:bg-black/5 dark:hover:bg-white/5" disabled={busy} onClick={close}>Cancel</button>
      <button disabled={busy || !config} className="cursor-pointer rounded-lg bg-zinc-900 px-3 py-1.5 text-white disabled:opacity-50 dark:bg-white dark:text-black">{busy?"Saving…":"Save"}</button>
    </div>
  </form>;
}
