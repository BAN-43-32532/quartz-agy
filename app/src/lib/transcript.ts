// A wake-up request can finish after a send, a tab switch or a longer snapshot.
export function advancesTranscript(
  current: readonly { id: string; content?: unknown }[],
  next: readonly { id: string; content?: unknown }[],
): boolean {
  if (!next.length || next.length < current.length) return false;
  if (!current.length) return true;
  if (next.length > current.length) return true;
  const before = current.at(-1)!;
  const after = next.at(-1)!;
  return before.id === after.id && typeof after.content === "string" &&
    (!before.content || (typeof before.content === "string" &&
      after.content.length > before.content.length && after.content.startsWith(before.content)));
}
