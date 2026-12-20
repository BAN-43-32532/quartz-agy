import { backgroundTaskId } from "@/lib/acp/background-task";
import { extractAcpToolOutput } from "@/lib/acp/replay";
import type { AcpBackgroundTask } from "@/lib/acp/types";
import type * as acp from "@agentclientprotocol/sdk";
import { EventType } from "@openuidev/react-headless";

function formatBackgroundTaskLabel(name: string, lastArgs: string, title?: string): string {
  if (lastArgs) {
    try {
      const parsed = JSON.parse(lastArgs) as Record<string, unknown>;
      if (typeof parsed.toolSummary === "string" && parsed.toolSummary.trim()) {
        return parsed.toolSummary.trim();
      }
      if (typeof parsed.CommandLine === "string" && parsed.CommandLine.trim()) {
        return parsed.CommandLine.trim();
      }
      if (typeof parsed.Description === "string" && parsed.Description.trim()) {
        return parsed.Description.trim();
      }
      if (typeof parsed.Role === "string" && parsed.Role.trim()) {
        return parsed.Role.trim();
      }
    } catch {
      // ignore partial JSON
    }
  }
  return title?.trim() || name;
}

export function isAgyMalformedToolCallNotice(text: string): boolean {
  return /malformed function call/i.test(text) && /retries remaining:\s*[1-9]\d*/i.test(text);
}

export interface AcpStreamTranslator {
  onUpdate: (update: acp.SessionUpdate) => void;
  flush: () => void;
  closeCurrentTextMessage: () => void;
  getCurrentText: () => string;
  hasAssistantText: () => boolean;
  hasPendingBackgroundTask: () => boolean;
  clearPendingBackgroundTask: () => void;
  hasOpenTools: () => boolean;
  hasOpenBackgroundTools: (excludeIds?: Set<string>) => boolean;
  getOpenBackgroundTasks: () => AcpBackgroundTask[];
  taskDetails: (force?: boolean, stop?: "Cancelled" | "No update" | "Tracking ended") => AcpBackgroundTask[];
  getToolArgs: (toolCallId: string) => string | undefined;
}

/**
 * Translates streaming ACP `SessionUpdate` notifications into AG-UI SSE events.
 */
export function createAcpStreamTranslator(
  emit: (event: Record<string, unknown>) => void,
): AcpStreamTranslator {
  let currentTextId: string | null = null;
  let currentTextBuffer = "";
  let assistantTextEmitted = false;
  let pendingBackgroundTask = false;
  let thinkingId: string | null = null;
  let thinkingStarted = false;
  let thinkingText = "";
  let activeParentMsgId: string | undefined;
  const explicitBgTasks = new Map<string, AcpBackgroundTask>();
  const recent = new Map<string, AcpBackgroundTask>();
  const keepResult = (task: AcpBackgroundTask) => {
    recent.set(task.id, task);
    if (recent.size > 3) recent.delete(recent.keys().next().value!);
  };
  const toolState = new Map<
    string,
    {
      started: boolean;
      ended: boolean;
      resultSent: boolean;
      name: string;
      title?: string;
      lastArgs: string;
      startedAt: number;
      details: AcpBackgroundTask;
      visible?: boolean;
    }
  >();

  const closeThinking = () => {
    if (!thinkingId || !thinkingStarted) return;
    emit({ type: EventType.TOOL_CALL_END, toolCallId: thinkingId });
    emit({
      type: EventType.TOOL_CALL_RESULT,
      messageId: crypto.randomUUID(),
      toolCallId: thinkingId,
      content: thinkingText || "Reasoning completed.",
    });
    thinkingId = null;
    thinkingStarted = false;
    thinkingText = "";
  };

  const closeTextMessage = () => {
    if (!currentTextId) return;
    emit({ type: EventType.TEXT_MESSAGE_END, messageId: currentTextId });
    currentTextId = null;
    currentTextBuffer = "";
  };

  const onUpdate = (update: acp.SessionUpdate) => {
    if (update.sessionUpdate === "agent_thought_chunk") {
      const delta = update.content.type === "text" ? update.content.text : "";
      if (!delta) return;
      closeTextMessage();
      if (!thinkingId) {
        thinkingId = `thinking-${crypto.randomUUID()}`;
        thinkingStarted = true;
        emit({
          type: EventType.TOOL_CALL_START,
          toolCallId: thinkingId,
          toolCallName: "Thinking",
          ...(activeParentMsgId ? { parentMessageId: activeParentMsgId } : {}),
        });
      }
      thinkingText += delta;
      emit({
        type: EventType.TOOL_CALL_ARGS,
        toolCallId: thinkingId,
        delta,
      });
      return;
    }

    if (update.sessionUpdate === "tool_call" || update.sessionUpdate === "tool_call_update") {
      closeThinking();
      closeTextMessage();

      const id = update.toolCallId;
      const tcName =
        typeof (update as { name?: unknown }).name === "string"
          ? (update as { name: string }).name
          : update.title || "tool";
      let st = toolState.get(id);
      if (!st) {
        st = {
          started: false,
          ended: false,
          resultSent: false,
          name: tcName,
          title: update.title ?? undefined,
          lastArgs: "",
          startedAt: Date.now(),
          details: { id, name: tcName, label: update.title || tcName, status: "Pending", startedAt: Date.now(), updatedAt: Date.now() },
        };
        toolState.set(id, st);
      } else if (update.title && !st.title) {
        st.title = update.title;
      }

      if (!st.started) {
        st.started = true;
        emit({
          type: EventType.TOOL_CALL_START,
          toolCallId: id,
          toolCallName: st.name,
          ...(activeParentMsgId ? { parentMessageId: activeParentMsgId } : {}),
        });
      }

      if (update.rawInput !== undefined) {
        const nextArgs =
          typeof update.rawInput === "string"
            ? update.rawInput
            : JSON.stringify(update.rawInput ?? {});
        if (nextArgs && nextArgs !== "{}" && !st.lastArgs) {
          st.lastArgs = nextArgs;
          emit({
            type: EventType.TOOL_CALL_ARGS,
            toolCallId: id,
            delta: nextArgs,
          });
        } else if (nextArgs.startsWith(st.lastArgs) && nextArgs.length > st.lastArgs.length) {
          const delta = nextArgs.slice(st.lastArgs.length);
          st.lastArgs = nextArgs;
          emit({ type: EventType.TOOL_CALL_ARGS, toolCallId: id, delta });
        }
      }

      const terminal = update.status === "completed" || update.status === "failed";
      const outputText = terminal || update.content?.length || update.rawOutput != null
        ? extractAcpToolOutput(update) : "";
      const marker = update.status === "completed" ? backgroundTaskId(outputText) : undefined;
      const details = st.details;
      details.updatedAt = Date.now();
      details.label = formatBackgroundTaskLabel(st.name, st.lastArgs, st.title);
      if (st.lastArgs && !details.command) {
        try {
          const command = JSON.parse(st.lastArgs)?.CommandLine;
          if (typeof command === "string") details.command = command;
        } catch { /* partial input */ }
      }
      if (!marker && outputText) {
        details.output = outputText.length > 2400 ? "…\n" + outputText.slice(-2400) : outputText;
      }
      if (terminal) {
        if (!st.ended) {
          st.ended = true;
          emit({ type: EventType.TOOL_CALL_END, toolCallId: id });
        }
        if (marker && !details.endedAt) {
          details.status = "Waiting for AGY";
          details.taskId = marker;
          st.visible = true;
          explicitBgTasks.set(id, details);
          pendingBackgroundTask = true;
        } else if (!marker) {
          if (explicitBgTasks.delete(id) && !explicitBgTasks.size) pendingBackgroundTask = false;
          details.status = update.status === "failed" ? "Failed" : "Completed";
          details.endedAt = details.updatedAt;
          if (st.visible || (st.name !== "ask_question" && details.updatedAt - st.startedAt >= 2500)) keepResult(details);
        }
        if (!st.resultSent) {
          st.resultSent = true;
          emit({
            type: EventType.TOOL_CALL_RESULT,
            messageId: crypto.randomUUID(),
            toolCallId: id,
            content: outputText,
            ...(update.status === "failed" ? { isError: true, error: outputText } : {}),
          });
        }
      } else if (!st.ended) {
        details.status = update.status === "pending" ? "Pending" : "Running";
      }
      return;
    }

    if (update.sessionUpdate === "agent_message_chunk") {
      const delta = update.content.type === "text" ? update.content.text : "";
      if (!delta) return;
      closeThinking();
      if (
        currentTextId &&
        /(?:^|\n)root\s*=/.test(currentTextBuffer) &&
        /(?:^|\n)root\s*=/.test(delta)
      ) {
        closeTextMessage();
      }
      if (!currentTextId) {
        currentTextId = crypto.randomUUID();
        currentTextBuffer = "";
        activeParentMsgId = currentTextId;
        emit({
          type: EventType.TEXT_MESSAGE_START,
          messageId: currentTextId,
          role: "assistant",
        });
      }
      currentTextBuffer += delta;
      assistantTextEmitted = true;
      emit({
        type: EventType.TEXT_MESSAGE_CONTENT,
        messageId: currentTextId,
        delta,
      });
    }
  };

  const openDetails = (force = false) => {
    const active = [...explicitBgTasks.values()];
    for (const st of toolState.values()) {
      if (!st.started || st.ended || st.name === "ask_question") continue;
      if (force || st.visible || Date.now() - st.startedAt >= 2500) {
        st.visible = true;
        active.push(st.details);
      }
    }
    return active;
  };

  const flush = () => {
    explicitBgTasks.clear();
    pendingBackgroundTask = false;
    closeThinking();
    closeTextMessage();
    for (const [id, st] of toolState) {
      if (st.started && !st.ended) {
        st.ended = true;
        emit({ type: EventType.TOOL_CALL_END, toolCallId: id });
      }
      if (!st.resultSent) {
        st.resultSent = true;
        emit({
          type: EventType.TOOL_CALL_RESULT,
          messageId: crypto.randomUUID(),
          toolCallId: id,
          content: st.lastArgs || "Awaiting user response.",
        });
      }
    }
  };

  return {
    onUpdate,
    flush,
    closeCurrentTextMessage: closeTextMessage,
    getCurrentText: () => currentTextBuffer,
    hasAssistantText: () => assistantTextEmitted,
    hasPendingBackgroundTask: () => pendingBackgroundTask,
    clearPendingBackgroundTask: () => {
      pendingBackgroundTask = false;
    },
    hasOpenTools: () => Array.from(toolState.values()).some((st) => st.started && !st.ended),
    hasOpenBackgroundTools: (excludeIds?: Set<string>) =>
      Array.from(toolState.entries()).some(
        ([id, st]) =>
          st.started &&
          !st.ended &&
          st.name !== "ask_question" &&
          !(excludeIds && excludeIds.has(id)),
      ),
    getOpenBackgroundTasks: () => openDetails(true),
    taskDetails: (force, stop) => {
      const active = openDetails(force);
      if (stop) {
        for (const task of active) {
          keepResult({ ...task, status: stop, endedAt: Date.now() });
        }
        explicitBgTasks.clear();
        pendingBackgroundTask = false;
        return [...recent.values()].reverse();
      }
      return [...active, ...Array.from(recent.values()).reverse()];
    },
    getToolArgs: (toolCallId: string) => toolState.get(toolCallId)?.lastArgs,
  };
}
