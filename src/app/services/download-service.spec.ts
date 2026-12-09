import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';

import { AudioTrack, audioTrackKey } from '../model/audio-track.model';
import { DownloadFailureCode, DownloadOutcomeFailure } from '../model/download-outcome.model';
import { DownloadResult } from '../model/download-state.model';
import { Preche } from '../model/preche.model';
import {
  StoredTrack,
  StoredTrackCollection,
  StoredTrackDisplay,
} from '../model/stored-track.model';
import {
  DOWNLOADS_STORAGE,
  DOWNLOADS_STORAGE_KEY,
  DownloadedTrackStore,
} from '../storage/downloaded-track.store';
import { toStoredTrackFromPreche } from '../storage/stored-track.mapper';
import { StoredTrackStorageError } from '../storage/stored-track.store';
import {
  AudioDownloadEngine,
  DownloadHttpError,
  DownloadIntegrityError,
  DownloadNetworkError,
  DownloadTimeoutError,
  DownloadTrackConflictError,
} from './audio-download.engine';
import { DownloadService } from './download-service';

const KEY = DOWNLOADS_STORAGE_KEY;
const QUARANTINE_KEY = `${KEY}:quarantine`;

const preche: Preche = {
  id: 'preche-1',
  audioUrl: 'https://example.com/audio.mp3',
  duree: '10:00',
  imageUrl: 'https://example.com/image.jpg',
  oustaz: 'Oustaz Test',
  theme: 'Theme Test',
  titre: 'Preche Test',
};

const precheB: Preche = {
  id: 'preche-2',
  audioUrl: 'https://example.com/audio-2.mp3',
  duree: '20:00',
  imageUrl: 'https://example.com/image-2.jpg',
  oustaz: 'Oustaz Test 2',
  theme: 'Theme Test 2',
  titre: 'Preche Test 2',
};

const precheTrackA = toStoredTrackFromPreche(preche).track;
const precheDisplayA = toStoredTrackFromPreche(preche).display;

/** Khassida volontairement dotée du même `id` que le prêche. */
const khassidaTrack: AudioTrack = {
  id: preche.id,
  library: 'khassidas',
  audioUrl: 'https://example.com/khassida.mp3',
  titre: 'Khassida Test',
  interprete: 'Cheikh Test',
  imageUrl: 'https://example.com/khassida.jpg',
};

const khassidaDisplay: StoredTrackDisplay = {
  author: 'Cheikh Test',
  duration: '05:00',
  category: 'Wolof',
};

const taissirTrack: AudioTrack = {
  id: 'taissir-1',
  library: 'taissir',
  audioUrl: 'https://example.com/taissir.mp3',
  titre: 'Taissir Test',
  interprete: 'Imam Test',
  imageUrl: 'https://example.com/taissir.jpg',
};

const cachedBlob = new Blob([new Uint8Array(11)], { type: 'audio/mpeg' });

function responseFor(blob: Blob): Response {
  return {
    headers: new Headers({
      'content-length': String(blob.size),
      'content-type': blob.type,
    }),
    blob: async () => blob,
    clone: () => responseFor(blob),
  } as unknown as Response;
}

function audioResponse(blob: Blob = cachedBlob): Response {
  // Le moteur lit `response.body` comme un flux : construire la réponse depuis
  // un `ReadableStream` évite de dépendre de l'implémentation `Blob` de
  // l'environnement de test.
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(blob.size));
      controller.close();
    },
  });

  return new Response(stream, {
    headers: {
      'content-length': String(blob.size),
      'content-type': blob.type,
    },
  });
}

function stubAudioFetch(blob: Blob = cachedBlob): ReturnType<typeof vi.fn> {
  const mock = vi.fn(async () => audioResponse(blob));
  vi.stubGlobal('fetch', mock);
  return mock;
}

let fetchMock: ReturnType<typeof vi.fn>;

class FakeCache {
  entries = new Map<string, Blob>();

  constructor(private readonly blob: Blob) {}

  put = vi.fn(async (request: RequestInfo | URL, response: Response) => {
    this.entries.set(String(request), await response.blob());
  });

  match = vi.fn(async (request: RequestInfo | URL) => {
    const blob = this.entries.get(String(request));
    return blob ? responseFor(blob) : undefined;
  });

  delete = vi.fn(async (request: RequestInfo | URL) => this.entries.delete(String(request)));
}

/** Stockage localStorage déterministe avec points d'injection d'échec. */
class TestStorage implements Storage {
  private readonly data = new Map<string, string>();

  onGetItem?: (key: string) => void;
  onSetItem?: (key: string, value: string) => void;
  onAfterSetItem?: (key: string, value: string) => void;

  get length(): number {
    return this.data.size;
  }

  clear(): void {
    this.data.clear();
  }

  getItem(key: string): string | null {
    this.onGetItem?.(key);
    return this.data.get(key) ?? null;
  }

  key(index: number): string | null {
    return Array.from(this.data.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.data.delete(key);
  }

  setItem(key: string, value: string): void {
    this.onSetItem?.(key, value);
    this.data.set(key, value);
    this.onAfterSetItem?.(key, value);
  }

  /** Écriture directe, sans déclencher les hooks. */
  seed(key: string, value: string): void {
    this.data.set(key, value);
  }

  /** Lecture directe, sans déclencher les hooks. */
  raw(key: string): string | null {
    return this.data.get(key) ?? null;
  }
}

function storedOf(track: AudioTrack, display?: StoredTrackDisplay, addedAt?: number): StoredTrack {
  return {
    track,
    ...(display !== undefined ? { display } : {}),
    ...(addedAt !== undefined ? { addedAt } : {}),
  };
}

function seedCollection(storage: TestStorage, items: StoredTrack[]): void {
  storage.seed(KEY, JSON.stringify({ version: 2, items }));
}

function readCollection(storage: TestStorage): StoredTrackCollection {
  const raw = storage.raw(KEY);

  if (raw === null) {
    throw new Error('Collection de téléchargements absente.');
  }

  return JSON.parse(raw) as StoredTrackCollection;
}

function setup(storage: TestStorage = new TestStorage(), engine?: object): DownloadService {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      { provide: DOWNLOADS_STORAGE, useValue: storage },
      ...(engine !== undefined ? [{ provide: AudioDownloadEngine, useValue: engine }] : []),
    ],
  });
  fetchMock = stubAudioFetch();

  return TestBed.inject(DownloadService);
}

describe('DownloadService', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe('métadonnées génériques', () => {
    it('should be created', () => {
      expect(setup()).toBeTruthy();
    });

    it('should start with an empty downloads list on a missing key', async () => {
      const service = setup();

      expect(service.listPrecheDownloaded()).toEqual([]);
      expect(service.listDownloaded()).toEqual([]);
      expect(await firstValueFrom(service.downloadedPreche$)).toEqual([]);
      expect(service.storageStatus).toMatchObject({
        availability: 'ready',
        storageState: 'missing',
        readOnly: false,
      });
    });

    it('should read a version 2 collection without rewriting it', () => {
      const storage = new TestStorage();
      seedCollection(storage, [
        storedOf(precheTrackA, precheDisplayA, 7),
        storedOf(khassidaTrack, khassidaDisplay),
      ]);
      const before = storage.raw(KEY);

      const service = setup(storage);

      expect(service.listPrecheDownloaded()).toEqual([preche]);
      expect(service.listDownloaded()).toHaveLength(2);
      expect(service.listDownloaded('khassidas')).toEqual([
        storedOf(khassidaTrack, khassidaDisplay),
      ]);
      expect(storage.raw(KEY)).toBe(before);
      expect(service.storageStatus.availability).toBe('ready');
    });

    it('should expose an initially persisted download through the reactive keys signal', () => {
      const storage = new TestStorage();
      seedCollection(storage, [storedOf(precheTrackA, precheDisplayA, 7)]);

      const service = setup(storage);

      expect(service.downloadedKeys().has(audioTrackKey(precheTrackA))).toBe(true);
    });

    it('should expose a migrated legacy download through the reactive keys signal', () => {
      const storage = new TestStorage();
      storage.seed(KEY, JSON.stringify([preche]));

      const service = setup(storage);

      expect(service.downloadedKeys().has(audioTrackKey(precheTrackA))).toBe(true);
    });

    it('should preserve display fields when reading stored metadata', () => {
      const storage = new TestStorage();
      seedCollection(storage, [storedOf(precheTrackA, precheDisplayA, 1)]);

      const service = setup(storage);

      expect(service.listPrecheDownloaded()).toEqual([
        {
          ...preche,
          oustaz: precheDisplayA?.author ?? '',
          theme: precheDisplayA?.category ?? '',
          duree: precheDisplayA?.duration ?? '',
        },
      ]);
    });

    it('should identify tracks with the composite library:id key', () => {
      const storage = new TestStorage();
      seedCollection(storage, [storedOf(precheTrackA), storedOf(khassidaTrack)]);

      const service = setup(storage);

      expect(service.isDownloaded(preche)).toBe(true);
      expect(service.isTrackDownloaded(precheTrackA)).toBe(true);
      expect(service.isTrackDownloaded(khassidaTrack)).toBe(true);
      expect(service.isTrackDownloaded({ library: 'taissir', id: preche.id })).toBe(false);
    });

    it('should preserve legacy downloads and rewrite them as version 2', () => {
      const storage = new TestStorage();
      storage.seed(KEY, JSON.stringify([preche, precheB]));

      const service = setup(storage);

      expect(service.listPrecheDownloaded()).toEqual([preche, precheB]);
      expect(service.isDownloaded(preche)).toBe(true);
      expect(service.storageStatus).toMatchObject({
        availability: 'ready',
        storageState: 'current',
        readOnly: false,
      });

      const collection = readCollection(storage);
      expect(collection.version).toBe(2);
      expect(collection.items).toEqual([
        storedOf(precheTrackA, precheDisplayA),
        storedOf(toStoredTrackFromPreche(precheB).track, toStoredTrackFromPreche(precheB).display),
      ]);
    });

    it('should never write the historical Preche[] format', async () => {
      const storage = new TestStorage();
      storage.seed(KEY, JSON.stringify([preche]));
      const service = setup(storage);
      const cache = new FakeCache(cachedBlob);
      vi.stubGlobal('caches', { open: vi.fn(async () => cache as unknown as Cache) });

      await service.downloadPreche(precheB);
      await service.removeDownload(preche);

      const parsed = JSON.parse(storage.raw(KEY) ?? 'null') as unknown;
      expect(Array.isArray(parsed)).toBe(false);
      expect(parsed).toMatchObject({ version: 2 });
      expect(readCollection(storage).items.map((item) => item.track.id)).toEqual([precheB.id]);
    });
  });

  describe('ajout générique', () => {
    let storage: TestStorage;
    let cache: FakeCache;

    beforeEach(() => {
      storage = new TestStorage();
      cache = new FakeCache(cachedBlob);
      vi.stubGlobal('caches', { open: vi.fn(async () => cache as unknown as Cache) });
    });

    it('should add a preche download with its display snapshot', async () => {
      const service = setup(storage);

      await service.downloadPreche(preche);

      expect(service.isDownloaded(preche)).toBe(true);
      expect(service.listPrecheDownloaded()).toEqual([preche]);
      expect(readCollection(storage).version).toBe(2);
      expect(readCollection(storage).items).toEqual([storedOf(precheTrackA, precheDisplayA)]);
      expect(cache.entries.has(preche.audioUrl)).toBe(true);
    });

    it('should expose the persisted download through the reactive keys signal', async () => {
      const service = setup(storage);
      const key = audioTrackKey(precheTrackA);

      expect(service.downloadedKeys().has(key)).toBe(false);

      await service.downloadPreche(preche);

      expect(service.downloadedKeys().has(key)).toBe(true);
    });

    it('should add a khassida and a taissir download', async () => {
      const service = setup(storage);

      await service.downloadTrack(khassidaTrack, khassidaDisplay);
      await service.downloadTrack(taissirTrack);

      expect(service.isTrackDownloaded(khassidaTrack)).toBe(true);
      expect(service.isTrackDownloaded(taissirTrack)).toBe(true);
      expect(service.listPrecheDownloaded()).toEqual([]);
      expect(service.listDownloaded('khassidas')).toEqual([
        storedOf(khassidaTrack, khassidaDisplay),
      ]);
      expect(service.listDownloaded('taissir')).toEqual([storedOf(taissirTrack)]);
      expect(readCollection(storage).items).toEqual([
        storedOf(khassidaTrack, khassidaDisplay),
        storedOf(taissirTrack),
      ]);
      expect(cache.entries.has(khassidaTrack.audioUrl)).toBe(true);
      expect(cache.entries.has(taissirTrack.audioUrl)).toBe(true);
    });

    it('should keep two libraries with the same id as distinct downloads', async () => {
      const service = setup(storage);

      await service.downloadPreche(preche);
      await service.downloadTrack(khassidaTrack, khassidaDisplay);

      expect(service.isDownloaded(preche)).toBe(true);
      expect(service.isTrackDownloaded(khassidaTrack)).toBe(true);
      expect(service.listPrecheDownloaded()).toEqual([preche]);
      expect(service.listDownloaded()).toHaveLength(2);
    });

    it('should not create duplicates when a download is repeated', async () => {
      const service = setup(storage);

      await service.downloadPreche(preche);
      await service.downloadPreche(preche);

      expect(readCollection(storage).items).toHaveLength(1);
      expect(service.listPrecheDownloaded()).toEqual([preche]);
    });

    it('should update a track without touching other libraries or its addedAt', async () => {
      seedCollection(storage, [
        storedOf(khassidaTrack, khassidaDisplay, 1),
        storedOf(precheTrackA, precheDisplayA, 42),
      ]);
      const service = setup(storage);
      const updated: AudioTrack = { ...precheTrackA, titre: 'Preche Test v2' };

      await service.downloadTrack(updated, { author: 'Nouveau' });

      const items = readCollection(storage).items;
      expect(items).toHaveLength(2);
      expect(items[0]).toEqual(storedOf(khassidaTrack, khassidaDisplay, 1));
      expect(items[1]).toMatchObject({
        track: updated,
        display: { author: 'Nouveau' },
        addedAt: 42,
      });
      expect(service.listPrecheDownloaded()[0]?.titre).toBe('Preche Test v2');
    });

    it('should preserve a newly cached file when metadata persistence fails', async () => {
      const service = setup(storage);
      storage.onSetItem = (key) => {
        if (key === KEY) throw new Error('quota exceeded');
      };
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

      await expect(service.downloadTrack(precheTrackA)).resolves.toMatchObject({
        status: 'failed',
        code: 'storage',
        trackKey: audioTrackKey(precheTrackA),
      });

      expect(service.isDownloaded(preche)).toBe(false);
      // La propriété exclusive du fichier ne peut pas être garantie : il est
      // conservé et pourra être réconcilié ultérieurement.
      expect(cache.entries.has(preche.audioUrl)).toBe(true);
      expect(cache.delete).not.toHaveBeenCalled();
      expect(storage.raw(KEY)).toBeNull();
      expect(service.storageStatus).toMatchObject({
        availability: 'read-only',
        readOnly: true,
      });
      expect(consoleError).toHaveBeenCalled();
    });

    it('should preserve a preexisting file when metadata persistence fails', async () => {
      const service = setup(storage);
      cache.entries.set(preche.audioUrl, cachedBlob);
      cache.delete.mockClear();
      storage.onSetItem = (key) => {
        if (key === KEY) throw new Error('quota exceeded');
      };
      vi.spyOn(console, 'error').mockImplementation(() => undefined);

      await service.downloadPreche(preche);

      expect(fetchMock).not.toHaveBeenCalled();
      expect(cache.put).not.toHaveBeenCalled();
      expect(cache.delete).not.toHaveBeenCalled();
      expect(cache.entries.has(preche.audioUrl)).toBe(true);
      expect(service.isDownloaded(preche)).toBe(false);
      expect(storage.raw(KEY)).toBeNull();
    });

    it('should preserve a preexisting download when metadata persistence fails', async () => {
      const service = setup(storage);
      await service.downloadPreche(preche);
      const before = storage.raw(KEY);
      cache.delete.mockClear();
      storage.onSetItem = (key) => {
        if (key === KEY) throw new Error('quota exceeded');
      };
      vi.spyOn(console, 'error').mockImplementation(() => undefined);

      await service.downloadPreche(preche);

      expect(cache.delete).not.toHaveBeenCalled();
      expect(cache.entries.has(preche.audioUrl)).toBe(true);
      expect(service.isDownloaded(preche)).toBe(true);
      expect(storage.raw(KEY)).toBe(before);
    });

    it('should keep existing downloads when a later metadata write fails', async () => {
      const service = setup(storage);
      await service.downloadPreche(preche);
      const before = storage.raw(KEY);
      storage.onSetItem = (key) => {
        if (key === KEY) throw new Error('quota exceeded');
      };
      vi.spyOn(console, 'error').mockImplementation(() => undefined);

      await service.downloadPreche(precheB);

      expect(service.isDownloaded(preche)).toBe(true);
      expect(service.isDownloaded(precheB)).toBe(false);
      expect(service.listPrecheDownloaded()).toEqual([preche]);
      expect(storage.raw(KEY)).toBe(before);
      expect(cache.entries.has(preche.audioUrl)).toBe(true);
      // Le fichier de l'échec est conservé : il peut appartenir à une autre
      // opération concurrente ciblant la même URL.
      expect(cache.entries.has(precheB.audioUrl)).toBe(true);
    });
  });

  describe('validation préalable (P1)', () => {
    let storage: TestStorage;
    let cache: FakeCache;

    beforeEach(() => {
      storage = new TestStorage();
      cache = new FakeCache(cachedBlob);
      vi.stubGlobal('caches', { open: vi.fn(async () => cache as unknown as Cache) });
    });

    it('should reject a track with an empty required field before any transfer', async () => {
      const engine = { download: vi.fn() };
      const service = setup(storage, engine);
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const invalidTrack: AudioTrack = { ...precheTrackA, titre: '' };

      await expect(service.downloadTrack(invalidTrack)).resolves.toMatchObject({
        status: 'failed',
        code: 'invalid-track',
        trackKey: audioTrackKey(invalidTrack),
      });

      expect(engine.download).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(cache.put).not.toHaveBeenCalled();
      expect(cache.entries.size).toBe(0);
      expect(service.isDownloaded(preche)).toBe(false);
      expect(storage.raw(KEY)).toBeNull();
      expect(consoleError).toHaveBeenCalled();
    });

    it('should reject an invalid display snapshot before any transfer', async () => {
      const engine = { download: vi.fn() };
      const service = setup(storage, engine);
      vi.spyOn(console, 'error').mockImplementation(() => undefined);

      await expect(service.downloadTrack(precheTrackA, { author: '' })).resolves.toMatchObject({
        status: 'failed',
        code: 'invalid-track',
        trackKey: audioTrackKey(precheTrackA),
      });

      expect(engine.download).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(cache.put).not.toHaveBeenCalled();
      expect(cache.entries.size).toBe(0);
      expect(service.isDownloaded(preche)).toBe(false);
      expect(storage.raw(KEY)).toBeNull();
    });

    it('should reject an invalid legacy preche before any transfer', async () => {
      const engine = { download: vi.fn() };
      const service = setup(storage, engine);
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const invalidPreche: Preche = { ...preche, oustaz: '' };

      await expect(service.downloadPreche(invalidPreche)).resolves.toMatchObject({
        status: 'failed',
        code: 'invalid-track',
        trackKey: audioTrackKey(precheTrackA),
      });

      expect(engine.download).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(cache.put).not.toHaveBeenCalled();
      expect(service.isDownloaded(invalidPreche)).toBe(false);
      expect(storage.raw(KEY)).toBeNull();
    });

    it('should still download and persist a valid track', async () => {
      const service = setup(storage);

      const outcome = await service.downloadTrack(precheTrackA, precheDisplayA);

      expect(outcome).toMatchObject({
        status: 'completed',
        trackKey: audioTrackKey(precheTrackA),
        audioUrl: preche.audioUrl,
        loaded: cachedBlob.size,
        total: cachedBlob.size,
        bytes: cachedBlob.size,
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(cache.put).toHaveBeenCalledTimes(1);
      expect(cache.entries.has(preche.audioUrl)).toBe(true);
      expect(service.isDownloaded(preche)).toBe(true);
      expect(readCollection(storage).items).toEqual([storedOf(precheTrackA, precheDisplayA)]);
    });
  });

  describe('concurrence sur une même URL', () => {
    let storage: TestStorage;
    let cache: FakeCache;

    beforeEach(() => {
      storage = new TestStorage();
      cache = new FakeCache(cachedBlob);
      vi.stubGlobal('caches', { open: vi.fn(async () => cache as unknown as Cache) });
    });

    it('should deduplicate concurrent downloads of the same track', async () => {
      const service = setup(storage);

      await Promise.all([service.downloadTrack(precheTrackA), service.downloadTrack(precheTrackA)]);

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(cache.put).toHaveBeenCalledTimes(1);
      expect(service.isDownloaded(preche)).toBe(true);
      expect(service.listDownloaded()).toEqual([storedOf(precheTrackA)]);
      expect(cache.entries.has(preche.audioUrl)).toBe(true);
    });

    it('should preserve a shared URL when another track fails to persist', async () => {
      const service = setup(storage);
      const sharedUrlTrack: AudioTrack = { ...khassidaTrack, audioUrl: preche.audioUrl };
      let writes = 0;
      storage.onSetItem = (key) => {
        if (key !== KEY) {
          return;
        }

        writes += 1;

        if (writes === 2) {
          throw new Error('quota exceeded');
        }
      };
      vi.spyOn(console, 'error').mockImplementation(() => undefined);

      await Promise.all([
        service.downloadTrack(precheTrackA),
        service.downloadTrack(sharedUrlTrack),
      ]);

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(cache.put).toHaveBeenCalledTimes(1);
      expect(service.isDownloaded(preche)).toBe(true);
      expect(service.isTrackDownloaded(sharedUrlTrack)).toBe(false);
      expect(cache.delete).not.toHaveBeenCalled();
      expect(cache.entries.has(preche.audioUrl)).toBe(true);
      expect(storage.raw(KEY)).not.toBeNull();
    });

    it('should not delete the file when observable synchronization fails after persistence', async () => {
      const service = setup(storage);
      const store = TestBed.inject(DownloadedTrackStore);
      const getDownloads = vi.spyOn(store, 'getDownloads').mockImplementationOnce(() => {
        throw new Error('sync failure');
      });
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

      await expect(service.downloadPreche(preche)).resolves.toMatchObject({
        status: 'completed',
        trackKey: audioTrackKey(precheTrackA),
      });

      expect(getDownloads).toHaveBeenCalledTimes(1);
      expect(service.isDownloaded(preche)).toBe(true);
      expect(storage.raw(KEY)).not.toBeNull();
      expect(cache.entries.has(preche.audioUrl)).toBe(true);
      expect(cache.delete).not.toHaveBeenCalled();
      expect(consoleError).toHaveBeenCalled();
    });

    it('should preserve a successful download when a concurrent transfer fails', async () => {
      const service = setup(storage);
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => {
          if (String(url) === precheB.audioUrl) {
            throw new Error('network failure');
          }

          return audioResponse();
        }),
      );
      vi.spyOn(console, 'error').mockImplementation(() => undefined);

      await Promise.all([service.downloadPreche(preche), service.downloadPreche(precheB)]);

      expect(service.isDownloaded(preche)).toBe(true);
      expect(service.isDownloaded(precheB)).toBe(false);
      expect(cache.entries.has(preche.audioUrl)).toBe(true);
      expect(cache.entries.has(precheB.audioUrl)).toBe(false);
      expect(storage.raw(KEY)).not.toBeNull();
    });
  });

  describe('suppression', () => {
    let storage: TestStorage;
    let cache: FakeCache;

    beforeEach(() => {
      storage = new TestStorage();
      cache = new FakeCache(cachedBlob);
      vi.stubGlobal('caches', { open: vi.fn(async () => cache as unknown as Cache) });
    });

    it('should remove only the requested track and its cached file', async () => {
      const service = setup(storage);
      await service.downloadPreche(preche);
      await service.downloadTrack(khassidaTrack, khassidaDisplay);
      const khassidaRaw = JSON.stringify(storedOf(khassidaTrack, khassidaDisplay));

      await service.removeDownload(preche);

      expect(service.isDownloaded(preche)).toBe(false);
      expect(service.isTrackDownloaded(khassidaTrack)).toBe(true);
      expect(cache.entries.has(preche.audioUrl)).toBe(false);
      expect(cache.entries.has(khassidaTrack.audioUrl)).toBe(true);
      expect(readCollection(storage).items).toEqual([storedOf(khassidaTrack, khassidaDisplay)]);
      expect(JSON.stringify(readCollection(storage).items[0])).toBe(khassidaRaw);
    });

    it('should remove a track by its generic identity', async () => {
      const service = setup(storage);
      await service.downloadTrack(taissirTrack);

      await service.removeTrack(taissirTrack);

      expect(service.isTrackDownloaded(taissirTrack)).toBe(false);
      expect(readCollection(storage).items).toEqual([]);
      expect(cache.entries.has(taissirTrack.audioUrl)).toBe(false);
    });

    it('should remove the reactive key after a successful removal', async () => {
      const service = setup(storage);
      const key = audioTrackKey(precheTrackA);

      await service.downloadPreche(preche);
      expect(service.downloadedKeys().has(key)).toBe(true);

      await service.removeDownload(preche);

      expect(service.downloadedKeys().has(key)).toBe(false);
    });

    it('should not delete the cached file when metadata removal is refused', async () => {
      const service = setup(storage);
      await service.downloadPreche(preche);
      storage.seed(KEY, '{not-json');
      // Force la relecture d'un état non écrivable sans perdre le cache.
      const readOnlyService = setup(storage);
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

      await readOnlyService.removeDownload(preche);

      expect(readOnlyService.storageStatus).toMatchObject({
        availability: 'read-only',
        readOnly: true,
      });
      expect(cache.entries.has(preche.audioUrl)).toBe(true);
      expect(storage.raw(KEY)).toBe('{not-json');
      expect(consoleError).toHaveBeenCalled();
    });

    it('should keep a shared cached file while another library still uses it', async () => {
      const service = setup(storage);
      const sharedKhassida: AudioTrack = { ...khassidaTrack, audioUrl: preche.audioUrl };

      await service.downloadPreche(preche);
      await service.downloadTrack(sharedKhassida, khassidaDisplay);
      expect(cache.put).toHaveBeenCalledTimes(1);

      await service.removeDownload(preche);

      expect(service.isDownloaded(preche)).toBe(false);
      expect(service.isTrackDownloaded(sharedKhassida)).toBe(true);
      expect(cache.delete).not.toHaveBeenCalled();
      expect(cache.entries.has(preche.audioUrl)).toBe(true);
      expect(readCollection(storage).items).toEqual([storedOf(sharedKhassida, khassidaDisplay)]);

      await service.removeTrack(sharedKhassida);

      expect(service.isTrackDownloaded(sharedKhassida)).toBe(false);
      expect(cache.delete).toHaveBeenCalledWith(preche.audioUrl);
      expect(cache.entries.has(preche.audioUrl)).toBe(false);
      expect(readCollection(storage).items).toEqual([]);
    });

    it('should not throw when cache deletion fails', async () => {
      const service = setup(storage);
      await service.downloadPreche(preche);
      cache.delete.mockRejectedValueOnce(new Error('cache error'));
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

      await expect(service.removeDownload(preche)).resolves.toBeUndefined();

      expect(service.isDownloaded(preche)).toBe(false);
      expect(consoleError).toHaveBeenCalled();
    });
  });

  describe('coordination téléchargement et suppression', () => {
    let storage: TestStorage;
    let cache: FakeCache;

    beforeEach(() => {
      storage = new TestStorage();
      cache = new FakeCache(cachedBlob);
      vi.stubGlobal('caches', { open: vi.fn(async () => cache as unknown as Cache) });
    });

    /** Bloque le `fetch` jusqu'à la libération explicite du test. */
    function deferFetch(): () => void {
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });

      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          await gate;
          return audioResponse();
        }),
      );

      return () => release();
    }

    it('should not restore metadata when a track is removed during its download', async () => {
      const service = setup(storage);
      const release = deferFetch();

      const download = service.downloadTrack(precheTrackA);
      await vi.waitFor(() =>
        expect(service.downloadStateFor(precheTrackA)?.phase).toBe('downloading'),
      );

      await service.removeTrack(precheTrackA);
      release();
      await download;

      expect(service.isDownloaded(preche)).toBe(false);
      expect(storage.raw(KEY)).toBeNull();
      expect(cache.entries.has(preche.audioUrl)).toBe(false);
      expect(service.downloadStateFor(precheTrackA)?.phase).toBe('cancelled');
    });

    it('should keep a shared file when removing a track whose URL is still downloading', async () => {
      const service = setup(storage);
      const sharedTrack: AudioTrack = { ...khassidaTrack, audioUrl: preche.audioUrl };
      const release = deferFetch();

      const first = service.downloadTrack(precheTrackA);
      const second = service.downloadTrack(sharedTrack);
      await vi.waitFor(() =>
        expect(service.downloadStateFor(sharedTrack)?.phase).toBe('downloading'),
      );

      await service.removeTrack(precheTrackA);

      // L'autre piste utilise encore l'URL : le fichier ne doit pas être retiré.
      expect(cache.delete).not.toHaveBeenCalled();

      release();
      await Promise.all([first, second]);

      expect(service.isDownloaded(preche)).toBe(false);
      expect(service.isTrackDownloaded(sharedTrack)).toBe(true);
      expect(cache.entries.has(preche.audioUrl)).toBe(true);
    });

    it('should wait for an in-flight cache.put before deleting on removal', async () => {
      const service = setup(storage);
      let releasePut!: () => void;
      const putGate = new Promise<void>((resolve) => {
        releasePut = resolve;
      });
      cache.put.mockImplementation(async (request: RequestInfo | URL, response: Response) => {
        await putGate;
        cache.entries.set(String(request), await response.blob());
      });

      const download = service.downloadTrack(precheTrackA);
      await vi.waitFor(() => expect(cache.put).toHaveBeenCalledTimes(1));

      const removal = service.removeTrack(precheTrackA);

      // L'écriture est encore bloquée : le fichier ne doit pas déjà être retiré.
      await Promise.resolve();
      expect(cache.delete).not.toHaveBeenCalled();

      releasePut();
      await removal;
      await download;

      expect(cache.delete).toHaveBeenCalledWith(preche.audioUrl);
      expect(cache.entries.has(preche.audioUrl)).toBe(false);
      expect(service.isDownloaded(preche)).toBe(false);
      expect(storage.raw(KEY)).toBeNull();
    });

    it('should leave no orphan when the download completes after the removal', async () => {
      const service = setup(storage);
      let releasePut!: () => void;
      const putGate = new Promise<void>((resolve) => {
        releasePut = resolve;
      });
      cache.put.mockImplementation(async (request: RequestInfo | URL, response: Response) => {
        await putGate;
        cache.entries.set(String(request), await response.blob());
      });

      const download = service.downloadTrack(precheTrackA);
      await vi.waitFor(() => expect(cache.put).toHaveBeenCalledTimes(1));

      const removal = service.removeTrack(precheTrackA);
      releasePut();
      await Promise.all([removal, download]);

      expect(cache.entries.has(preche.audioUrl)).toBe(false);
      expect(service.isDownloaded(preche)).toBe(false);
      expect(storage.raw(KEY)).toBeNull();
      expect(service.downloadStateFor(precheTrackA)?.phase).toBe('cancelled');
    });

    it('should not delete a shared file while another track is writing the same URL', async () => {
      // La piste A est déjà téléchargée ; la piste B partage la même URL et
      // son écriture cache est en cours au moment de la suppression de A.
      seedCollection(storage, [storedOf(precheTrackA, precheDisplayA)]);
      const service = setup(storage);
      const sharedTrack: AudioTrack = { ...khassidaTrack, audioUrl: preche.audioUrl };
      let releasePut!: () => void;
      const putGate = new Promise<void>((resolve) => {
        releasePut = resolve;
      });
      cache.put.mockImplementation(async (request: RequestInfo | URL, response: Response) => {
        await putGate;
        cache.entries.set(String(request), await response.blob());
      });

      const download = service.downloadTrack(sharedTrack, khassidaDisplay);
      await vi.waitFor(() => expect(cache.put).toHaveBeenCalledTimes(1));

      await service.removeTrack(precheTrackA);

      // L'autre piste utilise encore l'URL : aucune suppression.
      expect(cache.delete).not.toHaveBeenCalled();
      expect(service.isDownloaded(preche)).toBe(false);

      releasePut();
      await download;

      expect(service.isTrackDownloaded(sharedTrack)).toBe(true);
      expect(cache.entries.has(preche.audioUrl)).toBe(true);
    });

    it('should not restore metadata when a download completes after removal', async () => {
      // Simule une course : le moteur résout `completed` après que la piste a
      // été supprimée, sans annulation possible (demande déjà réglée).
      const deferred: { resolve?: (result: DownloadResult) => void } = {};
      const pending = new Promise<DownloadResult>((resolve) => {
        deferred.resolve = resolve;
      });
      const engine = {
        state: () => null,
        stateFor: () => null,
        cancel: vi.fn(() => false),
        download: vi.fn(() => pending),
        whenCacheWriteSettled: vi.fn(async () => undefined),
      };
      const service = setup(storage, engine);

      const download = service.downloadTrack(precheTrackA);
      await service.removeTrack(precheTrackA);

      deferred.resolve!({
        status: 'completed',
        trackKey: 'preches:preche-1',
        audioUrl: preche.audioUrl,
        loaded: 11,
        total: 11,
        bytes: 11,
      });
      const outcome = await download;

      expect(outcome).toMatchObject({ status: 'cancelled', trackKey: audioTrackKey(precheTrackA) });
      expect(service.isDownloaded(preche)).toBe(false);
      expect(storage.raw(KEY)).toBeNull();
      expect(cache.put).not.toHaveBeenCalled();
    });

    it('should invalidate the generation and cancel when synchronization fails after removal', async () => {
      // Simule une suppression de métadonnées réussie suivie d'un échec de
      // synchronisation : l'invalidation et l'annulation doivent avoir lieu.
      const deferred: { resolve?: (result: DownloadResult) => void } = {};
      const pending = new Promise<DownloadResult>((resolve) => {
        deferred.resolve = resolve;
      });
      const engine = {
        state: () => null,
        stateFor: () => null,
        cancel: vi.fn(() => true),
        download: vi.fn(() => pending),
        whenCacheWriteSettled: vi.fn(async () => undefined),
      };
      seedCollection(storage, [storedOf(precheTrackA, precheDisplayA)]);
      const service = setup(storage, engine);
      const store = TestBed.inject(DownloadedTrackStore);
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

      const download = service.downloadTrack(precheTrackA);
      await vi.waitFor(() => expect(engine.download).toHaveBeenCalledTimes(1));

      vi.spyOn(store, 'getDownloads').mockImplementationOnce(() => {
        throw new Error('sync failure');
      });

      await service.removeTrack(precheTrackA);

      expect(engine.cancel).toHaveBeenCalledWith(precheTrackA);
      expect(service.isDownloaded(preche)).toBe(false);
      expect(readCollection(storage).items).toEqual([]);
      expect(consoleError).toHaveBeenCalled();

      deferred.resolve!({
        status: 'completed',
        trackKey: 'preches:preche-1',
        audioUrl: preche.audioUrl,
        loaded: 11,
        total: 11,
        bytes: 11,
      });
      await download;

      // La génération invalidée empêche l'ancienne opération de réinsérer.
      expect(service.isDownloaded(preche)).toBe(false);
      expect(readCollection(storage).items).toEqual([]);
    });

    it('should expose and cancel the engine state', async () => {
      const service = setup(storage);
      const release = deferFetch();

      const download = service.downloadTrack(precheTrackA);
      await vi.waitFor(() =>
        expect(service.downloadStateFor(precheTrackA)?.phase).toBe('downloading'),
      );
      expect(service.downloadState()).toMatchObject({
        trackKey: 'preches:preche-1',
        audioUrl: preche.audioUrl,
        phase: 'downloading',
      });

      expect(service.cancelDownload(precheTrackA)).toBe(true);
      release();
      const outcome = await download;

      expect(outcome).toMatchObject({
        status: 'cancelled',
        trackKey: audioTrackKey(precheTrackA),
        audioUrl: preche.audioUrl,
      });
      expect(service.downloadStateFor(precheTrackA)?.phase).toBe('cancelled');
      expect(service.isDownloaded(preche)).toBe(false);
      expect(service.downloadedKeys().has(audioTrackKey(precheTrackA))).toBe(false);
      expect(storage.raw(KEY)).toBeNull();
    });
  });

  describe('P8 — résultat applicatif du téléchargement', () => {
    function failedResult(error: unknown): DownloadResult {
      return {
        status: 'failed',
        trackKey: audioTrackKey(precheTrackA),
        audioUrl: preche.audioUrl,
        loaded: 3,
        total: 11,
        error,
      };
    }

    function engineReturning(result: DownloadResult): object {
      return {
        state: () => null,
        stateFor: () => null,
        cancel: vi.fn(() => false),
        download: vi.fn(async () => result),
        whenCacheWriteSettled: vi.fn(async () => undefined),
      };
    }

    beforeEach(() => {
      vi.stubGlobal('caches', { open: vi.fn(async () => new FakeCache(cachedBlob)) });
    });

    it('should return unsupported without calling alert when Cache API is missing', async () => {
      vi.stubGlobal('caches', undefined);
      const alertSpy = vi.fn();
      vi.stubGlobal('alert', alertSpy);
      const service = setup();

      const outcome = await service.downloadPreche(preche);

      expect(outcome).toMatchObject({
        status: 'failed',
        code: 'unsupported',
        trackKey: audioTrackKey(precheTrackA),
        audioUrl: preche.audioUrl,
        canRetry: false,
      });
      expect(alertSpy).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    const engineFailures: Array<[DownloadFailureCode, unknown, boolean]> = [
      ['timeout', new DownloadTimeoutError('connection', 1_000), true],
      ['network', new DownloadNetworkError('offline'), true],
      ['http', new DownloadHttpError(503), true],
      ['integrity', new DownloadIntegrityError('Taille incohérente avec le contenu reçu.'), false],
      [
        'conflict',
        new DownloadTrackConflictError(
          audioTrackKey(precheTrackA),
          preche.audioUrl,
          'https://example.com/active.mp3',
        ),
        false,
      ],
    ];

    it.each(engineFailures)(
      'should map an engine failure to the %s code',
      async (code, error, canRetry) => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const service = setup(new TestStorage(), engineReturning(failedResult(error)));

        const outcome = await service.downloadTrack(precheTrackA);

        expect(outcome).toMatchObject({
          status: 'failed',
          code,
          canRetry,
          trackKey: audioTrackKey(precheTrackA),
          audioUrl: preche.audioUrl,
          loaded: 3,
          total: 11,
        });
        expect((outcome as DownloadOutcomeFailure).cause).toBe(error);
      },
    );

    it('should not invite a retry for a permanent HTTP failure', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const error = new DownloadHttpError(404);
      const service = setup(new TestStorage(), engineReturning(failedResult(error)));

      const outcome = await service.downloadTrack(precheTrackA);

      expect(outcome).toMatchObject({ status: 'failed', code: 'http', canRetry: false });
    });

    it('should keep the technical cause out of the user message', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const error = new DownloadNetworkError('ECONNRESET at 10.0.0.1');
      const service = setup(new TestStorage(), engineReturning(failedResult(error)));

      const outcome = await service.downloadTrack(precheTrackA);

      expect(outcome.status).toBe('failed');
      expect((outcome as DownloadOutcomeFailure).message).not.toContain('ECONNRESET');
      expect((outcome as DownloadOutcomeFailure).message).not.toContain('10.0.0.1');
    });

    it('should map an unexpected engine rejection to unknown and clean the active state', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const error = new Error('engine exploded');
      const engine = {
        state: () => null,
        stateFor: () => null,
        cancel: vi.fn(() => false),
        download: vi.fn(async () => {
          throw error;
        }),
        whenCacheWriteSettled: vi.fn(async () => undefined),
      };
      const service = setup(new TestStorage(), engine);

      const outcome = await service.downloadTrack(precheTrackA);

      expect(outcome).toMatchObject({
        status: 'failed',
        code: 'unknown',
        canRetry: true,
        trackKey: audioTrackKey(precheTrackA),
        audioUrl: preche.audioUrl,
      });
      expect((outcome as DownloadOutcomeFailure).cause).toBe(error);
      expect(
        (service as unknown as { activeDownloads: ReadonlyMap<string, unknown> }).activeDownloads
          .size,
      ).toBe(0);
      expect(engine.download).toHaveBeenCalledTimes(1);
      expect(service.isDownloaded(preche)).toBe(false);
    });

    it.each([null, undefined])(
      'should return invalid-track instead of rejecting for a %s track',
      async (track) => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const engine = { download: vi.fn() };
        const service = setup(new TestStorage(), engine);

        await expect(service.downloadTrack(track as unknown as AudioTrack)).resolves.toMatchObject({
          status: 'failed',
          code: 'invalid-track',
        });
        expect(engine.download).not.toHaveBeenCalled();
      },
    );
  });

  describe('lecture seule et stockage indisponible', () => {
    it('should refuse mutations and preserve corrupted data', async () => {
      const storage = new TestStorage();
      storage.seed(KEY, '{not-json');
      const cache = new FakeCache(cachedBlob);
      vi.stubGlobal('caches', { open: vi.fn(async () => cache as unknown as Cache) });
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

      const service = setup(storage);

      expect(service.storageStatus).toMatchObject({
        availability: 'read-only',
        storageState: 'corrupt',
        readOnly: true,
      });

      await expect(service.downloadPreche(preche)).resolves.toMatchObject({
        status: 'failed',
        code: 'read-only',
        trackKey: audioTrackKey(precheTrackA),
      });
      await service.removeDownload(preche);

      expect(fetchMock).not.toHaveBeenCalled();
      expect(cache.put).not.toHaveBeenCalled();
      expect(cache.delete).not.toHaveBeenCalled();
      expect(storage.raw(KEY)).toBe('{not-json');
      expect(consoleError).toHaveBeenCalled();
    });

    it('should report an unavailable storage without presenting an empty collection', () => {
      const storage = new TestStorage();
      storage.onGetItem = () => {
        throw new Error('access denied');
      };

      const service = setup(storage);
      const emissions: Preche[][] = [];
      service.downloadedPreche$.subscribe((downloads) => emissions.push(downloads));

      expect(service.storageStatus).toMatchObject({
        availability: 'unavailable',
        storageState: 'unavailable',
        readOnly: true,
      });
      expect(emissions).toEqual([]);
      expect(() => service.listPrecheDownloaded()).toThrow(StoredTrackStorageError);
      expect(() => service.listDownloaded()).toThrow(StoredTrackStorageError);
      expect(service.isDownloaded(preche)).toBe(false);
    });

    it('should keep readable legacy downloads after a migration write failure', async () => {
      const storage = new TestStorage();
      const legacyRaw = JSON.stringify([preche, precheB]);
      storage.seed(KEY, legacyRaw);
      storage.onSetItem = (key) => {
        if (key === KEY) throw new Error('quota exceeded');
      };

      const service = setup(storage);

      expect(service.storageStatus).toMatchObject({
        availability: 'read-only',
        storageState: 'legacy',
        migrationOutcome: 'failed',
        readOnly: true,
      });
      expect(service.isDownloaded(preche)).toBe(true);
      expect(service.isDownloaded(precheB)).toBe(true);
      expect(service.downloadedKeys()).toEqual(
        new Set([
          audioTrackKey(precheTrackA),
          audioTrackKey(toStoredTrackFromPreche(precheB).track),
        ]),
      );
      expect(service.listPrecheDownloaded()).toEqual([preche, precheB]);
      await expect(firstValueFrom(service.downloadedPreche$)).resolves.toEqual([preche, precheB]);
      expect(storage.raw(KEY)).toBe(legacyRaw);

      storage.onSetItem = undefined;

      expect(service.refresh()).toMatchObject({
        availability: 'ready',
        storageState: 'current',
        migrationOutcome: 'migrated',
        readOnly: false,
      });
      expect(service.isDownloaded(preche)).toBe(true);
      expect(readCollection(storage)).toEqual({
        version: 2,
        items: [toStoredTrackFromPreche(preche), toStoredTrackFromPreche(precheB)],
      });
    });

    it.each([
      ['invalid', JSON.stringify({ unexpected: true })],
      ['corrupt', '{not-json'],
    ])(
      'should not expose legacy downloads when the reread is %s after a migration failure',
      async (state, rereadRaw) => {
        const storage = new TestStorage();
        const legacyRaw = JSON.stringify([preche]);
        storage.seed(KEY, legacyRaw);
        let mainWrites = 0;

        storage.onSetItem = (key) => {
          if (key !== KEY) return;

          mainWrites += 1;

          if (mainWrites === 2) throw new Error('restore failure');
        };
        storage.onAfterSetItem = (key) => {
          if (key === KEY && mainWrites === 1) storage.seed(KEY, rereadRaw);
        };

        const service = setup(storage);

        expect(service.storageStatus).toMatchObject({
          availability: 'read-only',
          storageState: state,
          migrationOutcome: 'failed',
          readOnly: true,
        });
        expect(service.isDownloaded(preche)).toBe(false);
        expect(service.downloadedKeys()).toEqual(new Set());
        expect(service.listPrecheDownloaded()).toEqual([]);
        await expect(firstValueFrom(service.downloadedPreche$)).resolves.toEqual([]);
        expect(storage.raw(KEY)).toBe(rereadRaw);
      },
    );

    it('should not expose legacy downloads when the reread is unavailable after a migration failure', () => {
      const storage = new TestStorage();
      const legacyRaw = JSON.stringify([preche]);
      storage.seed(KEY, legacyRaw);
      let readUnavailable = false;

      storage.onSetItem = (key) => {
        if (key !== KEY) return;

        readUnavailable = true;
        throw new Error('write failure');
      };
      storage.onGetItem = (key) => {
        if (key === KEY && readUnavailable) throw new Error('access denied');
      };

      const service = setup(storage);
      const emissions: Preche[][] = [];
      service.downloadedPreche$.subscribe((downloads) => emissions.push(downloads));

      expect(service.storageStatus).toMatchObject({
        availability: 'unavailable',
        storageState: 'unavailable',
        migrationOutcome: 'failed',
        readOnly: true,
      });
      expect(service.isDownloaded(preche)).toBe(false);
      expect(service.downloadedKeys()).toEqual(new Set());
      expect(emissions).toEqual([]);
      expect(() => service.listPrecheDownloaded()).toThrow(StoredTrackStorageError);
      expect(storage.raw(KEY)).toBe(legacyRaw);
    });

    it('should not touch the cache when the storage is unavailable', async () => {
      const storage = new TestStorage();
      storage.onGetItem = () => {
        throw new Error('access denied');
      };
      const cache = new FakeCache(cachedBlob);
      vi.stubGlobal('caches', { open: vi.fn(async () => cache as unknown as Cache) });
      vi.spyOn(console, 'error').mockImplementation(() => undefined);

      const service = setup(storage);

      await expect(service.downloadPreche(preche)).resolves.toMatchObject({
        status: 'failed',
        code: 'read-only',
        trackKey: audioTrackKey(precheTrackA),
      });
      await expect(service.removeDownload(preche)).resolves.toBeUndefined();

      expect(fetchMock).not.toHaveBeenCalled();
      expect(cache.put).not.toHaveBeenCalled();
      expect(cache.delete).not.toHaveBeenCalled();
      expect(storage.raw(KEY)).toBeNull();
    });

    it('should restore the list after refresh when storage becomes safe again', async () => {
      const storage = new TestStorage();
      storage.seed(KEY, JSON.stringify([preche]));
      const cache = new FakeCache(cachedBlob);
      vi.stubGlobal('caches', { open: vi.fn(async () => cache as unknown as Cache) });
      const service = setup(storage);
      storage.seed(KEY, '{not-json');
      storage.onSetItem = (key) => {
        if (key === KEY) throw new Error('quota exceeded');
      };
      vi.spyOn(console, 'error').mockImplementation(() => undefined);

      await service.downloadPreche(precheB);
      expect(service.storageStatus.readOnly).toBe(true);

      storage.onSetItem = undefined;
      storage.seed(KEY, JSON.stringify([preche, precheB]));

      const status = service.refresh();

      expect(status).toMatchObject({ availability: 'ready', readOnly: false });
      expect(service.listPrecheDownloaded()).toEqual([preche, precheB]);
    });
  });

  describe('synchronisation externe passive (P9)', () => {
    it('should re-emit downloads after an external change without writing', () => {
      const storage = new TestStorage();
      seedCollection(storage, [toStoredTrackFromPreche(preche)]);
      const service = setup(storage);
      const emissions: Preche[][] = [];
      service.downloadedPreche$.subscribe((downloads) => emissions.push(downloads));

      seedCollection(storage, [toStoredTrackFromPreche(preche), toStoredTrackFromPreche(precheB)]);
      const setItem = vi.spyOn(storage, 'setItem');

      expect(service.syncFromExternalStorage()).toBe(true);
      expect(service.listPrecheDownloaded()).toEqual([preche, precheB]);
      expect(service.downloadedKeys()).toEqual(
        new Set([
          audioTrackKey(precheTrackA),
          audioTrackKey(toStoredTrackFromPreche(precheB).track),
        ]),
      );
      expect(emissions.at(-1)).toEqual([preche, precheB]);
      expect(setItem).not.toHaveBeenCalled();
    });

    it('should emit an empty list when the external key is removed', () => {
      const storage = new TestStorage();
      seedCollection(storage, [toStoredTrackFromPreche(preche)]);
      const service = setup(storage);
      const emissions: Preche[][] = [];
      service.downloadedPreche$.subscribe((downloads) => emissions.push(downloads));

      storage.clear();

      expect(service.syncFromExternalStorage()).toBe(true);
      expect(service.downloadedKeys()).toEqual(new Set());
      expect(service.listPrecheDownloaded()).toEqual([]);
      expect(emissions.at(-1)).toEqual([]);
    });

    it('should report no change without emitting when nothing changed', () => {
      const storage = new TestStorage();
      seedCollection(storage, [toStoredTrackFromPreche(preche)]);
      const service = setup(storage);
      const emissions: Preche[][] = [];
      service.downloadedPreche$.subscribe((downloads) => emissions.push(downloads));

      expect(service.syncFromExternalStorage()).toBe(false);
      expect(emissions).toHaveLength(1);
    });

    it('should keep the last known downloads when storage becomes unavailable', () => {
      const storage = new TestStorage();
      seedCollection(storage, [toStoredTrackFromPreche(preche)]);
      const service = setup(storage);
      const emissions: Preche[][] = [];
      service.downloadedPreche$.subscribe((downloads) => emissions.push(downloads));

      storage.onGetItem = () => {
        throw new Error('access denied');
      };

      expect(service.syncFromExternalStorage()).toBe(false);
      expect(service.storageStatus).toMatchObject({
        availability: 'unavailable',
        storageState: 'unavailable',
      });
      expect(service.downloadedKeys()).toEqual(new Set([audioTrackKey(precheTrackA)]));
      expect(emissions).toHaveLength(1);
      expect(emissions.at(-1)).toEqual([preche]);
    });

    it('should recover availability and re-emit after a transient failure then a local write', async () => {
      const storage = new TestStorage();
      seedCollection(storage, [toStoredTrackFromPreche(preche)]);
      const service = setup(storage);
      const emissions: Preche[][] = [];
      service.downloadedPreche$.subscribe((downloads) => emissions.push(downloads));

      storage.onGetItem = (key) => {
        if (key === KEY) throw new Error('access denied');
      };

      expect(service.syncFromExternalStorage()).toBe(false);
      expect(service.storageStatus.availability).toBe('unavailable');
      expect(() => service.listPrecheDownloaded()).toThrow(StoredTrackStorageError);

      storage.onGetItem = undefined;

      await service.removeTrack(precheTrackA);

      expect(service.storageStatus.availability).toBe('ready');
      expect(service.storageStatus.storageState).toBe('current');
      expect(service.storageStatus.error).toBeUndefined();
      expect(service.listPrecheDownloaded()).toEqual([]);
      expect(emissions.at(-1)).toEqual([]);
    });

    it('should keep availability unavailable after an idempotent local operation', async () => {
      const storage = new TestStorage();
      seedCollection(storage, [toStoredTrackFromPreche(preche)]);
      const service = setup(storage);
      const emissions: Preche[][] = [];
      service.downloadedPreche$.subscribe((downloads) => emissions.push(downloads));

      storage.onGetItem = (key) => {
        if (key === KEY) throw new Error('access denied');
      };

      expect(service.syncFromExternalStorage()).toBe(false);
      expect(service.storageStatus.availability).toBe('unavailable');

      storage.onGetItem = undefined;
      const setItem = vi.spyOn(storage, 'setItem');

      // `precheB` n'est pas téléchargé : la suppression ne fait que relire.
      await service.removeTrack(toStoredTrackFromPreche(precheB).track);

      expect(setItem).not.toHaveBeenCalled();
      expect(service.storageStatus.availability).toBe('unavailable');
      expect(service.storageStatus.storageState).toBe('current');
      expect(service.storageStatus.error).toBeDefined();
      expect(() => service.listPrecheDownloaded()).toThrow(StoredTrackStorageError);
      expect(emissions.at(-1)).toEqual([preche]);
    });

    it('should preserve the last known state for an external corrupt value', () => {
      const storage = new TestStorage();
      seedCollection(storage, [toStoredTrackFromPreche(preche)]);
      const service = setup(storage);

      storage.seed(KEY, '{not-json');

      expect(service.syncFromExternalStorage()).toBe(false);
      expect(service.storageStatus.storageState).toBe('corrupt');
      expect(service.listPrecheDownloaded()).toEqual([preche]);
      expect(service.downloadedKeys()).toEqual(new Set([audioTrackKey(precheTrackA)]));
      expect(storage.raw(QUARANTINE_KEY)).toBeNull();
    });
  });

  describe('Cache API', () => {
    let storage: TestStorage;
    let cache: FakeCache;
    let open: ReturnType<typeof vi.fn>;

    beforeEach(() => {
      storage = new TestStorage();
      cache = new FakeCache(cachedBlob);
      open = vi.fn(async (_name: string) => cache as unknown as Cache);

      vi.stubGlobal('caches', { open });
    });

    it('should not re-download a file already present in the cache', async () => {
      const service = setup(storage);
      await service.downloadPreche(preche);
      cache.put.mockClear();
      fetchMock.mockClear();

      await service.downloadPreche(preche);

      expect(fetchMock).not.toHaveBeenCalled();
      expect(cache.put).not.toHaveBeenCalled();
      expect(service.listPrecheDownloaded()).toEqual([preche]);
    });

    it('should not mark the preche as downloaded when the cache download fails', async () => {
      const service = setup(storage);
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      fetchMock.mockRejectedValueOnce(new Error('network failure'));

      await expect(service.downloadPreche(preche)).resolves.toMatchObject({
        status: 'failed',
        code: 'unknown',
        trackKey: audioTrackKey(precheTrackA),
      });

      expect(service.isDownloaded(preche)).toBe(false);
      expect(service.downloadedKeys().has(audioTrackKey(precheTrackA))).toBe(false);
      expect(service.listPrecheDownloaded()).toEqual([]);
      expect(storage.raw(KEY)).toBeNull();
      expect(consoleError).toHaveBeenCalled();
    });

    it('should preserve preexisting metadata when the audio download fails', async () => {
      const storageWithEntry = new TestStorage();
      storageWithEntry.seed(KEY, JSON.stringify([preche]));
      const service = setup(storageWithEntry);
      const before = storageWithEntry.raw(KEY);
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      fetchMock.mockRejectedValueOnce(new Error('network failure'));

      await service.downloadPreche(preche);

      expect(service.isDownloaded(preche)).toBe(true);
      expect(service.listPrecheDownloaded()).toEqual([preche]);
      expect(storageWithEntry.raw(KEY)).toBe(before);
      expect(cache.entries.has(preche.audioUrl)).toBe(false);
      expect(consoleError).toHaveBeenCalled();
    });

    it('should return the cached blob when the file exists', async () => {
      const service = setup(storage);
      cache.entries.set(preche.audioUrl, cachedBlob);

      await expect(service.getCachedAudio(preche)).resolves.toEqual({
        status: 'found',
        blob: cachedBlob,
      });
      expect(cache.delete).not.toHaveBeenCalled();
    });

    it('should report an empty cached blob as invalid without deleting it', async () => {
      const service = setup(storage);
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const emptyBlob = new Blob([], { type: 'audio/mpeg' });
      cache.entries.set(preche.audioUrl, emptyBlob);

      await expect(service.getCachedAudio(preche)).resolves.toEqual({ status: 'invalid' });
      expect(cache.delete).not.toHaveBeenCalled();
      expect(cache.entries.get(preche.audioUrl)).toBe(emptyBlob);
      expect(consoleError).toHaveBeenCalled();
    });

    it('should report a non-audio cached blob as invalid without deleting it', async () => {
      const service = setup(storage);
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const htmlBlob = new Blob(['<html></html>'], { type: 'text/html' });
      cache.entries.set(preche.audioUrl, htmlBlob);

      await expect(service.getCachedAudio(preche)).resolves.toEqual({ status: 'invalid' });
      expect(cache.delete).not.toHaveBeenCalled();
      expect(cache.entries.get(preche.audioUrl)).toBe(htmlBlob);
      expect(consoleError).toHaveBeenCalled();
    });

    it('should keep a valid cached blob and never delete it', async () => {
      const service = setup(storage);
      cache.entries.set(preche.audioUrl, cachedBlob);

      await expect(service.getCachedAudio(preche)).resolves.toEqual({
        status: 'found',
        blob: cachedBlob,
      });
      expect(cache.delete).not.toHaveBeenCalled();
      expect(cache.entries.get(preche.audioUrl)).toBe(cachedBlob);
    });

    it('should report a missing entry when the file is absent from cache', async () => {
      const service = setup(storage);

      await expect(service.getCachedAudio(preche)).resolves.toEqual({ status: 'missing' });
    });

    it('should report unavailable when the cache cannot be read', async () => {
      const service = setup(storage);
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      open.mockRejectedValueOnce(new Error('cache error'));

      await expect(service.getCachedAudio(preche)).resolves.toEqual({ status: 'unavailable' });
      expect(consoleError).toHaveBeenCalled();
    });

    it('should report unavailable when the response blob cannot be read', async () => {
      const service = setup(storage);
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      cache.match.mockResolvedValueOnce({
        blob: async () => {
          throw new Error('blob failure');
        },
      } as unknown as Response);

      await expect(service.getCachedAudio(preche)).resolves.toEqual({ status: 'unavailable' });
      expect(consoleError).toHaveBeenCalled();
    });

    it('should accept any AudioTrack as a cache lookup input', async () => {
      const service = setup(storage);
      cache.entries.set(khassidaTrack.audioUrl, cachedBlob);

      await expect(service.getCachedAudio(khassidaTrack)).resolves.toEqual({
        status: 'found',
        blob: cachedBlob,
      });
    });

    it('should report unavailable when the Cache API is absent', async () => {
      vi.unstubAllGlobals();
      const service = setup(storage);

      await expect(service.getCachedAudio(preche)).resolves.toEqual({
        status: 'unavailable',
      });
    });
  });
});
