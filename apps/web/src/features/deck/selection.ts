import type { Command } from '@reiy/core';

/**
 * The command on stage. A selected command that left the feed hands the stage to the one that
 * took its place (same index, else the last), so the stage never goes empty while the feed has
 * commands and never jumps back to the top on its own.
 */
export function resolveSelection(
  commands: readonly Command[],
  selectedId: string | null,
  lastIndex: number,
): Command | null {
  if (commands.length === 0) return null;
  const found = selectedId !== null ? commands.find((command) => command.id === selectedId) : null;
  if (found) return found;
  if (selectedId === null) return commands[0] ?? null;
  return commands[Math.min(Math.max(lastIndex, 0), commands.length - 1)] ?? null;
}

/** The next or previous command, clamped at both ends (no wrap: the edge is a clear stop). */
export function stepSelection(
  commands: readonly Command[],
  currentId: string | null,
  step: 1 | -1,
): Command | null {
  if (commands.length === 0) return null;
  const index = commands.findIndex((command) => command.id === currentId);
  if (index === -1) return commands[0] ?? null;
  return commands[Math.min(Math.max(index + step, 0), commands.length - 1)] ?? null;
}
