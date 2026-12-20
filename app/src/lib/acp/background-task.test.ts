import { backgroundTaskId } from "@/lib/acp/background-task";
import { createAcpStreamTranslator } from "@/lib/acp/sse-translator";
import type * as acp from "@agentclientprotocol/sdk";
import { describe, expect, it } from "vitest";

const marker = "Tool is running as a background task with task id: abc/task-1";
describe("AGY task details", () => {
  it("ignores transcripts, quoted notifications and incomplete notices", () => {
    for (const text of ["prefix " + marker, marker + "\nCompleted At: yesterday", "Tool is running as a background task", "abc\n" + marker, marker + "\nTask Description: old\nCompleted At: yesterday"]) {
      expect(backgroundTaskId(text)).toBeUndefined();
      const t=createAcpStreamTranslator(()=>{});
      t.onUpdate({sessionUpdate:"tool_call",toolCallId:"r", title:"run_command",status:"completed",rawOutput:text} as acp.SessionUpdate);
      expect(t.hasPendingBackgroundTask()).toBe(false);
      expect(t.getOpenBackgroundTasks()).toEqual([]);
    }
    expect(backgroundTaskId(marker+"\nTask Description: compile")).toEqual("abc/task-1");
  });
  for (const status of ["completed","failed"] as const) {
    it("tracks the actual task until " + status, () => {
      const t=createAcpStreamTranslator(()=>{});
      const base={sessionUpdate:"tool_call_update" as const,toolCallId:"test"};
      t.onUpdate({...base,sessionUpdate:"tool_call",title:"run_command",rawInput:{CommandLine:"testcmd",toolSummary:"Compile"}, status:"in_progress"});
      expect(t.taskDetails()).toEqual([]);
      expect(t.taskDetails(true)[0].command).toEqual("testcmd");
      t.onUpdate({...base,rawOutput:"working",status:"in_progress"});
      expect(t.taskDetails()[0].output).toEqual("working");
      t.onUpdate({...base,rawOutput:marker,status:"completed"});
      expect(t.taskDetails()[0].taskId).toBe("abc/task-1");
      t.onUpdate({...base,rawOutput:"x".repeat(6000)+"end",status});
      expect(t.hasPendingBackgroundTask()).toBe(false);
      expect(t.getOpenBackgroundTasks()).toEqual([]);
      expect(t.taskDetails()[0].status.toLowerCase()).toBe(status);
      expect(t.taskDetails()[0].output?.length).toBeLessThan(2500);
      expect(t.taskDetails()[0].output?.endsWith("end")).toBe(true);
      expect(t.taskDetails()[0].endedAt).toBeTruthy();
    });
  }
  it("does not report success if no result was received",()=>{
    const t=createAcpStreamTranslator(()=>{});
    t.onUpdate({sessionUpdate:"tool_call",toolCallId:"r",title:"run_command",status:"completed",rawOutput:marker});
    expect(t.taskDetails(false,"No update")[0].status).toBe("No update");
    t.flush();
    expect(t.getOpenBackgroundTasks()).toEqual([]);
  });
});
