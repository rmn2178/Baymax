import { resolveThoughtGroupElapsedMs } from '../../src/utils/thoughtGroupTiming';

describe('resolveThoughtGroupElapsedMs', () => {
  it('freezes the elapsed time once thought/tool streaming has finished', () => {
    expect(resolveThoughtGroupElapsedMs({
      elapsedMs: 4000,
      startTimestamp: 1000,
      isStreaming: false,
    }, 25000)).toBe(4000);
  });

  it('keeps increasing while intermediate thought/tool content is still streaming', () => {
    expect(resolveThoughtGroupElapsedMs({
      elapsedMs: 1000,
      startTimestamp: 1000,
      isStreaming: true,
    }, 5000)).toBe(4000);
  });
});
