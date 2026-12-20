"use client";

import { KeyRound, Check, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { SearchSettings } from "./SearchSettings";
import { createPortal } from "react-dom";

export function ApiKeyButton() {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [mounted, setMounted] = useState(false);
  const [configured, setConfigured] = useState<boolean>();
  const [address, setAddress] = useState("https://aihub.top");
  const [savedAddress, setSavedAddress] = useState("");
  const normalized = address.trim().replace(/\/+$/, "").replace(/\/v1beta$/i,"");
  const switching = configured && normalized !== savedAddress;
  const [search, setSearch] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setMounted(true);
    const c = new AbortController();
    fetch("/web/key", { cache: "no-store", signal: c.signal })
      .then(async r => {
        if (!r.ok) throw Error();
        const profile = await r.json();
        const saved = Boolean(profile.configured);
        setAddress(profile.address);
        setSavedAddress(saved ? profile.address : "");
        if (profile.unreadable) setError("Windows could not open this profile. Enter the address and key again.");
        setConfigured(saved);
        if (!saved) dialog.current?.showModal();
      }).catch(() => { if (!c.signal.aborted) setError("Could not check key status."); });
    const show = () => { if (!dialog.current?.open) dialog.current?.showModal(); };
    window.addEventListener("q-key", show);
    return () => {c.abort(); window.removeEventListener("q-key", show);};
  }, []);

  async function save() {
    if (!input.current || busy) return;
    if (!/^https:\/\/[a-z0-9.-]+(:\d+)?(\/[a-z0-9._~-]+)*$/i.test(normalized)) {
      setError("Enter an HTTPS base URL without a query or fragment."); return;
    }
    const key = input.current.value.trim();
    if (!/^[!-~]{8,4096}$/.test(key)) { setError("Enter a valid API key."); return; }
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/web/key", {
        method: "POST", headers: {"X-Quartz-Key":"save", "Content-Type":"text/plain"},
        body: normalized + "\n" + key, cache:"no-store", redirect:"error",
      });
      if (response.status === 422) {setError("Check the base URL. Direct Google endpoints are disabled."); return;}
      if (!response.ok) throw Error();
      const first = configured === false;
      setConfigured(true);
      setSavedAddress(normalized);
      setAddress(normalized);
      dialog.current?.close();
      if (first) window.location.reload();
    } catch { setError("Could not save the key. Try again."); }
    finally {setBusy(false);}
  }
  return <>
    <button type="button" title={savedAddress ? "API key & web search · " + savedAddress : "Configure provider"} aria-label="API key"
      className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg opacity-70 hover:bg-black/5 dark:hover:bg-white/10 hover:opacity-100"
      onClick={() => window.dispatchEvent(new Event("q-key"))}>
      <KeyRound className="h-4 w-4" />
    </button>
    {mounted && createPortal(
      <dialog ref={dialog} aria-labelledby="key-title" id="q-key-dialog"
        onCancel={e=>{if (busy) e.preventDefault();}}
        onClose={()=>{setSearch(false);if(savedAddress)setAddress(savedAddress);if(input.current)input.current.value="";setError("");}}
        className="m-auto max-h-[92dvh] w-[min(380px,92vw)] overflow-y-auto rounded-2xl border border-black/10 bg-white p-5 text-sm text-zinc-900 shadow-xl backdrop:bg-black/45 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100">

          <div className="mb-4 flex items-center gap-2">
            <KeyRound className="h-4 w-4 opacity-75"/>
            <h2 id="key-title" className="flex-1 font-semibold">{configured ? "Provider settings" : "API provider"}</h2>
            <button type="button" disabled={busy} aria-label="Close" className="cursor-pointer rounded-md p-1 opacity-60 hover:opacity-100" onClick={()=>dialog.current?.close()}><X className="h-4 w-4"/></button>
          </div>
        {configured && <div className="mb-4 flex gap-1 rounded-xl bg-black/5 p-1 dark:bg-white/10">
          {["API key","Web search"].map((name,i)=><button key={name} type="button" disabled={busy}
            aria-pressed={search===(i===1)} onClick={()=>{setSearch(i===1);setError("");}}
            className={"flex-1 cursor-pointer rounded-lg px-2 py-1.5 text-xs font-medium " +
              (search===(i===1) ? "bg-white shadow-sm dark:bg-zinc-700" : "opacity-65 hover:opacity-100")}>
            {name}
          </button>)}
        </div>}
        {search && <SearchSettings busy={busy} setBusy={setBusy} close={()=>dialog.current?.close()}/>}
        <form hidden={search} autoComplete="off" onSubmit={e=>{e.preventDefault();void save();}}>
          <label className="mb-1 block text-xs font-medium" htmlFor="q-base">Gemini API base URL</label>
          <input id="q-base" required type="url" value={address} autoComplete="off" maxLength={512}
            disabled={busy} spellCheck={false} autoCapitalize="none" placeholder="https://aihub.top"
            onChange={e=>{setAddress(e.target.value);if(input.current)input.current.value="";setError("");}}
            className="mb-4 w-full rounded-lg border border-black/15 bg-transparent px-3 py-2 dark:border-white/15"/>
          <label className="mb-1 block text-xs font-medium" htmlFor="q-api">API key</label>
          <input id="q-api" ref={input} required disabled={busy} type="password" aria-label="API key" maxLength={4096}
            autoComplete="new-password" autoCapitalize="none" spellCheck={false}
            placeholder={configured && !switching ? "Enter a replacement key" : "Paste API key"}
            className="w-full rounded-lg border border-black/15 bg-transparent px-3 py-2 dark:border-white/15"/>
          <div className="my-3 flex items-center gap-1.5 text-xs opacity-70">
            {configured && !switching && <Check className="h-3.5 w-3.5"/>}
            {switching ? "This replaces the saved provider and key for all chats. Future requests may include chat history. Finish active tasks before switching." : configured ? "Key saved on this PC · Used automatically" : "Saved for your Windows account"}
          </div>
          {error && <p role="alert" className="mb-3 text-xs text-red-500">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className="cursor-pointer rounded-lg px-3 py-1.5 hover:bg-black/5 dark:hover:bg-white/5" disabled={busy} onClick={()=>dialog.current?.close()}>Cancel</button>
            <button disabled={busy} className="cursor-pointer rounded-lg bg-zinc-900 px-3 py-1.5 text-white disabled:opacity-50 dark:bg-white dark:text-black">{busy?"Saving…":switching?"Switch provider":"Save"}</button>
          </div>
        </form>
      </dialog>, document.body
    )}
  </>;
}
