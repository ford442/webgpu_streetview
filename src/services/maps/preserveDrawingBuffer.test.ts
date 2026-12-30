import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Without `preserveDrawingBuffer` on the Maps WebGL canvas every scrape reads black (removed once, by #340).
 * The override lives inline in `index.html` so it is installed before Maps creates a context.
 */
const html = readFileSync('index.html', 'utf8');
const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
  .map((match) => match[1] ?? '')
  .find((body) => body.includes('preserveMapsDrawingBuffer'));

function install() {
  const seen: unknown[] = [];
  class Canvas {
    getContext(_type: string, options?: unknown) {
      seen.push(options);
      return null;
    }
  }
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  new Function('HTMLCanvasElement', script ?? '')(Canvas);
  return { canvas: new Canvas(), seen };
}

/** A caller whose stack frame carries `url`, as a script served from there would. */
function callerAt(url: string) {
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  return new Function('canvas', 'type', `canvas.getContext(type, { alpha: false });\n//# sourceURL=${url}`) as (
    canvas: unknown,
    type: string,
  ) => void;
}

describe('index.html Maps drawing-buffer override', () => {
  it('is present, before the app bundle', () => {
    expect(script).toBeDefined();
    expect(html.indexOf('preserveMapsDrawingBuffer')).toBeLessThan(html.indexOf('src="/src/index.tsx"'));
  });

  it('keeps the drawing buffer of contexts Maps creates', () => {
    const { canvas, seen } = install();
    const maps = callerAt('https://maps.googleapis.com/maps-api-v3/api/js/fake.js');
    maps(canvas, 'webgl');
    maps(canvas, 'webgl2');
    expect(seen).toEqual([
      { alpha: false, preserveDrawingBuffer: true },
      { alpha: false, preserveDrawingBuffer: true },
    ]);
  });

  it("leaves the app's own contexts alone", () => {
    const { canvas, seen } = install();
    callerAt('https://example.test/static/js/main.js')(canvas, 'webgl2');
    expect(seen).toEqual([{ alpha: false }]);
  });
});
