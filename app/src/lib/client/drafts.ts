"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { ComposerAttachment } from "./acp-store";

interface Draft { text:string; attachments:ComposerAttachment[] }
const empty: Draft = { text:"", attachments:[] };
const entries = new Map<string,Draft>();
const listeners = new Set<()=>void>();
function subscribe(fn:()=>void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
export const readDraft = (id:string) => entries.get(id) ?? empty;
export function updateDraft(id:string, change: Partial<Draft>) {
  const next = {...readDraft(id), ...change};
  if (next.text || next.attachments.length) entries.set(id,next);
  else entries.delete(id);
  for (const listener of listeners) listener();
}
export function appendFile(id:string, file:ComposerAttachment) {
  updateDraft(id,{attachments:[...readDraft(id).attachments,file]});
}
export function useDraft(id:string) {
  const draft = useSyncExternalStore(subscribe,()=>readDraft(id),()=>empty);
  const setText = useCallback((text:string)=>updateDraft(id,{text}),[id]);
  return {textContent:draft.text, attachments:draft.attachments, setTextContent:setText};
}
