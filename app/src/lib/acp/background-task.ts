// AGY emits this as a standalone response. Logs may quote it.
export function backgroundTaskId(text: string): string | undefined {
  const lines = text.trim().split(/\r?\n/);
  if (lines.length > 2 || (lines.length === 2 && !/^Task Description: .+$/.test(lines[1]))) return;
  return /^Tool is running as a background task with task id: ([\w.-]+(?:\/[\w.-]+)*)$/.exec(lines[0])?.[1];
}
