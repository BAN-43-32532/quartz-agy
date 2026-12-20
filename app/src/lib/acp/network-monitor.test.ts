import { describe, it, expect, vi } from "vitest";
import { createNetworkMonitor } from "./network-monitor";
import type { AcpNetwork } from "./types";
import { appendFile, readDraft, updateDraft } from "../client/drafts";

describe("network feedback",()=>{
  it("only counts actual retries, handles split pipe frames and clears on success",()=>{
    const events:(AcpNetwork|undefined)[]=[];
    const monitor=createNetworkMonitor(e=>events.push(e));
    for (const chunk of ["QNET start 0\nQNET err","or 502\nQNET start 0\nQNET error 503\n","QNET start 0\nQNET ok 200\n"])
      monitor.data(Buffer.from(chunk));
    expect(events.map(e=>e && [e.phase,e.retries,e.code])).toEqual([
      ["waiting",0,502],["retry",1,502],["waiting",1,503],["retry",2,503],undefined
    ]);
    expect(monitor.finish()).toBeUndefined();
  });
  it("shows terminal errors but clears cancellation and ignores untrusted text",()=>{
    const monitor=createNetworkMonitor(()=>{});
    monitor.data(Buffer.from("something private 502\n"));
    expect(monitor.finish()).toBeUndefined();
    monitor.data(Buffer.from("QNET error 401\n"));
    expect(monitor.finish()).toMatchObject({code:401,phase:"failed"});
    expect(monitor.finish(true)).toBeUndefined();
    expect(monitor.finish(false,"Network timeout")).toMatchObject({phase:"failed"});
  });
  it("times the upstream wait and reports 524 without inventing retries",()=>{
    vi.useFakeTimers();
    try {
      const events:(AcpNetwork|undefined)[]=[];
      const monitor=createNetworkMonitor(e=>events.push(e));
      monitor.data(Buffer.from("QNET start 0\n"));
      vi.advanceTimersByTime(125000);
      expect(events.at(-1)?.phase).toBe("pending");
      monitor.data(Buffer.from("QNET error 524\n"));
      expect(monitor.finish(false,"Error 524")).toMatchObject({phase:"failed",code:524,retries:0,elapsed:125000});
    } finally {vi.useRealTimers();}
  });
  it("retains text and late files in the correct thread",()=>{
    updateDraft("A",{text:"A"});
    updateDraft("B",{text:"B"});
    appendFile("A",{id:"a",name:"example.txt",mimeType:"text/plain",size:1,kind:"text",text:"a"});
    expect(readDraft("A").attachments).toHaveLength(1);
    expect(readDraft("B")).toEqual({text:"B",attachments:[]});
    updateDraft("A",{text:"",attachments:[]});
    expect(readDraft("B").text).toBe("B");
  });
});
