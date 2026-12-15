import type { ThoughtGroupData } from './messageGrouping';

export function resolveThoughtGroupElapsedMs(
  group: Pick<ThoughtGroupData, 'elapsedMs' | 'startTimestamp' | 'isStreaming'>,
  now = Date.now(),
): number {
  if (!group.isStreaming) return group.elapsedMs;
  return Math.max(group.elapsedMs, now - group.startTimestamp);
}
