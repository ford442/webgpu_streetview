import { describe, expect, it, vi } from 'vitest';
import { installConsoleKeyRedaction, redactKeys } from './redactKeys';

const KEY = `AIza${'a'.repeat(31)}wxyz`; // fake, key-shaped
const URL_WITH_KEY = `https://maps.googleapis.com/maps/api/streetview?key=${KEY}&size=1x1`;

describe('redactKeys', () => {
  it('masks the middle of a key', () => {
    expect(redactKeys(URL_WITH_KEY)).toBe(
      'https://maps.googleapis.com/maps/api/streetview?key=AIza…wxyz&size=1x1',
    );
  });

  it('masks strings, errors and objects on the console', () => {
    const log = vi.fn();
    const target = Object.fromEntries(
      ['log', 'info', 'warn', 'error', 'debug', 'trace', 'dir', 'table'].map((m) => [m, log]),
    ) as unknown as Console;
    installConsoleKeyRedaction(target);

    target.warn(URL_WITH_KEY, new Error(URL_WITH_KEY), { src: URL_WITH_KEY });
    expect(log.mock.calls[0]?.join(' ')).not.toContain(KEY);
    expect(log.mock.calls[0]?.join(' ')).toContain('AIza…wxyz');
  });

  it('passes values without a key through untouched', () => {
    const log = vi.fn();
    const target = { log, info: log, warn: log, error: log, debug: log, trace: log, dir: log, table: log };
    installConsoleKeyRedaction(target as unknown as Console);
    const value = { a: 1 };
    target.log(value);
    expect(log.mock.calls[0]?.[0]).toBe(value);
  });
});
