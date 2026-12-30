/**
 * Masks Google API keys in anything the page writes to the console: our own logs, the Maps library's,
 * and errors that quote a request URL. It cannot reach lines the browser writes itself (a failed
 * request in DevTools) — the key is public to the page either way, so restrict it in Google Cloud.
 */
const GOOGLE_KEY = /AIza[0-9A-Za-z_-]{35}/g;

/** `AIza…wxyz`: enough to tell two keys apart, not enough to use one. */
export function redactKeys(text: string): string {
  return text.replace(GOOGLE_KEY, (key) => `${key.slice(0, 4)}…${key.slice(-4)}`);
}

/** Returns the argument itself unless it holds a key, so clean values stay inspectable in DevTools. */
function redactArg(arg: unknown): unknown {
  let text: string | undefined;
  try {
    if (typeof arg === 'string') text = arg;
    else if (arg instanceof Error) text = `${String(arg)}\n${arg.stack ?? ''}`;
    else if (typeof arg === 'object' && arg !== null) text = JSON.stringify(arg);
    else if (arg instanceof URL) text = arg.href;
  } catch {
    return arg; // cyclic or throwing getters
  }
  if (text === undefined) return arg;
  const redacted = redactKeys(text);
  return redacted === text ? arg : redacted;
}

const METHODS = ['log', 'info', 'warn', 'error', 'debug', 'trace', 'dir', 'table'] as const;

export function installConsoleKeyRedaction(target: Console = console): void {
  for (const method of METHODS) {
    const original = target[method].bind(target) as (...args: unknown[]) => void;
    target[method] = (...args: unknown[]) => original(...args.map(redactArg));
  }
}
