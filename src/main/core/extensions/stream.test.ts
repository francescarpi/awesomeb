import { afterEach, describe, expect, test, vi } from 'vitest';
import { fetchWithSignal, readLimitedBody, withTimeout } from './stream';

function tooLarge(): Error {
  return new Error('too large');
}

function endlessResponse(chunkSize: number, headers?: HeadersInit) {
  const state = { pulled: 0 };
  const cancel = vi.fn();
  const chunk = new Uint8Array(chunkSize).fill(1);
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        state.pulled += chunk.length;
        controller.enqueue(chunk);
      },
      cancel,
    },
    { highWaterMark: 0 },
  );
  return { response: new Response(body, { headers }), state, cancel };
}

describe('readLimitedBody', () => {
  test('returns the whole body when it fits', async () => {
    const data = await readLimitedBody(new Response(new Uint8Array([1, 2, 3])), 3, tooLarge);
    expect([...data]).toEqual([1, 2, 3]);
  });

  test('returns an empty buffer for a response without a body', async () => {
    const data = await readLimitedBody(new Response(null), 10, tooLarge);
    expect(data.length).toBe(0);
  });

  test('cancels the stream as soon as the cap is exceeded', async () => {
    const { response, state, cancel } = endlessResponse(64);

    await expect(readLimitedBody(response, 1000, tooLarge)).rejects.toThrow('too large');

    expect(state.pulled).toBeLessThan(2000);
    expect(cancel).toHaveBeenCalled();
  });

  test('rejects a Content-Length above the cap without reading the body', async () => {
    const { response, state, cancel } = endlessResponse(64, { 'content-length': '1001' });

    await expect(readLimitedBody(response, 1000, tooLarge)).rejects.toThrow('too large');

    expect(state.pulled).toBe(0);
    expect(cancel).toHaveBeenCalled();
  });

  test('cancels a pending read when the signal aborts', async () => {
    const cancel = vi.fn();
    const response = new Response(new ReadableStream<Uint8Array>({ pull() {}, cancel }));
    const controller = new AbortController();

    const read = readLimitedBody(response, 1000, tooLarge, controller.signal);
    controller.abort(new Error('timed out'));

    await expect(read).rejects.toThrow('timed out');
    expect(cancel).toHaveBeenCalled();
  });
});

describe('withTimeout', () => {
  afterEach(() => vi.useRealTimers());

  test('resolves with the task result and clears its timer', async () => {
    vi.useFakeTimers();
    await expect(withTimeout(1000, 'late', async () => 'done')).resolves.toBe('done');
    expect(vi.getTimerCount()).toBe(0);
  });

  test('rejects a task that never settles and aborts its signal', async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const run = withTimeout(1000, 'late', (s) => {
      signal = s;
      return new Promise<never>(() => {});
    });
    const outcome = run.catch((err: Error) => err.message);

    await vi.advanceTimersByTimeAsync(999);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    expect(await outcome).toBe('late');
    expect(signal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('fetchWithSignal', () => {
  test('forwards the abort signal to the fetch function', async () => {
    const controller = new AbortController();
    const response = new Response('ok');
    const fetchFn = vi.fn(async () => response);

    expect(await fetchWithSignal(fetchFn, 'https://example.test/', controller.signal)).toBe(
      response,
    );
    expect(fetchFn).toHaveBeenCalledWith('https://example.test/', { signal: controller.signal });
  });
});
