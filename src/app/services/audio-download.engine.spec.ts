import { AudioTrack } from '../model/audio-track.model';
import {
  AUDIO_CONNECT_TIMEOUT_MS,
  AUDIO_STREAM_IDLE_TIMEOUT_MS,
  AudioDownloadEngine,
  DownloadHttpError,
  DownloadIntegrityError,
  DownloadNetworkError,
  DownloadTimeoutError,
  DownloadTrackConflictError,
} from './audio-download.engine';

const track: AudioTrack = {
  id: 'preche-1',
  library: 'preches',
  audioUrl: 'https://example.com/audio.mp3',
  titre: 'Preche Test',
  interprete: 'Oustaz Test',
};

const otherTrack: AudioTrack = {
  ...track,
  id: 'preche-2',
  audioUrl: 'https://example.com/other.mp3',
};

function makeTrack(index: number, audioUrl?: string): AudioTrack {
  return {
    id: `preche-${index}`,
    library: 'preches',
    audioUrl: audioUrl ?? `https://example.com/audio-${index}.mp3`,
    titre: `Preche ${index}`,
    interprete: 'Oustaz Test',
  };
}

/** Réponses contrôlées, indexées par URL, pour piloter plusieurs transferts. */
function controlledFetch(): {
  bodies: Map<string, ControlledBody>;
  fetchMock: ReturnType<typeof vi.fn>;
} {
  const bodies = new Map<string, ControlledBody>();
  const fetchMock = vi.fn(async (url: string) => {
    const body = controlledBody();
    bodies.set(String(url), body);
    return responseWith(body.stream);
  });

  return { bodies, fetchMock };
}

interface ControlledBody {
  stream: ReadableStream<Uint8Array>;
  push: (bytes: Uint8Array) => void;
  close: () => void;
  error: (error: unknown) => void;
}

/** Flux dont chaque chunk est poussé explicitement par le test. */
function controlledBody(): ControlledBody {
  let controller: ReadableStreamDefaultController<Uint8Array>;

  const stream = new ReadableStream<Uint8Array>({
    start(value) {
      controller = value;
    },
  });

  return {
    stream,
    push: (bytes) => controller.enqueue(bytes),
    close: () => controller.close(),
    error: (error) => controller.error(error),
  };
}

function responseWith(
  body: ReadableStream<Uint8Array>,
  headers: Record<string, string> = {},
  status = 200,
): Response {
  return new Response(body, { status, headers });
}

/** `fetch()` qui ne se règle jamais, sauf lorsque la tentative est avortée. */
function neverResolvingFetch(): ReturnType<typeof vi.fn> {
  return vi.fn(
    (_url: string, init: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(abortError()));
      }),
  );
}

/** Épuise les trois tentatives : timeout, backoff 500 ms, timeout, backoff 1 500 ms, timeout. */
async function exhaustTimeouts(timeoutMs: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(timeoutMs);
  await vi.advanceTimersByTimeAsync(500);
  await vi.advanceTimersByTimeAsync(timeoutMs);
  await vi.advanceTimersByTimeAsync(1_500);
  await vi.advanceTimersByTimeAsync(timeoutMs);
}

class FakeCache {
  entries = new Map<string, Response>();

  put = vi.fn(async (request: RequestInfo | URL, response: Response) => {
    this.entries.set(String(request), response);
  });

  match = vi.fn(async (request: RequestInfo | URL) => this.entries.get(String(request)));

  delete = vi.fn(async (request: RequestInfo | URL) => this.entries.delete(String(request)));
}

describe('AudioDownloadEngine', () => {
  let cache: FakeCache;
  let engine: AudioDownloadEngine;

  beforeEach(() => {
    cache = new FakeCache();
    vi.stubGlobal('caches', { open: vi.fn(async () => cache as unknown as Cache) });
    engine = new AudioDownloadEngine();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('should download, report progress and cache the file after completion', async () => {
    const body = controlledBody();
    const fetchMock = vi.fn(async () =>
      responseWith(body.stream, {
        'content-length': '6',
        'content-type': 'audio/mpeg',
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const resultPromise = engine.download(track);
    await vi.waitFor(() => expect(engine.state()?.phase).toBe('downloading'));

    body.push(new Uint8Array([1, 2, 3]));
    await vi.waitFor(() => expect(engine.state()?.loaded).toBe(3));
    expect(engine.state()).toMatchObject({
      phase: 'downloading',
      loaded: 3,
      total: 6,
    });

    body.push(new Uint8Array([4, 5, 6]));
    body.close();

    const result = await resultPromise;

    expect(result).toMatchObject({
      status: 'completed',
      trackKey: 'preches:preche-1',
      loaded: 6,
      total: 6,
      bytes: 6,
    });
    expect(engine.state()).toMatchObject({
      phase: 'completed',
      loaded: 6,
      total: 6,
    });
    expect(fetchMock).toHaveBeenCalledWith(track.audioUrl, { signal: expect.any(AbortSignal) });
    expect(cache.put).toHaveBeenCalledTimes(1);

    const cached = cache.entries.get(track.audioUrl);
    expect(cached).toBeInstanceOf(Response);
    expect(new Uint8Array(await cached!.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4, 5, 6]));
    expect(cached!.headers.get('content-type')).toBe('audio/mpeg');
  });

  it('should expose a null total when Content-Length is absent', async () => {
    const body = controlledBody();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => responseWith(body.stream)),
    );

    const resultPromise = engine.download(track);
    await vi.waitFor(() => expect(engine.state()?.phase).toBe('downloading'));
    expect(engine.state()?.total).toBeNull();

    body.push(new Uint8Array([1, 2]));
    await vi.waitFor(() => expect(engine.state()?.loaded).toBe(2));
    expect(engine.state()?.total).toBeNull();

    body.close();

    await expect(resultPromise).resolves.toMatchObject({
      status: 'completed',
      loaded: 2,
      total: null,
      bytes: 2,
    });
    expect(engine.state()).toMatchObject({ total: null, loaded: 2 });
  });

  it('should abort an active transfer without writing a partial file', async () => {
    const body = controlledBody();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => responseWith(body.stream, { 'content-length': '10' })),
    );

    const resultPromise = engine.download(track);
    await vi.waitFor(() => expect(engine.state()?.phase).toBe('downloading'));

    body.push(new Uint8Array([1, 2, 3]));
    await vi.waitFor(() => expect(engine.state()?.loaded).toBe(3));

    expect(engine.cancel(track)).toBe(true);

    await expect(resultPromise).resolves.toMatchObject({
      status: 'cancelled',
      loaded: 3,
      total: 10,
    });
    expect(engine.state()?.phase).toBe('cancelled');
    expect(cache.put).not.toHaveBeenCalled();
    expect(cache.entries.has(track.audioUrl)).toBe(false);
  });

  it('should return a cancelled result when the transfer is aborted before fetch resolves', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => reject(abortError()));
          }),
      ),
    );

    const resultPromise = engine.download(track);
    await vi.waitFor(() => expect(engine.state()?.phase).toBe('downloading'));

    expect(engine.cancel()).toBe(true);

    await expect(resultPromise).resolves.toMatchObject({ status: 'cancelled', loaded: 0 });
    expect(cache.put).not.toHaveBeenCalled();
    expect(cache.entries.has(track.audioUrl)).toBe(false);
  });

  it('should retry network errors up to three attempts before failing', async () => {
    vi.useFakeTimers();
    let calls = 0;
    const fetchMock = vi.fn(async () => {
      calls += 1;
      if (calls <= 2) {
        throw new DownloadNetworkError('Erreur réseau simulée.');
      }
      return new Response(new Uint8Array([1, 2]), {
        headers: { 'content-type': 'audio/mpeg', 'content-length': '2' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const resultPromise = engine.download(track);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(500);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(1_500);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    const result = await resultPromise;

    expect(result.status).toBe('completed');
    expect(result).toMatchObject({ status: 'completed', loaded: 2, total: 2, bytes: 2 });
    expect(engine.state()?.phase).toBe('completed');
    expect(cache.put).toHaveBeenCalledTimes(1);
    expect(cache.entries.has(track.audioUrl)).toBe(true);
  });

  it('should fail without retrying on a non-retryable 4xx response', async () => {
    const fetchMock = vi.fn(async () => new Response('introuvable', { status: 404 }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await engine.download(track);

    expect(result).toMatchObject({ status: 'failed', loaded: 0 });
    if (result.status === 'failed') {
      expect(result.error).toBeInstanceOf(DownloadHttpError);
      expect((result.error as DownloadHttpError).status).toBe(404);
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cache.put).not.toHaveBeenCalled();
    expect(cache.entries.has(track.audioUrl)).toBe(false);
  });

  it('should fail without deleting anything when cache.put fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(new Uint8Array([1, 2, 3]))),
    );
    cache.put.mockRejectedValueOnce(new Error('quota exceeded'));

    const result = await engine.download(track);

    expect(result.status).toBe('failed');
    expect(engine.state()?.phase).toBe('failed');
    expect(cache.delete).not.toHaveBeenCalled();
    expect(cache.entries.has(track.audioUrl)).toBe(false);
  });

  it('should not fetch or overwrite an existing cache entry', async () => {
    const existing = new Response(new Uint8Array([9, 9, 9]), {
      headers: { 'content-length': '3' },
    });
    cache.entries.set(track.audioUrl, existing);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const result = await engine.download(track);

    expect(result).toMatchObject({
      status: 'completed',
      loaded: 3,
      total: 3,
      bytes: 3,
    });
    expect(engine.state()).toMatchObject({
      phase: 'completed',
      loaded: 3,
      total: 3,
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(cache.put).not.toHaveBeenCalled();
    expect(cache.delete).not.toHaveBeenCalled();
    expect(cache.entries.get(track.audioUrl)).toBe(existing);
  });

  it('should fail without deleting an unreadable existing cache entry', async () => {
    const unreadable = {
      headers: new Headers({ 'content-length': '3' }),
      clone: () => ({
        blob: async () => {
          throw new Error('read failure');
        },
      }),
    } as unknown as Response;
    cache.entries.set(track.audioUrl, unreadable);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const result = await engine.download(track);

    expect(result).toMatchObject({ status: 'failed', loaded: 0, total: 3 });
    if (result.status === 'failed') {
      expect((result.error as Error).message).toBe('read failure');
    }
    expect(engine.state()?.phase).toBe('failed');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(cache.put).not.toHaveBeenCalled();
    expect(cache.delete).not.toHaveBeenCalled();
    expect(cache.entries.get(track.audioUrl)).toBe(unreadable);
  });

  it('should cancel while reading an existing entry and keep it intact', async () => {
    let blobRequested = false;
    let resolveBlob!: (blob: Blob) => void;
    const blobPromise = new Promise<Blob>((resolve) => {
      resolveBlob = resolve;
    });
    const existing = {
      headers: new Headers({ 'content-length': '3' }),
      clone: () => ({
        blob: () => {
          blobRequested = true;
          return blobPromise;
        },
      }),
    } as unknown as Response;
    cache.entries.set(track.audioUrl, existing);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const resultPromise = engine.download(track);
    await vi.waitFor(() => expect(blobRequested).toBe(true));

    expect(engine.cancel()).toBe(true);
    resolveBlob({ size: 3 } as Blob);

    await expect(resultPromise).resolves.toMatchObject({
      status: 'cancelled',
      loaded: 3,
      total: 3,
    });
    expect(engine.state()?.phase).toBe('cancelled');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(cache.put).not.toHaveBeenCalled();
    expect(cache.delete).not.toHaveBeenCalled();
    expect(cache.entries.get(track.audioUrl)).toBe(existing);
  });

  it('should use an entry that becomes available at the second verification', async () => {
    const existing = new Response(new Uint8Array([7, 7]), {
      headers: { 'content-length': '2' },
    });
    cache.entries.set(track.audioUrl, existing);
    // Absente à la première lecture, présente à la vérification avant écriture.
    cache.match.mockResolvedValueOnce(undefined).mockResolvedValueOnce(existing);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(new Uint8Array([1, 2, 3]))),
    );

    const result = await engine.download(track);

    expect(result).toMatchObject({
      status: 'completed',
      loaded: 2,
      total: 2,
      bytes: 2,
    });
    expect(engine.state()?.phase).toBe('completed');
    expect(cache.match).toHaveBeenCalledTimes(2);
    expect(cache.put).not.toHaveBeenCalled();
    expect(cache.delete).not.toHaveBeenCalled();
    expect(cache.entries.get(track.audioUrl)).toBe(existing);
  });

  it('should preserve an existing entry when cache.put fails after both verifications', async () => {
    const existing = new Response(new Uint8Array([9, 9, 9]));
    cache.entries.set(track.audioUrl, existing);
    // Simule une entrée apparue après la seconde vérification, dans la fenêtre
    // qui précède l'écriture : le moteur ne peut pas en prouver la propriété.
    cache.match.mockResolvedValue(undefined);
    cache.put.mockRejectedValueOnce(new Error('quota exceeded'));
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(new Uint8Array([1, 2, 3]))),
    );

    const result = await engine.download(track);

    expect(result.status).toBe('failed');
    expect(cache.match).toHaveBeenCalledTimes(2);
    expect(cache.put).toHaveBeenCalledTimes(1);
    expect(cache.delete).not.toHaveBeenCalled();
    expect(cache.entries.get(track.audioUrl)).toBe(existing);
  });

  it('should preserve an existing entry when cancelled during cache.put', async () => {
    const existing = new Response(new Uint8Array([9, 9, 9]));
    cache.entries.set(track.audioUrl, existing);
    cache.match.mockResolvedValue(undefined);
    let resolvePut!: () => void;
    cache.put.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolvePut = resolve;
        }),
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(new Uint8Array([1, 2, 3]))),
    );

    const resultPromise = engine.download(track);
    await vi.waitFor(() => expect(cache.put).toHaveBeenCalledTimes(1));

    expect(engine.cancel()).toBe(true);
    resolvePut();

    await expect(resultPromise).resolves.toMatchObject({ status: 'cancelled' });
    expect(cache.delete).not.toHaveBeenCalled();
    expect(cache.entries.get(track.audioUrl)).toBe(existing);
  });

  it('should reject an empty audio response without caching it', async () => {
    const body = controlledBody();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        responseWith(body.stream, {
          'content-type': 'audio/mpeg',
          'content-length': '0',
        }),
      ),
    );

    const resultPromise = engine.download(track);
    await vi.waitFor(() => expect(engine.state()?.phase).toBe('downloading'));
    body.close();

    const result = await resultPromise;

    expect(result).toMatchObject({ status: 'failed', loaded: 0, total: 0 });
    if (result.status === 'failed') {
      expect(result.error).toBeInstanceOf(DownloadIntegrityError);
    }
    expect(engine.state()?.phase).toBe('failed');
    expect(cache.put).not.toHaveBeenCalled();
    expect(cache.entries.has(track.audioUrl)).toBe(false);
  });

  it('should reject an HTML response without caching it', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('<html><body>Erreur du portail</body></html>', {
            headers: { 'content-type': 'text/html; charset=utf-8' },
          }),
      ),
    );

    const result = await engine.download(track);

    expect(result).toMatchObject({ status: 'failed', loaded: 0 });
    if (result.status === 'failed') {
      expect(result.error).toBeInstanceOf(DownloadIntegrityError);
    }
    expect(engine.state()?.phase).toBe('failed');
    expect(cache.put).not.toHaveBeenCalled();
    expect(cache.entries.has(track.audioUrl)).toBe(false);
  });

  it('should reject a 204 response without caching it', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 204 })),
    );

    const result = await engine.download(track);

    expect(result).toMatchObject({ status: 'failed', loaded: 0 });
    if (result.status === 'failed') {
      expect(result.error).toBeInstanceOf(DownloadIntegrityError);
    }
    expect(engine.state()?.phase).toBe('failed');
    expect(cache.put).not.toHaveBeenCalled();
    expect(cache.entries.has(track.audioUrl)).toBe(false);
  });

  it('should reject a 206 partial response without caching it', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(new Uint8Array([1, 2, 3]), {
            status: 206,
            headers: { 'content-type': 'audio/mpeg', 'content-length': '3' },
          }),
      ),
    );

    const result = await engine.download(track);

    expect(result).toMatchObject({ status: 'failed', loaded: 0 });
    if (result.status === 'failed') {
      expect(result.error).toBeInstanceOf(DownloadIntegrityError);
    }
    expect(engine.state()?.phase).toBe('failed');
    expect(cache.put).not.toHaveBeenCalled();
    expect(cache.entries.has(track.audioUrl)).toBe(false);
  });

  it('should accept a response with a valid audio MIME type', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(new Uint8Array([1, 2, 3]), {
            headers: { 'content-type': 'audio/mpeg' },
          }),
      ),
    );

    const result = await engine.download(track);

    expect(result).toMatchObject({ status: 'completed', loaded: 3, bytes: 3 });
    expect(engine.state()?.phase).toBe('completed');
    expect(cache.put).toHaveBeenCalledTimes(1);
    expect(cache.entries.get(track.audioUrl)?.headers.get('content-type')).toBe('audio/mpeg');
  });

  it('should reject a response with an unknown MIME type', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(new Uint8Array([1, 2, 3]), {
            headers: { 'content-type': 'application/x-unknown' },
          }),
      ),
    );

    const result = await engine.download(track);

    expect(result).toMatchObject({ status: 'failed', loaded: 0 });
    if (result.status === 'failed') {
      expect(result.error).toBeInstanceOf(DownloadIntegrityError);
    }
    expect(engine.state()?.phase).toBe('failed');
    expect(cache.put).not.toHaveBeenCalled();
    expect(cache.entries.has(track.audioUrl)).toBe(false);
  });

  it('should reject a body shorter than the announced Content-Length', async () => {
    const body = controlledBody();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        responseWith(body.stream, {
          'content-type': 'audio/mpeg',
          'content-length': '10',
        }),
      ),
    );

    const resultPromise = engine.download(track);
    await vi.waitFor(() => expect(engine.state()?.phase).toBe('downloading'));

    body.push(new Uint8Array([1, 2, 3, 4]));
    body.close();

    const result = await resultPromise;

    expect(result).toMatchObject({ status: 'failed', loaded: 4, total: 10 });
    if (result.status === 'failed') {
      expect(result.error).toBeInstanceOf(DownloadIntegrityError);
    }
    expect(engine.state()?.phase).toBe('failed');
    expect(cache.put).not.toHaveBeenCalled();
    expect(cache.entries.has(track.audioUrl)).toBe(false);
  });

  it('should reject a body longer than the announced Content-Length', async () => {
    const body = controlledBody();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        responseWith(body.stream, {
          'content-type': 'audio/mpeg',
          'content-length': '2',
        }),
      ),
    );

    const resultPromise = engine.download(track);
    await vi.waitFor(() => expect(engine.state()?.phase).toBe('downloading'));

    body.push(new Uint8Array([1, 2, 3, 4]));
    body.close();

    const result = await resultPromise;

    expect(result).toMatchObject({ status: 'failed', loaded: 4, total: 2 });
    if (result.status === 'failed') {
      expect(result.error).toBeInstanceOf(DownloadIntegrityError);
    }
    expect(engine.state()?.phase).toBe('failed');
    expect(cache.put).not.toHaveBeenCalled();
    expect(cache.entries.has(track.audioUrl)).toBe(false);
  });

  it('should not reject a length mismatch when Content-Encoding is present', async () => {
    const body = controlledBody();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        responseWith(body.stream, {
          'content-type': 'audio/mpeg',
          'content-length': '10',
          'content-encoding': 'gzip',
        }),
      ),
    );

    const resultPromise = engine.download(track);
    await vi.waitFor(() => expect(engine.state()?.phase).toBe('downloading'));

    body.push(new Uint8Array([1, 2, 3, 4]));
    body.close();

    await expect(resultPromise).resolves.toMatchObject({
      status: 'completed',
      loaded: 4,
      total: 10,
      bytes: 4,
    });
    expect(engine.state()?.phase).toBe('completed');
    expect(cache.put).toHaveBeenCalledTimes(1);
  });

  it('should re-download after removing a provably invalid preexisting cache entry', async () => {
    const existing = new Response('<html><body>Erreur</body></html>', {
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
    cache.entries.set(track.audioUrl, existing);
    const fetchMock = vi.fn(
      async () =>
        new Response(new Uint8Array([1, 2, 3]), {
          headers: { 'content-type': 'audio/mpeg', 'content-length': '3' },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await engine.download(track);

    expect(result).toMatchObject({
      status: 'completed',
      loaded: 3,
      total: 3,
      bytes: 3,
    });
    expect(engine.state()?.phase).toBe('completed');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cache.delete).toHaveBeenCalledWith(track.audioUrl);
    expect(cache.put).toHaveBeenCalledTimes(1);
    expect(cache.entries.get(track.audioUrl)).not.toBe(existing);
    expect(cache.entries.get(track.audioUrl)?.headers.get('content-type')).toBe('audio/mpeg');
  });

  it('should keep a valid preexisting cache entry with an audio MIME type', async () => {
    const existing = new Response(new Uint8Array([1, 2, 3]), {
      headers: { 'content-type': 'audio/mpeg', 'content-length': '3' },
    });
    cache.entries.set(track.audioUrl, existing);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const result = await engine.download(track);

    expect(result).toMatchObject({
      status: 'completed',
      loaded: 3,
      total: 3,
      bytes: 3,
    });
    expect(engine.state()?.phase).toBe('completed');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(cache.put).not.toHaveBeenCalled();
    expect(cache.delete).not.toHaveBeenCalled();
    expect(cache.entries.get(track.audioUrl)).toBe(existing);
  });

  it('should re-download after removing an empty preexisting cache entry', async () => {
    const existing = new Response(new Uint8Array(0), {
      headers: { 'content-type': 'audio/mpeg' },
    });
    cache.entries.set(track.audioUrl, existing);
    const fetchMock = vi.fn(
      async () =>
        new Response(new Uint8Array([1, 2]), {
          headers: { 'content-type': 'audio/mpeg', 'content-length': '2' },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await engine.download(track);

    expect(result).toMatchObject({
      status: 'completed',
      loaded: 2,
      total: 2,
      bytes: 2,
    });
    expect(engine.state()?.phase).toBe('completed');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cache.delete).toHaveBeenCalledWith(track.audioUrl);
    expect(cache.put).toHaveBeenCalledTimes(1);
    expect(cache.entries.get(track.audioUrl)).not.toBe(existing);
  });

  it('should re-download after removing a preexisting entry with inconsistent Content-Length', async () => {
    const existing = new Response(new Uint8Array([1, 2, 3]), {
      headers: { 'content-type': 'audio/mpeg', 'content-length': '5' },
    });
    cache.entries.set(track.audioUrl, existing);
    const fetchMock = vi.fn(
      async () =>
        new Response(new Uint8Array([4, 5, 6, 7]), {
          headers: { 'content-type': 'audio/mpeg', 'content-length': '4' },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await engine.download(track);

    expect(result).toMatchObject({
      status: 'completed',
      loaded: 4,
      total: 4,
      bytes: 4,
    });
    expect(engine.state()?.phase).toBe('completed');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cache.delete).toHaveBeenCalledWith(track.audioUrl);
    expect(cache.put).toHaveBeenCalledTimes(1);
    expect(cache.entries.get(track.audioUrl)).not.toBe(existing);
  });

  it('should re-download an invalid shared URL once for all subscribed tracks', async () => {
    const sharedUrl = 'https://example.com/shared-invalid.mp3';
    const first = makeTrack(1, sharedUrl);
    const second = makeTrack(2, sharedUrl);
    const existing = new Response('<html></html>', {
      headers: { 'content-type': 'text/html' },
    });
    cache.entries.set(sharedUrl, existing);
    const fetchMock = vi.fn(
      async () =>
        new Response(new Uint8Array([1, 2, 3]), {
          headers: { 'content-type': 'audio/mpeg', 'content-length': '3' },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const [firstResult, secondResult] = await Promise.all([
      engine.download(first),
      engine.download(second),
    ]);

    expect(firstResult).toMatchObject({ status: 'completed', loaded: 3, bytes: 3 });
    expect(secondResult).toMatchObject({ status: 'completed', loaded: 3, bytes: 3 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cache.delete).toHaveBeenCalledTimes(1);
    expect(cache.delete).toHaveBeenCalledWith(sharedUrl);
    expect(cache.put).toHaveBeenCalledTimes(1);
    expect(cache.entries.get(sharedUrl)?.headers.get('content-type')).toBe('audio/mpeg');
  });

  it('should retry a stream read error before failing without caching', async () => {
    vi.useFakeTimers();
    const bodies: ControlledBody[] = [];
    const fetchMock = vi.fn(async () => {
      const body = controlledBody();
      bodies.push(body);
      return responseWith(body.stream);
    });
    vi.stubGlobal('fetch', fetchMock);

    const resultPromise = engine.download(track);
    await vi.advanceTimersByTimeAsync(0);

    bodies[0].push(new Uint8Array([1, 2]));
    await vi.advanceTimersByTimeAsync(0);
    expect(engine.state()?.loaded).toBe(2);
    bodies[0].error(new Error('stream failure'));

    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(500);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    bodies[1].error(new Error('stream failure'));
    await vi.advanceTimersByTimeAsync(0);

    await vi.advanceTimersByTimeAsync(1_500);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    bodies[2].error(new Error('stream failure'));
    await vi.advanceTimersByTimeAsync(0);

    const result = await resultPromise;

    expect(result).toMatchObject({ status: 'failed', loaded: 0 });
    if (result.status === 'failed') {
      expect(result.error).toBeInstanceOf(DownloadNetworkError);
    }
    expect(engine.state()?.phase).toBe('failed');
    expect(cache.put).not.toHaveBeenCalled();
    expect(cache.entries.has(track.audioUrl)).toBe(false);
  });

  it('should start independent transfers concurrently', async () => {
    const firstBody = controlledBody();
    const secondBody = controlledBody();
    const bodies = new Map<string, ControlledBody>([
      [track.audioUrl, firstBody],
      [otherTrack.audioUrl, secondBody],
    ]);
    const fetchMock = vi.fn(async (url: string) => responseWith(bodies.get(String(url))!.stream));
    vi.stubGlobal('fetch', fetchMock);

    const first = engine.download(track);
    const second = engine.download(otherTrack);

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(engine.stateFor(track)?.phase).toBe('downloading');
    expect(engine.stateFor(otherTrack)?.phase).toBe('downloading');

    firstBody.push(new Uint8Array([1]));
    firstBody.close();
    secondBody.push(new Uint8Array([2]));
    secondBody.close();

    await expect(first).resolves.toMatchObject({ status: 'completed', loaded: 1 });
    await expect(second).resolves.toMatchObject({ status: 'completed', loaded: 1 });
  });

  it('should limit active transfers to three and start queued work in FIFO order', async () => {
    const tracks = [makeTrack(1), makeTrack(2), makeTrack(3), makeTrack(4), makeTrack(5)];
    const { bodies, fetchMock } = controlledFetch();
    vi.stubGlobal('fetch', fetchMock);

    const results = tracks.map((candidate) => engine.download(candidate));

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      tracks[0].audioUrl,
      tracks[1].audioUrl,
      tracks[2].audioUrl,
    ]);
    expect(engine.stateFor(tracks[0])?.phase).toBe('downloading');
    expect(engine.stateFor(tracks[1])?.phase).toBe('downloading');
    expect(engine.stateFor(tracks[2])?.phase).toBe('downloading');
    expect(engine.stateFor(tracks[3])?.phase).toBe('queued');
    expect(engine.stateFor(tracks[4])?.phase).toBe('queued');

    const firstBody = bodies.get(tracks[0].audioUrl)!;
    firstBody.push(new Uint8Array([1]));
    firstBody.close();
    await expect(results[0]).resolves.toMatchObject({ status: 'completed', loaded: 1 });

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      tracks[0].audioUrl,
      tracks[1].audioUrl,
      tracks[2].audioUrl,
      tracks[3].audioUrl,
    ]);
    expect(engine.stateFor(tracks[3])?.phase).toBe('downloading');
    expect(engine.stateFor(tracks[4])?.phase).toBe('queued');

    engine.cancel();
    await Promise.all(results);
  });

  it('should never exceed three active transfers', async () => {
    const tracks = [makeTrack(1), makeTrack(2), makeTrack(3), makeTrack(4)];
    const { fetchMock } = controlledFetch();
    vi.stubGlobal('fetch', fetchMock);

    const results = tracks.map((candidate) => engine.download(candidate));

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(engine.stateFor(tracks[3])?.phase).toBe('queued');

    engine.cancel();
    await Promise.all(results);
  });

  it('should share a single transfer for duplicate download requests', async () => {
    const body = controlledBody();
    const fetchMock = vi.fn(async () => responseWith(body.stream, { 'content-length': '2' }));
    vi.stubGlobal('fetch', fetchMock);

    const first = engine.download(track);
    const second = engine.download(track);

    expect(second).toBe(first);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    body.push(new Uint8Array([1, 2]));
    body.close();

    await expect(first).resolves.toMatchObject({ status: 'completed', loaded: 2, bytes: 2 });
    await expect(second).resolves.toMatchObject({ status: 'completed', loaded: 2, bytes: 2 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cache.put).toHaveBeenCalledTimes(1);
  });

  it('should download a shared URL only once for different tracks', async () => {
    const sharedUrl = 'https://example.com/shared.mp3';
    const firstTrack = makeTrack(1, sharedUrl);
    const secondTrack = makeTrack(2, sharedUrl);
    const body = controlledBody();
    const fetchMock = vi.fn(async () => responseWith(body.stream, { 'content-length': '2' }));
    vi.stubGlobal('fetch', fetchMock);

    const first = engine.download(firstTrack);
    const second = engine.download(secondTrack);

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    body.push(new Uint8Array([7, 8]));
    body.close();

    await expect(first).resolves.toMatchObject({
      status: 'completed',
      trackKey: 'preches:preche-1',
      audioUrl: sharedUrl,
      bytes: 2,
    });
    await expect(second).resolves.toMatchObject({
      status: 'completed',
      trackKey: 'preches:preche-2',
      audioUrl: sharedUrl,
      bytes: 2,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cache.put).toHaveBeenCalledTimes(1);
    expect(engine.stateFor(firstTrack)?.phase).toBe('completed');
    expect(engine.stateFor(secondTrack)?.phase).toBe('completed');
  });

  it('should reject a conflicting URL for the same track instead of merging', async () => {
    const body = controlledBody();
    const fetchMock = vi.fn(async () => responseWith(body.stream));
    vi.stubGlobal('fetch', fetchMock);

    const first = engine.download(track);
    await vi.waitFor(() => expect(engine.stateFor(track)?.phase).toBe('downloading'));

    const result = await engine.download(makeTrack(1, 'https://example.com/conflict.mp3'));

    expect(result).toMatchObject({
      status: 'failed',
      loaded: 0,
      audioUrl: 'https://example.com/conflict.mp3',
    });
    if (result.status === 'failed') {
      expect(result.error).toBeInstanceOf(DownloadTrackConflictError);
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(engine.stateFor(track)?.phase).toBe('downloading');

    body.push(new Uint8Array([1]));
    body.close();
    await expect(first).resolves.toMatchObject({ status: 'completed', loaded: 1 });
  });

  it('should cancel a queued request without starting it', async () => {
    const tracks = [makeTrack(1), makeTrack(2), makeTrack(3), makeTrack(4)];
    const { bodies, fetchMock } = controlledFetch();
    vi.stubGlobal('fetch', fetchMock);

    const results = tracks.map((candidate) => engine.download(candidate));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(engine.stateFor(tracks[3])?.phase).toBe('queued');

    expect(engine.cancel(tracks[3])).toBe(true);
    await expect(results[3]).resolves.toMatchObject({ status: 'cancelled', loaded: 0 });
    expect(engine.stateFor(tracks[3])?.phase).toBe('cancelled');
    expect(fetchMock).toHaveBeenCalledTimes(3);

    const firstBody = bodies.get(tracks[0].audioUrl)!;
    firstBody.push(new Uint8Array([1]));
    firstBody.close();
    await expect(results[0]).resolves.toMatchObject({ status: 'completed' });

    // Libérer une place ne doit pas démarrer une demande annulée.
    expect(fetchMock).toHaveBeenCalledTimes(3);

    engine.cancel();
    await Promise.all(results);
  });

  it('should keep a shared transfer running when only one subscriber cancels', async () => {
    const sharedUrl = 'https://example.com/shared-cancel.mp3';
    const firstTrack = makeTrack(1, sharedUrl);
    const secondTrack = makeTrack(2, sharedUrl);
    const body = controlledBody();
    const fetchMock = vi.fn(async () => responseWith(body.stream, { 'content-length': '4' }));
    vi.stubGlobal('fetch', fetchMock);

    const first = engine.download(firstTrack);
    const second = engine.download(secondTrack);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    body.push(new Uint8Array([1, 2]));
    await vi.waitFor(() => expect(engine.stateFor(secondTrack)?.loaded).toBe(2));

    expect(engine.cancel(firstTrack)).toBe(true);
    await expect(first).resolves.toMatchObject({ status: 'cancelled', loaded: 2 });
    expect(engine.stateFor(firstTrack)?.phase).toBe('cancelled');
    expect(engine.stateFor(secondTrack)?.phase).toBe('downloading');

    body.push(new Uint8Array([3, 4]));
    body.close();

    await expect(second).resolves.toMatchObject({ status: 'completed', loaded: 4 });
    expect(engine.stateFor(secondTrack)?.phase).toBe('completed');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cache.put).toHaveBeenCalledTimes(1);
  });

  it('should abort a shared transfer when its last subscriber cancels', async () => {
    const sharedUrl = 'https://example.com/shared-abort.mp3';
    const firstTrack = makeTrack(1, sharedUrl);
    const secondTrack = makeTrack(2, sharedUrl);
    const body = controlledBody();
    const fetchMock = vi.fn(async () => responseWith(body.stream, { 'content-length': '10' }));
    vi.stubGlobal('fetch', fetchMock);

    const first = engine.download(firstTrack);
    const second = engine.download(secondTrack);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    expect(engine.cancel(firstTrack)).toBe(true);
    await expect(first).resolves.toMatchObject({ status: 'cancelled' });
    expect(engine.stateFor(secondTrack)?.phase).toBe('downloading');

    expect(engine.cancel(secondTrack)).toBe(true);
    await expect(second).resolves.toMatchObject({ status: 'cancelled' });
    expect(engine.stateFor(secondTrack)?.phase).toBe('cancelled');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cache.put).not.toHaveBeenCalled();
    expect(cache.delete).not.toHaveBeenCalled();
    expect(cache.entries.has(sharedUrl)).toBe(false);
  });

  it('should create a new job when the same URL is requested during an aborted job finalization', async () => {
    const sharedUrl = 'https://example.com/reused-after-abort.mp3';
    const firstTrack = makeTrack(1, sharedUrl);
    const secondTrack = makeTrack(2, sharedUrl);
    const firstBody = controlledBody();
    const secondBody = controlledBody();
    let fetchCount = 0;
    const fetchMock = vi.fn(async () => {
      const body = fetchCount++ === 0 ? firstBody : secondBody;
      return responseWith(body.stream, { 'content-length': '2' });
    });
    vi.stubGlobal('fetch', fetchMock);

    const first = engine.download(firstTrack);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    expect(engine.cancel(firstTrack)).toBe(true);

    // L'ancien job est annulé mais pas encore finalisé : la nouvelle demande
    // ne doit pas le rejoindre et doit rester en file.
    const second = engine.download(secondTrack);
    expect(engine.stateFor(secondTrack)?.phase).toBe('queued');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await expect(first).resolves.toMatchObject({ status: 'cancelled' });

    // Le slot de l'ancien job est libéré, puis la nouvelle demande démarre.
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(engine.stateFor(secondTrack)?.phase).toBe('downloading');

    secondBody.push(new Uint8Array([4, 2]));
    secondBody.close();

    await expect(second).resolves.toMatchObject({ status: 'completed', loaded: 2, bytes: 2 });
    expect(engine.stateFor(secondTrack)?.phase).toBe('completed');
    expect(engine.stateFor(firstTrack)?.phase).toBe('cancelled');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('should not let an old cache-read callback overwrite a newer generation state', async () => {
    let blobCalls = 0;
    let resolveFirstBlob!: (blob: Blob) => void;
    let resolveSecondBlob!: (blob: Blob) => void;
    const firstBlob = new Promise<Blob>((resolve) => {
      resolveFirstBlob = resolve;
    });
    const secondBlob = new Promise<Blob>((resolve) => {
      resolveSecondBlob = resolve;
    });
    const existing = {
      headers: new Headers({ 'content-length': '3' }),
      clone: () => ({
        blob: () => {
          blobCalls += 1;
          return blobCalls === 1 ? firstBlob : secondBlob;
        },
      }),
    } as unknown as Response;
    cache.entries.set(track.audioUrl, existing);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const first = engine.download(track);
    await vi.waitFor(() => expect(blobCalls).toBe(1));

    expect(engine.cancel(track)).toBe(true);
    const second = engine.download(track);
    expect(engine.stateFor(track)?.phase).toBe('queued');

    resolveFirstBlob({ size: 3 } as Blob);

    await expect(first).resolves.toMatchObject({ status: 'cancelled', loaded: 3 });
    await vi.waitFor(() => expect(blobCalls).toBe(2));

    // L'ancien callback ne doit pas avoir écrasé l'état de la nouvelle demande.
    expect(engine.stateFor(track)?.phase).toBe('downloading');

    resolveSecondBlob({ size: 3 } as Blob);

    await expect(second).resolves.toMatchObject({ status: 'completed', loaded: 3, bytes: 3 });
    expect(engine.stateFor(track)?.phase).toBe('completed');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(cache.put).not.toHaveBeenCalled();
    expect(cache.delete).not.toHaveBeenCalled();
    expect(cache.entries.get(track.audioUrl)).toBe(existing);
  });

  it('should not let an old cache-read callback overwrite a newer request with another URL', async () => {
    let blobRequested = false;
    let resolveBlob!: (blob: Blob) => void;
    const blobPromise = new Promise<Blob>((resolve) => {
      resolveBlob = resolve;
    });
    const existing = {
      headers: new Headers({ 'content-length': '3' }),
      clone: () => ({
        blob: () => {
          blobRequested = true;
          return blobPromise;
        },
      }),
    } as unknown as Response;
    cache.entries.set(track.audioUrl, existing);

    const replacement = makeTrack(1, 'https://example.com/replacement.mp3');
    const body = controlledBody();
    const fetchMock = vi.fn(async () => responseWith(body.stream, { 'content-length': '2' }));
    vi.stubGlobal('fetch', fetchMock);

    const first = engine.download(track);
    await vi.waitFor(() => expect(blobRequested).toBe(true));

    expect(engine.cancel(track)).toBe(true);
    const second = engine.download(replacement);

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(engine.stateFor(track)?.phase).toBe('downloading');

    resolveBlob({ size: 3 } as Blob);
    await expect(first).resolves.toMatchObject({ status: 'cancelled', loaded: 3 });

    // L'URL différente n'est pas fusionnée et son état reste intact.
    expect(engine.stateFor(track)?.phase).toBe('downloading');

    body.push(new Uint8Array([1, 2]));
    body.close();

    await expect(second).resolves.toMatchObject({ status: 'completed', loaded: 2, bytes: 2 });
    expect(engine.stateFor(track)?.phase).toBe('completed');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('should expose the state of a given track only', async () => {
    const body = controlledBody();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => responseWith(body.stream)),
    );

    const resultPromise = engine.download(track);
    await vi.waitFor(() => expect(engine.state()?.phase).toBe('downloading'));

    expect(engine.stateFor(track)).toMatchObject({ trackKey: 'preches:preche-1' });
    expect(engine.stateFor(otherTrack)).toBeNull();

    body.close();
    await resultPromise;
  });

  it('should fail after connection timeouts when fetch never resolves', async () => {
    vi.useFakeTimers();
    const fetchMock = neverResolvingFetch();
    vi.stubGlobal('fetch', fetchMock);

    const resultPromise = engine.download(track);
    await vi.advanceTimersByTimeAsync(0);
    expect(engine.state()?.phase).toBe('downloading');

    await exhaustTimeouts(AUDIO_CONNECT_TIMEOUT_MS);

    const result = await resultPromise;

    expect(result).toMatchObject({ status: 'failed', loaded: 0 });
    if (result.status === 'failed') {
      expect(result.error).toBeInstanceOf(DownloadTimeoutError);
      expect((result.error as DownloadTimeoutError).phase).toBe('connection');
      expect((result.error as DownloadTimeoutError).timeoutMs).toBe(AUDIO_CONNECT_TIMEOUT_MS);
    }
    expect(engine.state()?.phase).toBe('failed');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(cache.put).not.toHaveBeenCalled();
  });

  it('should fail after stream idle timeouts when no chunk arrives', async () => {
    vi.useFakeTimers();
    const { fetchMock } = controlledFetch();
    vi.stubGlobal('fetch', fetchMock);

    const resultPromise = engine.download(track);
    await vi.advanceTimersByTimeAsync(0);
    expect(engine.state()?.phase).toBe('downloading');

    await exhaustTimeouts(AUDIO_STREAM_IDLE_TIMEOUT_MS);

    const result = await resultPromise;

    expect(result).toMatchObject({ status: 'failed', loaded: 0 });
    if (result.status === 'failed') {
      expect(result.error).toBeInstanceOf(DownloadTimeoutError);
      // Avec la nouvelle politique, le timeout idle prenne le pas sur le timeout
      // de connexion : c'est le mécanisme spécifique à la lecture audio.
      expect((result.error as DownloadTimeoutError).phase).toBe('stream');
      expect((result.error as DownloadTimeoutError).timeoutMs).toBe(AUDIO_STREAM_IDLE_TIMEOUT_MS);
    }
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(cache.put).not.toHaveBeenCalled();
  });

  it('should report progress from the last attempt when the stream times out after chunks', async () => {
    vi.useFakeTimers();
    const bodies: ControlledBody[] = [];
    const fetchMock = vi.fn(async () => {
      const body = controlledBody();
      bodies.push(body);
      return responseWith(body.stream);
    });
    vi.stubGlobal('fetch', fetchMock);

    const resultPromise = engine.download(track);
    await vi.advanceTimersByTimeAsync(0);

    bodies[0].push(new Uint8Array([1, 2]));
    await vi.advanceTimersByTimeAsync(0);
    expect(engine.state()?.loaded).toBe(2);
    await vi.advanceTimersByTimeAsync(AUDIO_STREAM_IDLE_TIMEOUT_MS);
    await vi.advanceTimersByTimeAsync(500);

    bodies[1].push(new Uint8Array([3, 4, 5]));
    await vi.advanceTimersByTimeAsync(0);
    expect(engine.state()?.loaded).toBe(3);
    await vi.advanceTimersByTimeAsync(AUDIO_STREAM_IDLE_TIMEOUT_MS);
    await vi.advanceTimersByTimeAsync(1_500);

    bodies[2].push(new Uint8Array([6, 7, 8, 9]));
    await vi.advanceTimersByTimeAsync(0);
    expect(engine.state()?.loaded).toBe(4);
    await vi.advanceTimersByTimeAsync(AUDIO_STREAM_IDLE_TIMEOUT_MS);

    const result = await resultPromise;

    expect(result).toMatchObject({ status: 'failed', loaded: 4 });
    if (result.status === 'failed') {
      expect(result.error).toBeInstanceOf(DownloadTimeoutError);
      // Avec la nouvelle politique, le timeout idle prenne le pas.
      expect((result.error as DownloadTimeoutError).phase).toBe('stream');
    }
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(cache.put).not.toHaveBeenCalled();
  });

  it('should distinguish a user cancellation from a connection timeout', async () => {
    vi.useFakeTimers();
    const fetchMock = neverResolvingFetch();
    vi.stubGlobal('fetch', fetchMock);

    const resultPromise = engine.download(track);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    expect(engine.cancel(track)).toBe(true);
    await expect(resultPromise).resolves.toMatchObject({ status: 'cancelled', loaded: 0 });
    expect(engine.state()?.phase).toBe('cancelled');

    await vi.advanceTimersByTimeAsync(AUDIO_CONNECT_TIMEOUT_MS * 4);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cache.put).not.toHaveBeenCalled();
  });

  it('should retry a network error and complete on the next attempt', async () => {
    vi.useFakeTimers();
    let calls = 0;
    const fetchMock = vi.fn(async () => {
      calls += 1;

      if (calls === 1) {
        throw new TypeError('Failed to fetch');
      }

      return new Response(new Uint8Array([1, 2]), {
        headers: { 'content-type': 'audio/mpeg', 'content-length': '2' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const resultPromise = engine.download(track);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(500);

    await expect(resultPromise).resolves.toMatchObject({
      status: 'completed',
      loaded: 2,
      total: 2,
      bytes: 2,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(cache.put).toHaveBeenCalledTimes(1);
  });

  it('should retry a 503 response and complete on the next attempt', async () => {
    vi.useFakeTimers();
    let calls = 0;
    const fetchMock = vi.fn(async () => {
      calls += 1;

      if (calls === 1) {
        return new Response('indisponible', { status: 503 });
      }

      return new Response(new Uint8Array([4, 5]), {
        headers: { 'content-type': 'audio/mpeg', 'content-length': '2' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const resultPromise = engine.download(track);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(500);

    await expect(resultPromise).resolves.toMatchObject({ status: 'completed', loaded: 2 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(cache.put).toHaveBeenCalledTimes(1);
  });

  it('should not retry an integrity error', async () => {
    const fetchMock = vi.fn(
      async () => new Response('<html></html>', { headers: { 'content-type': 'text/html' } }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await engine.download(track);

    expect(result).toMatchObject({ status: 'failed', loaded: 0 });
    if (result.status === 'failed') {
      expect(result.error).toBeInstanceOf(DownloadIntegrityError);
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cache.put).not.toHaveBeenCalled();
  });

  it('should retry a stream read error and complete on the next attempt', async () => {
    vi.useFakeTimers();
    const bodies: ControlledBody[] = [];
    const fetchMock = vi.fn(async () => {
      const body = controlledBody();
      bodies.push(body);
      return responseWith(body.stream);
    });
    vi.stubGlobal('fetch', fetchMock);

    const resultPromise = engine.download(track);
    await vi.advanceTimersByTimeAsync(0);

    bodies[0].push(new Uint8Array([1]));
    await vi.advanceTimersByTimeAsync(0);
    bodies[0].error(new Error('stream failure'));
    await vi.advanceTimersByTimeAsync(0);

    await vi.advanceTimersByTimeAsync(500);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    bodies[1].push(new Uint8Array([7, 8]));
    bodies[1].close();

    await expect(resultPromise).resolves.toMatchObject({
      status: 'completed',
      loaded: 2,
      bytes: 2,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(cache.put).toHaveBeenCalledTimes(1);
  });

  it('should cancel during the retry backoff without another attempt', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    vi.stubGlobal('fetch', fetchMock);

    const resultPromise = engine.download(track);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    expect(engine.cancel(track)).toBe(true);
    await expect(resultPromise).resolves.toMatchObject({ status: 'cancelled', loaded: 0 });

    await vi.advanceTimersByTimeAsync(2_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(engine.state()?.phase).toBe('cancelled');
    expect(cache.put).not.toHaveBeenCalled();
  });

  it('should keep a shared retry alive when only one subscriber cancels', async () => {
    vi.useFakeTimers();
    const sharedUrl = 'https://example.com/shared-retry.mp3';
    const firstTrack = makeTrack(1, sharedUrl);
    const secondTrack = makeTrack(2, sharedUrl);
    let calls = 0;
    const fetchMock = vi.fn(async () => {
      calls += 1;

      if (calls === 1) {
        throw new TypeError('Failed to fetch');
      }

      return new Response(new Uint8Array([1, 2]), {
        headers: { 'content-type': 'audio/mpeg', 'content-length': '2' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const first = engine.download(firstTrack);
    const second = engine.download(secondTrack);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    expect(engine.cancel(firstTrack)).toBe(true);
    await expect(first).resolves.toMatchObject({ status: 'cancelled' });
    expect(engine.stateFor(secondTrack)?.phase).toBe('downloading');

    await vi.advanceTimersByTimeAsync(500);

    await expect(second).resolves.toMatchObject({ status: 'completed', loaded: 2, bytes: 2 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(cache.put).toHaveBeenCalledTimes(1);
    expect(engine.stateFor(firstTrack)?.phase).toBe('cancelled');
    expect(engine.stateFor(secondTrack)?.phase).toBe('completed');
  });

  it('should cancel the shared retry backoff when the last subscriber cancels', async () => {
    vi.useFakeTimers();
    const sharedUrl = 'https://example.com/shared-retry-abort.mp3';
    const firstTrack = makeTrack(1, sharedUrl);
    const secondTrack = makeTrack(2, sharedUrl);
    const fetchMock = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    vi.stubGlobal('fetch', fetchMock);

    const first = engine.download(firstTrack);
    const second = engine.download(secondTrack);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    expect(engine.cancel(firstTrack)).toBe(true);
    await expect(first).resolves.toMatchObject({ status: 'cancelled' });
    expect(engine.stateFor(secondTrack)?.phase).toBe('downloading');

    expect(engine.cancel(secondTrack)).toBe(true);
    await expect(second).resolves.toMatchObject({ status: 'cancelled' });

    await vi.advanceTimersByTimeAsync(2_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cache.put).not.toHaveBeenCalled();
  });

  it('should release a slot after a timeout and start the queued job', async () => {
    vi.useFakeTimers();
    const tracks = [makeTrack(1), makeTrack(2), makeTrack(3), makeTrack(4)];
    const fetchMock = vi.fn((url: string, init: RequestInit) => {
      if (String(url) === tracks[3].audioUrl) {
        return Promise.resolve(
          new Response(new Uint8Array([4]), {
            headers: { 'content-type': 'audio/mpeg', 'content-length': '1' },
          }),
        );
      }

      return new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(abortError()));
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const results = tracks.map((candidate) => engine.download(candidate));
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(engine.stateFor(tracks[3])?.phase).toBe('queued');

    await exhaustTimeouts(AUDIO_CONNECT_TIMEOUT_MS);

    await expect(results[3]).resolves.toMatchObject({ status: 'completed', loaded: 1 });
    const firstThree = await Promise.all(results.slice(0, 3));
    expect(firstThree.every((result) => result.status === 'failed')).toBe(true);
    expect(engine.stateFor(tracks[3])?.phase).toBe('completed');
  });

  it('should start a new transfer on the same URL after a timeout', async () => {
    vi.useFakeTimers();
    let calls = 0;
    const fetchMock = vi.fn((_url: string, init: RequestInit) => {
      calls += 1;

      if (calls <= 3) {
        return new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(abortError()));
        });
      }

      return Promise.resolve(
        new Response(new Uint8Array([9]), {
          headers: { 'content-type': 'audio/mpeg', 'content-length': '1' },
        }),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const first = engine.download(track);
    await vi.advanceTimersByTimeAsync(0);
    await exhaustTimeouts(AUDIO_CONNECT_TIMEOUT_MS);

    await expect(first).resolves.toMatchObject({ status: 'failed' });
    expect(fetchMock).toHaveBeenCalledTimes(3);

    const second = engine.download(track);
    await vi.advanceTimersByTimeAsync(0);

    await expect(second).resolves.toMatchObject({ status: 'completed', loaded: 1, bytes: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(engine.state()?.phase).toBe('completed');
  });

  it('should use a cache entry that appears during the retry backoff', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    vi.stubGlobal('fetch', fetchMock);

    const resultPromise = engine.download(track);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const existing = new Response(new Uint8Array([1, 2, 3]), {
      headers: { 'content-type': 'audio/mpeg', 'content-length': '3' },
    });
    cache.entries.set(track.audioUrl, existing);

    await vi.advanceTimersByTimeAsync(500);

    await expect(resultPromise).resolves.toMatchObject({
      status: 'completed',
      loaded: 3,
      total: 3,
      bytes: 3,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cache.put).not.toHaveBeenCalled();
  });

  it('should not let a draining URL block an independent queued job', async () => {
    const xUrl = 'https://example.com/draining.mp3';
    const xFirst = makeTrack(1, xUrl);
    const xSecond = makeTrack(2, xUrl);
    const yTrack = makeTrack(3);

    let blobRequested = 0;
    let resolveBlob!: (blob: Blob) => void;
    const blobPromise = new Promise<Blob>((resolve) => {
      resolveBlob = resolve;
    });
    const existing = {
      headers: new Headers({ 'content-type': 'audio/mpeg', 'content-length': '2' }),
      clone: () => ({
        blob: () => {
          blobRequested += 1;
          return blobRequested === 1 ? blobPromise : Promise.resolve({ size: 2 } as Blob);
        },
      }),
    } as unknown as Response;
    cache.entries.set(xUrl, existing);

    const yBody = controlledBody();
    const fetchMock = vi.fn(async () => responseWith(yBody.stream, { 'content-length': '1' }));
    vi.stubGlobal('fetch', fetchMock);

    const first = engine.download(xFirst);
    await vi.waitFor(() => expect(blobRequested).toBe(1));

    expect(engine.cancel(xFirst)).toBe(true);

    const second = engine.download(xSecond);
    expect(engine.stateFor(xSecond)?.phase).toBe('queued');

    const third = engine.download(yTrack);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(engine.stateFor(yTrack)?.phase).toBe('downloading');
    expect(engine.stateFor(xSecond)?.phase).toBe('queued');

    yBody.push(new Uint8Array([1]));
    yBody.close();
    await expect(third).resolves.toMatchObject({ status: 'completed', loaded: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    resolveBlob({ size: 2 } as Blob);

    await expect(first).resolves.toMatchObject({ status: 'cancelled', loaded: 2 });
    await expect(second).resolves.toMatchObject({ status: 'completed', loaded: 2, bytes: 2 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('should leave no timer after a successful download', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(new Uint8Array([1]), {
            headers: { 'content-type': 'audio/mpeg', 'content-length': '1' },
          }),
      ),
    );

    const result = await engine.download(track);

    expect(result.status).toBe('completed');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should leave no timer after a definitive failure', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('introuvable', { status: 404 })),
    );

    const result = await engine.download(track);

    expect(result.status).toBe('failed');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should leave no timer after cancellation', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', neverResolvingFetch());

    const resultPromise = engine.download(track);
    await vi.advanceTimersByTimeAsync(0);

    engine.cancel(track);
    await resultPromise;
    await vi.advanceTimersByTimeAsync(0);

    expect(vi.getTimerCount()).toBe(0);
  });

  /** Vérifie que les erreurs réseau (DownloadNetworkError) déclenchent un retry. */
  it('should retry on DownloadNetworkError', async () => {
    vi.useFakeTimers();
    let calls = 0;
    const fetchMock = vi.fn(async () => {
      calls += 1;
      if (calls === 1) {
        throw new DownloadNetworkError('Erreur réseau simulée.');
      }
      return new Response(new Uint8Array([1, 2]), {
        headers: { 'content-type': 'audio/mpeg', 'content-length': '2' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const resultPromise = engine.download(track);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(500);

    await expect(resultPromise).resolves.toMatchObject({
      status: 'completed',
      loaded: 2,
      total: 2,
      bytes: 2,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(cache.put).toHaveBeenCalledTimes(1);
  });

  /** Vérifie qu'une AbortError levée par fetch() n'est jamais retentée. */
  it('should not retry an AbortError raised by fetch', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () => {
      throw abortError();
    });
    vi.stubGlobal('fetch', fetchMock);

    const resultPromise = engine.download(track);
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(2_000);

    const result = await resultPromise;

    expect(result).toMatchObject({ status: 'failed', loaded: 0 });
    if (result.status === 'failed') {
      expect((result.error as Error).name).toBe('AbortError');
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cache.put).not.toHaveBeenCalled();
    expect(cache.entries.has(track.audioUrl)).toBe(false);
  });

  /** Vérifie qu'une annulation pendant une tentative n'est jamais retentée. */
  it('should not retry when the user cancels during an attempt', async () => {
    vi.useFakeTimers();
    const fetchMock = neverResolvingFetch();
    vi.stubGlobal('fetch', fetchMock);

    const resultPromise = engine.download(track);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    expect(engine.cancel(track)).toBe(true);
    await expect(resultPromise).resolves.toMatchObject({ status: 'cancelled', loaded: 0 });
    expect(engine.state()?.phase).toBe('cancelled');

    await vi.advanceTimersByTimeAsync(2_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cache.put).not.toHaveBeenCalled();
  });

  /** Vérifie qu'un TypeError générique hors fetch n'est pas retenté. */
  it('should not retry a generic TypeError raised outside fetch', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(
      async () =>
        ({
          status: 200,
          ok: true,
          headers: new Headers({ 'content-type': 'audio/mpeg' }),
          body: {
            getReader() {
              throw new TypeError('generic failure');
            },
          },
        }) as unknown as Response,
    );
    vi.stubGlobal('fetch', fetchMock);

    const resultPromise = engine.download(track);
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(2_000);

    const result = await resultPromise;

    expect(result).toMatchObject({ status: 'failed', loaded: 0 });
    if (result.status === 'failed') {
      expect(result.error).toBeInstanceOf(TypeError);
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cache.put).not.toHaveBeenCalled();
  });

  /** Vérifie qu'un TypeError provenant du Cache Storage n'est pas retenté. */
  it('should not retry a TypeError raised by Cache Storage', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(
      async () =>
        new Response(new Uint8Array([1, 2]), {
          headers: { 'content-type': 'audio/mpeg', 'content-length': '2' },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    cache.put.mockRejectedValueOnce(new TypeError('cache storage failure'));

    const resultPromise = engine.download(track);
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(2_000);

    const result = await resultPromise;

    expect(result).toMatchObject({ status: 'failed', loaded: 2 });
    if (result.status === 'failed') {
      expect(result.error).toBeInstanceOf(TypeError);
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cache.put).toHaveBeenCalledTimes(1);
  });

  /** Vérifie qu'un Content-Type audio inexact est rejeté sans écriture cache. */
  it('should reject a Content-Type audio/ without writing to cache', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(new Uint8Array([1, 2, 3]), {
            headers: { 'content-type': 'audio/' },
          }),
      ),
    );

    const result = await engine.download(track);

    expect(result).toMatchObject({ status: 'failed', loaded: 0 });
    if (result.status === 'failed') {
      expect(result.error).toBeInstanceOf(DownloadIntegrityError);
    }
    expect(engine.state()?.phase).toBe('failed');
    expect(cache.put).not.toHaveBeenCalled();
    expect(cache.entries.has(track.audioUrl)).toBe(false);
  });
});

function abortError(): Error {
  const error = new Error('Téléchargement audio annulé.');
  error.name = 'AbortError';
  return error;
}
