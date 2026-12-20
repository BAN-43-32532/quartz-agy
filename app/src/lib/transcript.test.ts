import { describe, expect, it } from "vitest";
import { advancesTranscript } from "./transcript";
import { missingTurns } from "./acp/sync-store";

describe("conversation snapshots", () => {
  const old = [{ id: "1", content: "old error" }];
  const current = [...old, { id: "2", content: "current" }];
  it("ignores stale wake responses", () => {
    expect(advancesTranscript(current, old)).toBe(false);
    expect(advancesTranscript(old, current)).toBe(true);
    expect(advancesTranscript(current, [...old, { id: "2", content: "cur" }])).toBe(false);
    expect(advancesTranscript(current, [...old, { id: "2", content: "current answer" }])).toBe(true);
  });
  const user = (content: string) => ({ role: "user", content });
  const history = [user("a"), user("b"), user("c"), { role: "assistant", content: "error" }];
  it("only appends turns past a unique user history match", () => {
    const more = [user("d"), { role: "assistant", content: "new" }];
    expect(missingTurns(history, [...history, ...more])).toEqual(more);
    expect(missingTurns(history, [...history, ...history, ...more])).toEqual([]);
    expect(missingTurns(history, [user("other"), ...more])).toEqual([]);
    expect(missingTurns(history, history)).toEqual([]);
  });
});
