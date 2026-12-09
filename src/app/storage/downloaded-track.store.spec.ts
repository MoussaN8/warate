import { computed } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { AudioTrack, audioTrackKey } from '../model/audio-track.model';
import { Preche } from '../model/preche.model';
import {
  StoredTrack,
  StoredTrackCollection,
  StoredTrackDisplay,
} from '../model/stored-track.model';
import { toStoredTrackFromLegacyPreche, toStoredTrackFromPreche } from './stored-track.mapper';
import { StoredTrackStorageError } from './stored-track.store';
import {
  DOWNLOADS_STORAGE,
  DOWNLOADS_STORAGE_KEY,
  DownloadedTrackStore,
} from './downloaded-track.store';

const KEY = DOWNLOADS_STORAGE_KEY;
const QUARANTINE_KEY = `${KEY}:quarantine`;
const BACKUP_KEY = `${KEY}:backup`;

const precheA: Preche = {
  id: 'preche-1',
  audioUrl: 'https://example.com/audio-1.mp3',
  duree: '10:00',
  imageUrl: 'https://example.com/image-1.jpg',
  oustaz: 'Oustaz A',
  theme: 'Tafsir',
  titre: 'Preche A',
};

const precheB: Preche = {
  id: 'preche-2',
  audioUrl: 'https://example.com/audio-2.mp3',
  duree: '20:00',
  imageUrl: 'https://example.com/image-2.jpg',
  oustaz: 'Oustaz B',
  theme: 'Wolof',
  titre: 'Preche B',
};

const precheTrackA = toStoredTrackFromPreche(precheA).track;
const precheDisplayA = toStoredTrackFromPreche(precheA).display;
const precheTrackB = toStoredTrackFromPreche(precheB).track;

/**
 * Khassida volontairement dotée du même `id` que `precheA` : l'identité doit
 * inclure la bibliothèque et jamais se réduire à `track.id`.
 */
const khassidaTrack: AudioTrack = {
  id: precheA.id,
  library: 'khassidas',
  audioUrl: 'https://example.com/khassida-1.mp3',
  titre: 'Khassida A',
  interprete: 'Cheikh A',
  imageUrl: 'https://example.com/khassida-1.jpg',
};

const khassidaDisplay: StoredTrackDisplay = {
  author: 'Cheikh A',
  duration: '05:00',
  category: 'Wolof',
};

const taissirTrack: AudioTrack = {
  id: 'taissir-1',
  library: 'taissir',
  audioUrl: 'https://example.com/taissir-1.mp3',
  titre: 'Taissir A',
  interprete: 'Imam A',
  imageUrl: 'https://example.com/taissir-1.jpg',
};

interface QuarantinePayload {
  version: number;
  sourceKey: string;
  entries: Array<{ reason: string; value: unknown }>;
}

/**
 * Stockage déterministe en mémoire.
 *
 * Les hooks permettent de simuler une lecture impossible, une écriture
 * refusée, une suppression bloquée ou une écriture concurrente qui remplace
 * la valeur juste après `setItem()`.
 */
class TestStorage implements Storage {
  private readonly data = new Map<string, string>();

  onGetItem?: (key: string) => void;
  onSetItem?: (key: string, value: string) => void;
  onAfterSetItem?: (key: string, value: string) => void;
  onRemoveItem?: (key: string) => boolean | void;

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
    const result = this.onRemoveItem?.(key);

    if (result === false) return;

    this.data.delete(key);
  }

  setItem(key: string, value: string): void {
    this.onSetItem?.(key, value);
    this.data.set(key, value);
    this.onAfterSetItem?.(key, value);
  }

  /** Lecture directe, sans déclencher les hooks. */
  raw(key: string): string | null {
    return this.data.get(key) ?? null;
  }

  /** Écriture directe, sans déclencher les hooks. */
  seed(key: string, value: string): void {
    this.data.set(key, value);
  }
}

function storedOf(track: AudioTrack, display?: StoredTrackDisplay, addedAt?: number): StoredTrack {
  return {
    track,
    ...(display !== undefined ? { display } : {}),
    ...(addedAt !== undefined ? { addedAt } : {}),
  };
}

function readCollection(storage: TestStorage): StoredTrackCollection {
  const raw = storage.raw(KEY);

  if (raw === null) {
    throw new Error('Collection de téléchargements absente.');
  }

  return JSON.parse(raw) as StoredTrackCollection;
}

function readQuarantine(storage: TestStorage): QuarantinePayload | null {
  const raw = storage.raw(QUARANTINE_KEY);

  return raw === null ? null : (JSON.parse(raw) as QuarantinePayload);
}

function tracksOf(storage: TestStorage): AudioTrack[] {
  return readCollection(storage).items.map((item) => item.track);
}

describe('DownloadedTrackStore', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  describe('initialisation', () => {
    it('should be created through Angular dependency injection', () => {
      const storage = new TestStorage();
      TestBed.configureTestingModule({
        providers: [{ provide: DOWNLOADS_STORAGE, useValue: storage }],
      });

      expect(TestBed.inject(DownloadedTrackStore)).toBeTruthy();
    });

    it('should expose the historical storage keys', () => {
      const store = new DownloadedTrackStore(new TestStorage());

      expect(store.storageKey).toBe('warate_downloads');
      expect(store.quarantineKey).toBe('warate_downloads:quarantine');
      expect(store.backupKey).toBe('warate_downloads:backup');
    });

    it('should start empty without writing when the key is missing', () => {
      const storage = new TestStorage();
      const store = new DownloadedTrackStore(storage);

      expect(store.getDownloads()).toEqual([]);
      expect(store.status).toMatchObject({
        availability: 'ready',
        storageState: 'missing',
        migrationOutcome: 'unchanged',
        readOnly: false,
        backupState: 'absent',
        quarantineSatisfied: true,
      });
      expect(storage.raw(KEY)).toBeNull();
      expect(storage.raw(QUARANTINE_KEY)).toBeNull();
      expect(storage.raw(BACKUP_KEY)).toBeNull();
    });

    it('should load a valid version 2 collection without rewriting it', () => {
      const storage = new TestStorage();
      const collection: StoredTrackCollection = {
        version: 2,
        items: [storedOf(precheTrackA), storedOf(khassidaTrack)],
      };
      storage.seed(KEY, JSON.stringify(collection));
      const before = storage.raw(KEY);

      const store = new DownloadedTrackStore(storage);

      expect(store.getDownloads()).toEqual(collection.items);
      expect(storage.raw(KEY)).toBe(before);
      expect(store.status.availability).toBe('ready');
      expect(store.status.storageState).toBe('current');
      expect(store.status.migrationOutcome).toBe('unchanged');
      expect(store.status.backupState).toBe('absent');
    });

    it('should keep a valid empty version 2 collection empty without writing', () => {
      const storage = new TestStorage();
      const raw = JSON.stringify({ version: 2, items: [] });
      storage.seed(KEY, raw);

      const store = new DownloadedTrackStore(storage);

      expect(store.getDownloads()).toEqual([]);
      expect(storage.raw(KEY)).toBe(raw);
      expect(store.status.availability).toBe('ready');
    });

    it('should migrate a legacy preche list and preserve display data', () => {
      const storage = new TestStorage();
      storage.seed(KEY, JSON.stringify([precheA, precheB]));

      const store = new DownloadedTrackStore(storage);

      expect(store.getDownloads()).toEqual([
        toStoredTrackFromPreche(precheA),
        toStoredTrackFromPreche(precheB),
      ]);
      expect(readCollection(storage)).toEqual({
        version: 2,
        items: [toStoredTrackFromPreche(precheA), toStoredTrackFromPreche(precheB)],
      });
      expect(store.status).toMatchObject({
        availability: 'ready',
        storageState: 'current',
        migrationOutcome: 'migrated',
      });
      expect(storage.raw(QUARANTINE_KEY)).toBeNull();
      expect(storage.raw(BACKUP_KEY)).toBeNull();
    });

    it('should migrate legacy entries with blank, missing or null display fields', () => {
      const blank = { ...precheA, duree: '', imageUrl: '', oustaz: '', theme: '' };
      const { duree, imageUrl, oustaz, theme, ...missing } = precheB;
      const nullableSource: Preche = {
        id: 'preche-3',
        audioUrl: 'https://example.com/audio-3.mp3',
        duree: '30:00',
        imageUrl: 'https://example.com/image-3.jpg',
        oustaz: 'Oustaz C',
        theme: 'Tafsir',
        titre: 'Preche C',
      };
      const nullable = {
        ...nullableSource,
        duree: null,
        imageUrl: null,
        oustaz: null,
        theme: null,
      };
      const storage = new TestStorage();
      storage.seed(KEY, JSON.stringify([blank, missing, nullable]));

      const store = new DownloadedTrackStore(storage);

      expect(store.getDownloads()).toEqual([
        toStoredTrackFromLegacyPreche(blank),
        toStoredTrackFromLegacyPreche(missing as unknown as Preche),
        toStoredTrackFromLegacyPreche(nullable as unknown as Preche),
      ]);
      expect(store.getDownloads().every((item) => !('display' in item))).toBe(true);
      expect(readCollection(storage)).toEqual({ version: 2, items: store.getDownloads() });
      expect(storage.raw(QUARANTINE_KEY)).toBeNull();
      expect(store.status).toMatchObject({
        availability: 'ready',
        storageState: 'current',
        migrationOutcome: 'migrated',
      });
    });

    it('should keep non-empty display fields and omit the blank ones', () => {
      const partial = { ...precheA, duree: '', theme: null, imageUrl: '' };
      const storage = new TestStorage();
      storage.seed(KEY, JSON.stringify([partial]));

      const store = new DownloadedTrackStore(storage);

      expect(store.getDownloads()).toEqual([
        toStoredTrackFromLegacyPreche(partial as unknown as Preche),
      ]);
      expect(store.getDownloads()[0]?.track.interprete).toBe(precheA.oustaz);
      expect(store.getDownloads()[0]?.track.imageUrl).toBeUndefined();
      expect(store.getDownloads()[0]?.display).toEqual({ author: precheA.oustaz });
    });

    it('should quarantine invalid legacy identity or title and preserve raw values', () => {
      const invalidId = { ...precheA, id: '' };
      const invalidAudioUrl = { ...precheA, audioUrl: 42 };
      const invalidTitre = { ...precheA, titre: null };
      const storage = new TestStorage();
      storage.seed(KEY, JSON.stringify([precheA, invalidId, invalidAudioUrl, invalidTitre]));

      const store = new DownloadedTrackStore(storage);

      expect(store.getDownloads()).toEqual([toStoredTrackFromLegacyPreche(precheA)]);
      expect(readCollection(storage)).toEqual({
        version: 2,
        items: [toStoredTrackFromLegacyPreche(precheA)],
      });

      const quarantine = readQuarantine(storage);
      expect(quarantine?.entries).toEqual([
        { reason: 'invalid-legacy', value: invalidId },
        { reason: 'invalid-legacy', value: invalidAudioUrl },
        { reason: 'invalid-legacy', value: invalidTitre },
      ]);
    });

    it('should ignore isHero of any type during legacy migration', () => {
      for (const isHero of [true, false, null, 'true', 1, {}, []]) {
        const storage = new TestStorage();
        storage.seed(KEY, JSON.stringify([{ ...precheA, isHero }]));

        const store = new DownloadedTrackStore(storage);

        expect(store.getDownloads()).toEqual([toStoredTrackFromPreche(precheA)]);
        expect(storage.raw(QUARANTINE_KEY)).toBeNull();
      }
    });

    it('should migrate an empty legacy list to an empty version 2 collection', () => {
      const storage = new TestStorage();
      storage.seed(KEY, '[]');

      const store = new DownloadedTrackStore(storage);

      expect(store.getDownloads()).toEqual([]);
      expect(readCollection(storage)).toEqual({ version: 2, items: [] });
      expect(store.status.availability).toBe('ready');
    });

    it('should keep valid legacy entries and quarantine invalid ones', () => {
      const storage = new TestStorage();
      const invalid = { id: 'broken' };
      storage.seed(KEY, JSON.stringify([precheA, invalid, null]));

      const store = new DownloadedTrackStore(storage);

      expect(store.getDownloads()).toEqual([toStoredTrackFromPreche(precheA)]);
      expect(readCollection(storage)).toEqual({
        version: 2,
        items: [toStoredTrackFromPreche(precheA)],
      });

      const quarantine = readQuarantine(storage);
      expect(quarantine?.entries).toHaveLength(2);
      expect(quarantine?.entries.every((entry) => entry.reason === 'invalid-legacy')).toBe(true);
      expect(quarantine?.entries.map((entry) => entry.value)).toEqual([invalid, null]);
    });

    it('should deduplicate legacy entries by audioTrackKey and quarantine duplicates', () => {
      const storage = new TestStorage();
      const duplicate: Preche = { ...precheA, titre: 'Preche A bis' };
      storage.seed(KEY, JSON.stringify([precheA, duplicate]));

      const store = new DownloadedTrackStore(storage);

      expect(store.getDownloads()).toEqual([toStoredTrackFromPreche(precheA)]);
      expect(readQuarantine(storage)?.entries[0]?.reason).toBe('duplicate');
    });

    it('should stay read-only and preserve corrupted JSON', () => {
      const storage = new TestStorage();
      const raw = '{not-json';
      storage.seed(KEY, raw);

      const store = new DownloadedTrackStore(storage);

      expect(store.getDownloads()).toEqual([]);
      expect(store.status).toMatchObject({
        availability: 'read-only',
        storageState: 'corrupt',
        migrationOutcome: 'preserved',
        readOnly: true,
      });
      expect(storage.raw(KEY)).toBe(raw);
      expect(readQuarantine(storage)?.entries[0]?.reason).toBe('corrupt-json');
      expect(() => store.add(precheTrackA)).toThrow(StoredTrackStorageError);
      expect(storage.raw(KEY)).toBe(raw);
    });

    it('should stay read-only and preserve an unknown structure', () => {
      const storage = new TestStorage();
      const raw = JSON.stringify({ favorites: [] });
      storage.seed(KEY, raw);

      const store = new DownloadedTrackStore(storage);

      expect(store.getDownloads()).toEqual([]);
      expect(store.status).toMatchObject({
        availability: 'read-only',
        storageState: 'invalid',
        migrationOutcome: 'preserved',
      });
      expect(storage.raw(KEY)).toBe(raw);
      expect(readQuarantine(storage)?.entries[0]?.reason).toBe('invalid-structure');
      expect(() => store.add(precheTrackA)).toThrow(StoredTrackStorageError);
    });

    it('should stay read-only and preserve an unknown version', () => {
      const storage = new TestStorage();
      const raw = JSON.stringify({ version: 3, items: [] });
      storage.seed(KEY, raw);

      const store = new DownloadedTrackStore(storage);

      expect(store.getDownloads()).toEqual([]);
      expect(store.status).toMatchObject({
        availability: 'read-only',
        storageState: 'unknown-version',
        migrationOutcome: 'preserved',
      });
      expect(storage.raw(KEY)).toBe(raw);
      expect(readQuarantine(storage)?.entries[0]?.reason).toBe('unknown-version');
      expect(() => store.add(precheTrackA)).toThrow(StoredTrackStorageError);
    });

    it('should stay read-only when a non-empty legacy list has no valid entry', () => {
      const storage = new TestStorage();
      const raw = JSON.stringify([{ id: 'broken' }]);
      storage.seed(KEY, raw);

      const store = new DownloadedTrackStore(storage);

      expect(store.getDownloads()).toEqual([]);
      expect(store.status).toMatchObject({
        availability: 'read-only',
        storageState: 'invalid',
        migrationOutcome: 'preserved',
      });
      expect(storage.raw(KEY)).toBe(raw);
      expect(readQuarantine(storage)?.entries[0]?.reason).toBe('invalid-structure');
      expect(() => store.add(precheTrackA)).toThrow(StoredTrackStorageError);
    });

    it('should restore a valid backup when the main key is missing', () => {
      const storage = new TestStorage();
      storage.seed(BACKUP_KEY, JSON.stringify({ version: 2, items: [storedOf(precheTrackA)] }));

      const store = new DownloadedTrackStore(storage);

      expect(store.getDownloads()).toEqual([storedOf(precheTrackA)]);
      expect(readCollection(storage)).toEqual({ version: 2, items: [storedOf(precheTrackA)] });
      expect(storage.raw(BACKUP_KEY)).toBeNull();
      expect(store.status).toMatchObject({
        availability: 'ready',
        storageState: 'current',
        migrationOutcome: 'recovered',
        backupState: 'absent',
      });
    });

    it('should keep the main collection when an orphan backup exists', () => {
      const storage = new TestStorage();
      storage.seed(KEY, JSON.stringify({ version: 2, items: [storedOf(precheTrackA)] }));
      storage.seed(BACKUP_KEY, JSON.stringify({ version: 2, items: [storedOf(precheTrackB)] }));

      const store = new DownloadedTrackStore(storage);

      expect(store.getDownloads()).toEqual([storedOf(precheTrackA)]);
      expect(readCollection(storage)).toEqual({ version: 2, items: [storedOf(precheTrackA)] });
      expect(storage.raw(BACKUP_KEY)).toBeNull();
      expect(readQuarantine(storage)?.entries[0]?.reason).toBe('orphan-backup');
      expect(store.status.availability).toBe('ready');
      expect(store.status.backupState).toBe('absent');
    });

    it('should run migration idempotently across several initialisations', () => {
      const storage = new TestStorage();
      storage.seed(KEY, JSON.stringify([precheA, precheB]));

      const first = new DownloadedTrackStore(storage);
      const firstCollection = readCollection(storage);
      const second = new DownloadedTrackStore(storage);

      expect(first.getDownloads()).toEqual(second.getDownloads());
      expect(readCollection(storage)).toEqual(firstCollection);
      expect(readQuarantine(storage)).toBeNull();
      expect(second.status.migrationOutcome).toBe('unchanged');
    });

    it('should stay idempotent when migrated display fields were incomplete', () => {
      const incomplete = { ...precheA, duree: '', oustaz: null };
      const storage = new TestStorage();
      storage.seed(KEY, JSON.stringify([incomplete]));

      const first = new DownloadedTrackStore(storage);
      const firstCollection = readCollection(storage);
      const second = new DownloadedTrackStore(storage);

      expect(first.getDownloads()).toEqual([
        toStoredTrackFromLegacyPreche(incomplete as unknown as Preche),
      ]);
      expect(second.getDownloads()).toEqual(first.getDownloads());
      expect(readCollection(storage)).toEqual(firstCollection);
      expect(readQuarantine(storage)).toBeNull();
      expect(second.status.migrationOutcome).toBe('unchanged');
    });
  });

  describe('signal réactif des téléchargements', () => {
    it('should expose migrated legacy downloads through downloadedKeys', () => {
      const storage = new TestStorage();
      storage.seed(KEY, JSON.stringify([precheA, precheB]));

      const store = new DownloadedTrackStore(storage);

      expect(store.downloadedKeys()).toEqual(
        new Set([audioTrackKey(precheTrackA), audioTrackKey(precheTrackB)]),
      );
    });

    it('should update downloadedKeys after add and remove without another event', () => {
      const storage = new TestStorage();
      const store = new DownloadedTrackStore(storage);
      const key = audioTrackKey(precheTrackA);
      const isDownloaded = computed(() => store.downloadedKeys().has(key));

      expect(isDownloaded()).toBe(false);

      store.add(precheTrackA, precheDisplayA, 1);
      expect(isDownloaded()).toBe(true);

      store.remove(precheTrackA);
      expect(isDownloaded()).toBe(false);
    });

    it('should keep keys separate for the same id in two libraries', () => {
      const storage = new TestStorage();
      const store = new DownloadedTrackStore(storage);

      store.add(precheTrackA, precheDisplayA, 1);

      expect(store.downloadedKeys().has(audioTrackKey(precheTrackA))).toBe(true);
      expect(store.downloadedKeys().has(audioTrackKey(khassidaTrack))).toBe(false);

      store.add(khassidaTrack, khassidaDisplay, 2);

      expect(store.downloadedKeys().has(audioTrackKey(precheTrackA))).toBe(true);
      expect(store.downloadedKeys().has(audioTrackKey(khassidaTrack))).toBe(true);
    });
  });

  describe('stockage générique', () => {
    it('should add a preche with its display snapshot and addedAt', () => {
      const storage = new TestStorage();
      const store = new DownloadedTrackStore(storage);

      const stored = store.add(precheTrackA, precheDisplayA, 1_700_000_000_000);

      expect(stored).toEqual({
        track: precheTrackA,
        display: precheDisplayA,
        addedAt: 1_700_000_000_000,
      });
      expect(store.isDownloaded(precheTrackA)).toBe(true);
      expect(store.getDownload(precheTrackA)).toEqual(stored);
      expect(readCollection(storage)).toEqual({ version: 2, items: [stored] });
      expect(store.status.storageState).toBe('current');
    });

    it('should add a khassida without inventing missing data', () => {
      const storage = new TestStorage();
      const store = new DownloadedTrackStore(storage);

      const stored = store.add(khassidaTrack, khassidaDisplay, 10);

      expect(stored.track).toEqual(khassidaTrack);
      expect(stored.display).toEqual(khassidaDisplay);
      expect(store.isDownloaded(khassidaTrack)).toBe(true);
      expect(readCollection(storage)).toEqual({ version: 2, items: [stored] });
    });

    it('should add a taissir track without inventing missing data', () => {
      const storage = new TestStorage();
      const store = new DownloadedTrackStore(storage);

      const stored = store.add(taissirTrack, undefined, 20);

      expect(stored.track).toEqual(taissirTrack);
      expect('display' in stored).toBe(false);
      expect(store.isDownloaded(taissirTrack)).toBe(true);
      expect(readCollection(storage)).toEqual({ version: 2, items: [stored] });
    });

    it('should keep the three libraries in a single collection', () => {
      const storage = new TestStorage();
      const store = new DownloadedTrackStore(storage);

      store.add(precheTrackA, precheDisplayA, 1);
      store.add(khassidaTrack, khassidaDisplay, 2);
      store.add(taissirTrack, undefined, 3);

      const downloads = store.getDownloads();

      expect(downloads.map((item) => item.track.library)).toEqual([
        'preches',
        'khassidas',
        'taissir',
      ]);
      expect(readCollection(storage).items.map((item) => item.track.library)).toEqual([
        'preches',
        'khassidas',
        'taissir',
      ]);
    });

    it('should distinguish two tracks sharing the same id in different libraries', () => {
      const storage = new TestStorage();
      const store = new DownloadedTrackStore(storage);

      expect(audioTrackKey(precheTrackA)).toBe('preches:preche-1');
      expect(audioTrackKey(khassidaTrack)).toBe('khassidas:preche-1');

      store.add(precheTrackA, precheDisplayA, 1);
      store.add(khassidaTrack, khassidaDisplay, 2);

      expect(store.getDownloads()).toHaveLength(2);
      expect(store.isDownloaded(precheTrackA)).toBe(true);
      expect(store.isDownloaded(khassidaTrack)).toBe(true);

      store.remove(precheTrackA);

      expect(store.isDownloaded(precheTrackA)).toBe(false);
      expect(store.isDownloaded(khassidaTrack)).toBe(true);
      expect(store.getDownloads()).toEqual([storedOf(khassidaTrack, khassidaDisplay, 2)]);
    });

    it('should not duplicate an already downloaded track', () => {
      const storage = new TestStorage();
      const store = new DownloadedTrackStore(storage);
      const first = store.add(precheTrackA, precheDisplayA, 1);
      let mainWrites = 0;
      storage.onSetItem = (key) => {
        if (key === KEY) mainWrites += 1;
      };

      const second = store.add(precheTrackA, { author: 'Autre oustaz' }, 2);

      expect(second).toEqual(first);
      expect(store.getDownloads()).toEqual([first]);
      expect(mainWrites).toBe(0);
    });

    it('should remove only the requested track and preserve the others', () => {
      const storage = new TestStorage();
      const store = new DownloadedTrackStore(storage);

      store.add(precheTrackA, precheDisplayA, 1);
      store.add(khassidaTrack, khassidaDisplay, 2);
      store.add(taissirTrack, undefined, 3);

      expect(store.remove(khassidaTrack)).toBe(true);

      expect(store.isDownloaded(precheTrackA)).toBe(true);
      expect(store.isDownloaded(khassidaTrack)).toBe(false);
      expect(store.isDownloaded(taissirTrack)).toBe(true);
      expect(store.getDownloads()).toEqual([
        storedOf(precheTrackA, precheDisplayA, 1),
        storedOf(taissirTrack, undefined, 3),
      ]);
      expect(readCollection(storage)).toEqual({
        version: 2,
        items: [storedOf(precheTrackA, precheDisplayA, 1), storedOf(taissirTrack, undefined, 3)],
      });
    });

    it('should return false without writing when removing an absent track', () => {
      const storage = new TestStorage();
      const store = new DownloadedTrackStore(storage);
      store.add(precheTrackA, precheDisplayA, 1);
      const before = storage.raw(KEY);
      let mainWrites = 0;
      storage.onSetItem = (key) => {
        if (key === KEY) mainWrites += 1;
      };

      expect(store.remove(khassidaTrack)).toBe(false);

      expect(mainWrites).toBe(0);
      expect(storage.raw(KEY)).toBe(before);
    });

    it('should persist an empty collection when removing the last track', () => {
      const storage = new TestStorage();
      const store = new DownloadedTrackStore(storage);
      store.add(precheTrackA, precheDisplayA, 1);

      expect(store.remove(precheTrackA)).toBe(true);

      expect(store.getDownloads()).toEqual([]);
      expect(readCollection(storage)).toEqual({ version: 2, items: [] });
      expect(storage.raw(KEY)).not.toBeNull();
      expect(store.status.storageState).toBe('current');
    });

    it('should return null when a track is absent', () => {
      const store = new DownloadedTrackStore(new TestStorage());

      expect(store.getDownload(khassidaTrack)).toBeNull();
      expect(store.isDownloaded(khassidaTrack)).toBe(false);
    });

    it('should use Date.now by default for addedAt', () => {
      vi.spyOn(Date, 'now').mockReturnValue(42);
      const store = new DownloadedTrackStore(new TestStorage());

      const stored = store.add(precheTrackA);

      expect(stored.addedAt).toBe(42);
    });

    it('should not expose its internal collection', () => {
      const storage = new TestStorage();
      const store = new DownloadedTrackStore(storage);
      store.add(precheTrackA, precheDisplayA, 1);

      const exposed = store.getDownloads();
      exposed[0]!.track.titre = 'Titre modifie';
      exposed[0]!.display!.author = 'Auteur modifie';
      exposed.pop();

      expect(store.getDownloads()).toEqual([storedOf(precheTrackA, precheDisplayA, 1)]);
    });

    it('should return a defensive copy from getDownload', () => {
      const storage = new TestStorage();
      const store = new DownloadedTrackStore(storage);
      store.add(precheTrackA, precheDisplayA, 1);

      const exposed = store.getDownload(precheTrackA)!;
      exposed.track.titre = 'Titre modifie';
      exposed.display!.author = 'Auteur modifie';
      exposed.addedAt = 99;

      expect(store.getDownload(precheTrackA)).toEqual(storedOf(precheTrackA, precheDisplayA, 1));
    });
  });

  describe('mise à jour explicite (upsert)', () => {
    it('should replace the track while preserving addedAt and display by default', () => {
      const storage = new TestStorage();
      const store = new DownloadedTrackStore(storage);
      store.add(precheTrackA, precheDisplayA, 1);
      const updated: AudioTrack = {
        ...precheTrackA,
        audioUrl: 'https://example.com/audio-1-v2.mp3',
        titre: 'Preche A v2',
      };

      const stored = store.upsert(updated);

      expect(stored).toEqual({
        track: updated,
        display: precheDisplayA,
        addedAt: 1,
      });
      expect(store.getDownloads()).toEqual([stored]);
      expect(readCollection(storage)).toEqual({ version: 2, items: [stored] });
    });

    it('should replace display and addedAt when explicitly provided', () => {
      const storage = new TestStorage();
      const store = new DownloadedTrackStore(storage);
      store.add(precheTrackA, precheDisplayA, 1);
      const display: StoredTrackDisplay = { duration: '12:00', category: 'Tafsir' };

      const stored = store.upsert({ ...precheTrackA, titre: 'Preche A v2' }, display, 2);

      expect(stored.display).toEqual(display);
      expect(stored.addedAt).toBe(2);
      expect(store.getDownload(precheTrackA)).toEqual(stored);
    });

    it('should add the track when it is absent', () => {
      const storage = new TestStorage();
      const store = new DownloadedTrackStore(storage);

      const stored = store.upsert(khassidaTrack, khassidaDisplay, 5);

      expect(store.getDownloads()).toEqual([storedOf(khassidaTrack, khassidaDisplay, 5)]);
      expect(stored).toEqual(storedOf(khassidaTrack, khassidaDisplay, 5));
      expect(store.isDownloaded(khassidaTrack)).toBe(true);
    });

    it('should not touch other tracks or their order', () => {
      const storage = new TestStorage();
      const store = new DownloadedTrackStore(storage);
      store.add(precheTrackA, precheDisplayA, 1);
      store.add(precheTrackB, undefined, 2);
      const updated: AudioTrack = { ...precheTrackA, titre: 'Preche A v2' };

      store.upsert(updated, { author: 'Nouveau' }, 10);

      expect(store.getDownloads()).toEqual([
        { track: updated, display: { author: 'Nouveau' }, addedAt: 10 },
        storedOf(precheTrackB, undefined, 2),
      ]);
      expect(readCollection(storage).items).toEqual([
        { track: updated, display: { author: 'Nouveau' }, addedAt: 10 },
        storedOf(precheTrackB, undefined, 2),
      ]);
    });

    it('should reject an invalid track without writing or entering read-only', () => {
      const storage = new TestStorage();
      const store = new DownloadedTrackStore(storage);

      expect(() => store.upsert({ ...precheTrackA, audioUrl: '' })).toThrow(
        StoredTrackStorageError,
      );

      expect(store.readOnly).toBe(false);
      expect(storage.raw(KEY)).toBeNull();
    });

    it('should reject an invalid display or addedAt', () => {
      const store = new DownloadedTrackStore(new TestStorage());

      expect(() => store.upsert(precheTrackA, { author: '' })).toThrow(StoredTrackStorageError);
      expect(() => store.upsert(precheTrackA, undefined, Number.NaN)).toThrow(
        StoredTrackStorageError,
      );
      expect(store.readOnly).toBe(false);
    });

    it('should respect read-only mode', () => {
      const storage = new TestStorage();
      const raw = '{not-json';
      storage.seed(KEY, raw);
      const store = new DownloadedTrackStore(storage);

      expect(() => store.upsert(precheTrackA)).toThrow(StoredTrackStorageError);
      expect(storage.raw(KEY)).toBe(raw);
    });

    it('should not mutate memory when the save fails', () => {
      const storage = new TestStorage();
      const store = new DownloadedTrackStore(storage);
      store.add(precheTrackA, precheDisplayA, 1);
      const before = store.getDownloads();
      storage.onSetItem = (key) => {
        if (key === KEY) throw new Error('quota exceeded');
      };

      expect(() => store.upsert({ ...precheTrackA, titre: 'Preche A v2' })).toThrow();

      expect(store.getDownloads()).toEqual(before);
      expect(readCollection(storage).items).toEqual(before);
      expect(store.readOnly).toBe(true);
    });
  });

  describe('concurrence entre instances', () => {
    it('should merge additions from two instances created before any mutation', () => {
      const storage = new TestStorage();
      const first = new DownloadedTrackStore(storage);
      const second = new DownloadedTrackStore(storage);

      first.add(precheTrackA, precheDisplayA, 1);
      second.add(precheTrackB, undefined, 2);

      expect(tracksOf(storage)).toEqual([precheTrackA, precheTrackB]);
      expect(first.hasExternalChanges()).toBe(true);
      expect(second.hasExternalChanges()).toBe(false);
    });

    it('should not resurrect a track removed by another instance', () => {
      const storage = new TestStorage();
      const first = new DownloadedTrackStore(storage);
      const second = new DownloadedTrackStore(storage);

      first.add(precheTrackA, precheDisplayA, 1);
      second.add(precheTrackB, undefined, 2);
      first.remove(precheTrackA);

      expect(tracksOf(storage)).toEqual([precheTrackB]);

      second.add(taissirTrack, undefined, 3);

      expect(tracksOf(storage)).toEqual([precheTrackB, taissirTrack]);
      expect(second.isDownloaded(precheTrackA)).toBe(false);
    });

    it('should detect an external modification and integrate it on refresh', () => {
      const storage = new TestStorage();
      const first = new DownloadedTrackStore(storage);
      const second = new DownloadedTrackStore(storage);

      expect(second.hasExternalChanges()).toBe(false);

      first.add(precheTrackA, precheDisplayA, 1);

      expect(second.hasExternalChanges()).toBe(true);
      expect(second.getDownloads()).toEqual([]);

      second.refresh();

      expect(second.hasExternalChanges()).toBe(false);
      expect(second.getDownloads()).toEqual([storedOf(precheTrackA, precheDisplayA, 1)]);
    });

    it('should retry after a concurrent write and keep the external addition', () => {
      const storage = new TestStorage();
      const first = new DownloadedTrackStore(storage);
      first.add(precheTrackA, precheDisplayA, 1);
      const second = new DownloadedTrackStore(storage);
      let clobbered = false;

      storage.onAfterSetItem = (key) => {
        if (key !== KEY || clobbered) return;

        clobbered = true;
        storage.seed(
          KEY,
          JSON.stringify({
            version: 2,
            items: [
              storedOf(precheTrackA, precheDisplayA, 1),
              storedOf(taissirTrack, undefined, 2),
            ],
          }),
        );
      };

      const stored = second.add(precheTrackB, undefined, 3);

      expect(clobbered).toBe(true);
      expect(stored).toEqual(storedOf(precheTrackB, undefined, 3));
      expect(readCollection(storage).items).toEqual([
        storedOf(precheTrackA, precheDisplayA, 1),
        storedOf(taissirTrack, undefined, 2),
        storedOf(precheTrackB, undefined, 3),
      ]);
      expect(second.getDownloads()).toEqual(readCollection(storage).items);
    });

    it('should enter read-only after persistent divergence without losing data', () => {
      const storage = new TestStorage();
      const first = new DownloadedTrackStore(storage);
      first.add(precheTrackA, precheDisplayA, 1);
      const second = new DownloadedTrackStore(storage);
      const external = JSON.stringify({
        version: 2,
        items: [storedOf(precheTrackA, precheDisplayA, 1)],
      });

      storage.onAfterSetItem = (key) => {
        if (key === KEY) storage.seed(KEY, external);
      };

      expect(() => second.add(precheTrackB, undefined, 2)).toThrow(StoredTrackStorageError);

      expect(second.readOnly).toBe(true);
      expect(second.status).toMatchObject({
        availability: 'read-only',
        storageState: 'current',
        readOnly: true,
      });
      expect(second.status.error).toBeInstanceOf(StoredTrackStorageError);
      expect(storage.raw(KEY)).toBe(external);
      expect(second.getDownloads()).toEqual([storedOf(precheTrackA, precheDisplayA, 1)]);
      expect(() => second.add(taissirTrack, undefined, 3)).toThrow(StoredTrackStorageError);
      expect(second.getDownloads()).toEqual([storedOf(precheTrackA, precheDisplayA, 1)]);
    });
  });

  describe('lecture seule et reprise', () => {
    it('should enter read-only after a write failure and keep the error', () => {
      const storage = new TestStorage();
      const store = new DownloadedTrackStore(storage);
      storage.onSetItem = (key) => {
        if (key === KEY) throw new Error('quota exceeded');
      };

      let failure: unknown;

      try {
        store.add(precheTrackA, precheDisplayA, 1);
      } catch (error) {
        failure = error;
      }

      expect(failure).toBeInstanceOf(StoredTrackStorageError);
      expect(store.status).toMatchObject({
        availability: 'read-only',
        readOnly: true,
      });
      expect(store.status.error).toBe(failure);
      expect(store.getDownloads()).toEqual([]);
      expect(storage.raw(KEY)).toBeNull();
      expect(() => store.add(precheTrackA)).toThrow(StoredTrackStorageError);
      expect(store.status.error).toBe(failure);
    });

    it('should report unavailable storage when access is lost after initialization', () => {
      const storage = new TestStorage();
      const store = new DownloadedTrackStore(storage);
      store.add(precheTrackA, precheDisplayA, 1);
      const before = store.getDownloads();
      const persistedBefore = storage.raw(KEY);

      storage.onGetItem = (key) => {
        if (key === KEY) throw new Error('access denied');
      };

      expect(() => store.add(precheTrackB, undefined, 2)).toThrow(StoredTrackStorageError);

      expect(store.status).toMatchObject({
        availability: 'unavailable',
        storageState: 'unavailable',
        backupState: 'unknown',
        readOnly: true,
      });
      expect(store.status.error).toBeInstanceOf(StoredTrackStorageError);
      expect(store.getDownloads()).toEqual(before);
      expect(storage.raw(KEY)).toBe(persistedBefore);
    });

    it('should report read-only when the persisted data becomes invalid after initialization', () => {
      const storage = new TestStorage();
      const store = new DownloadedTrackStore(storage);
      store.add(precheTrackA, precheDisplayA, 1);
      const before = store.getDownloads();

      storage.seed(KEY, '{not-json');

      expect(() => store.add(precheTrackB, undefined, 2)).toThrow(StoredTrackStorageError);

      expect(store.status).toMatchObject({
        availability: 'read-only',
        storageState: 'corrupt',
        readOnly: true,
      });
      expect(store.status.error).toBeInstanceOf(StoredTrackStorageError);
      expect(store.getDownloads()).toEqual(before);
      expect(storage.raw(KEY)).toBe('{not-json');
    });

    it('should restore writing after refresh once the storage is safe again', () => {
      const storage = new TestStorage();
      const store = new DownloadedTrackStore(storage);
      let failing = true;

      storage.onSetItem = (key) => {
        if (key === KEY && failing) throw new Error('quota exceeded');
      };

      expect(() => store.add(precheTrackA, precheDisplayA, 1)).toThrow(StoredTrackStorageError);
      expect(store.readOnly).toBe(true);

      failing = false;

      expect(store.refresh()).toMatchObject({ availability: 'ready', readOnly: false });

      const stored = store.add(precheTrackA, precheDisplayA, 1);

      expect(store.getDownloads()).toEqual([stored]);
    });

    it('should not restore writing when refresh still finds an unsafe state', () => {
      const storage = new TestStorage();
      const store = new DownloadedTrackStore(storage);
      let failing = true;

      storage.onSetItem = (key) => {
        if (key === KEY && failing) throw new Error('quota exceeded');
      };

      expect(() => store.add(precheTrackA, precheDisplayA, 1)).toThrow(StoredTrackStorageError);

      failing = false;
      storage.seed(KEY, '{not-json');
      store.refresh();

      expect(store.readOnly).toBe(true);
      expect(store.status.storageState).toBe('corrupt');
      expect(() => store.add(precheTrackA)).toThrow(StoredTrackStorageError);
    });

    it('should reflect the real storage state when a mutation changes nothing', () => {
      const store = new DownloadedTrackStore(new TestStorage());

      expect(store.status.storageState).toBe('missing');
      expect(store.remove(precheTrackA)).toBe(false);
      expect(store.status.storageState).toBe('missing');
    });

    it('should report unavailable storage without throwing', () => {
      const storage = new TestStorage();
      storage.onGetItem = () => {
        throw new Error('access denied');
      };

      const store = new DownloadedTrackStore(storage);

      expect(store.status).toMatchObject({
        availability: 'unavailable',
        storageState: 'unavailable',
        readOnly: true,
        backupState: 'unknown',
      });
      expect(store.getDownloads()).toEqual([]);
      expect(store.isDownloaded(precheTrackA)).toBe(false);
      expect(() => store.add(precheTrackA)).toThrow(StoredTrackStorageError);
      expect(() => store.remove(precheTrackA)).toThrow(StoredTrackStorageError);
    });
  });

  describe('récupération depuis un backup', () => {
    it('should quarantine a corrupted main value and restore a valid v2 backup', () => {
      const storage = new TestStorage();
      const backup: StoredTrackCollection = {
        version: 2,
        items: [storedOf(precheTrackA, precheDisplayA, 1)],
      };
      storage.seed(KEY, '{not-json');
      storage.seed(BACKUP_KEY, JSON.stringify(backup));

      const store = new DownloadedTrackStore(storage);

      expect(store.getDownloads()).toEqual(backup.items);
      expect(readCollection(storage)).toEqual(backup);
      expect(storage.raw(BACKUP_KEY)).toBeNull();
      expect(store.status).toMatchObject({
        availability: 'ready',
        storageState: 'current',
        migrationOutcome: 'recovered',
        backupState: 'absent',
      });
      expect(readQuarantine(storage)?.entries).toEqual([
        { reason: 'corrupt-json', value: '{not-json' },
      ]);
    });

    it('should quarantine an invalid main value and restore a valid backup', () => {
      const storage = new TestStorage();
      const raw = JSON.stringify({ favorites: [] });
      const backup: StoredTrackCollection = {
        version: 2,
        items: [storedOf(khassidaTrack, khassidaDisplay, 2)],
      };
      storage.seed(KEY, raw);
      storage.seed(BACKUP_KEY, JSON.stringify(backup));

      const store = new DownloadedTrackStore(storage);

      expect(store.getDownloads()).toEqual(backup.items);
      expect(readCollection(storage)).toEqual(backup);
      expect(store.status.migrationOutcome).toBe('recovered');
      expect(readQuarantine(storage)?.entries).toEqual([
        { reason: 'invalid-structure', value: raw },
      ]);
    });

    it('should preserve a corrupted main value when the backup is invalid', () => {
      const storage = new TestStorage();
      storage.seed(KEY, '{not-json');
      storage.seed(BACKUP_KEY, '{broken-backup');

      const store = new DownloadedTrackStore(storage);

      expect(store.getDownloads()).toEqual([]);
      expect(storage.raw(KEY)).toBe('{not-json');
      expect(storage.raw(BACKUP_KEY)).toBe('{broken-backup');
      expect(store.status).toMatchObject({
        availability: 'read-only',
        storageState: 'corrupt',
        migrationOutcome: 'preserved',
        readOnly: true,
        backupState: 'present',
      });
      expect(readQuarantine(storage)?.entries).toEqual([
        { reason: 'corrupt-json', value: '{not-json' },
      ]);
    });

    it('should preserve a corrupted main value when the backup is empty', () => {
      const storage = new TestStorage();
      storage.seed(KEY, '{not-json');
      storage.seed(BACKUP_KEY, '[]');

      const store = new DownloadedTrackStore(storage);

      expect(store.getDownloads()).toEqual([]);
      expect(storage.raw(KEY)).toBe('{not-json');
      expect(storage.raw(BACKUP_KEY)).toBe('[]');
      expect(store.status).toMatchObject({
        availability: 'read-only',
        migrationOutcome: 'preserved',
        backupState: 'present',
      });
    });

    it('should keep the original value and backup when restoring fails to write', () => {
      const storage = new TestStorage();
      const backup = JSON.stringify({ version: 2, items: [storedOf(precheTrackA)] });
      storage.seed(KEY, '{not-json');
      storage.seed(BACKUP_KEY, backup);
      storage.onSetItem = (key) => {
        if (key === KEY) throw new Error('write failure');
      };

      const store = new DownloadedTrackStore(storage);

      expect(store.getDownloads()).toEqual([]);
      expect(storage.raw(KEY)).toBe('{not-json');
      expect(storage.raw(BACKUP_KEY)).toBe(backup);
      expect(store.status).toMatchObject({
        availability: 'read-only',
        migrationOutcome: 'failed',
        readOnly: true,
        backupState: 'present',
      });
      expect(readQuarantine(storage)?.entries[0]?.reason).toBe('corrupt-json');
      expect(() => store.add(precheTrackA)).toThrow(StoredTrackStorageError);
    });

    it('should restore the original value and keep the backup when verification fails', () => {
      const storage = new TestStorage();
      const original = '{not-json';
      const backup = JSON.stringify({ version: 2, items: [storedOf(precheTrackA)] });
      storage.seed(KEY, original);
      storage.seed(BACKUP_KEY, backup);
      let mainWrites = 0;

      storage.onAfterSetItem = (key) => {
        if (key !== KEY) return;

        mainWrites += 1;

        if (mainWrites === 1) {
          storage.seed(KEY, JSON.stringify({ version: 2, items: [] }));
        }
      };

      const store = new DownloadedTrackStore(storage);

      expect(store.getDownloads()).toEqual([]);
      expect(storage.raw(KEY)).toBe(original);
      expect(storage.raw(BACKUP_KEY)).toBe(backup);
      expect(store.status).toMatchObject({
        availability: 'read-only',
        storageState: 'corrupt',
        migrationOutcome: 'failed',
        readOnly: true,
        backupState: 'present',
      });
      expect(() => store.add(precheTrackA)).toThrow(StoredTrackStorageError);
    });

    it('should keep the clobbered value and the backup when restoration also fails', () => {
      const storage = new TestStorage();
      const backup = JSON.stringify({ version: 2, items: [storedOf(precheTrackA)] });
      storage.seed(KEY, '{not-json');
      storage.seed(BACKUP_KEY, backup);
      let mainWrites = 0;

      storage.onSetItem = (key) => {
        if (key !== KEY) return;

        mainWrites += 1;

        if (mainWrites === 2) throw new Error('restore failure');
      };
      storage.onAfterSetItem = (key) => {
        if (key === KEY && mainWrites === 1) {
          storage.seed(KEY, JSON.stringify({ version: 2, items: [] }));
        }
      };

      const store = new DownloadedTrackStore(storage);

      expect(store.getDownloads()).toEqual([]);
      expect(storage.raw(KEY)).toBe(JSON.stringify({ version: 2, items: [] }));
      expect(storage.raw(BACKUP_KEY)).toBe(backup);
      expect(store.status).toMatchObject({
        availability: 'read-only',
        storageState: 'current',
        migrationOutcome: 'failed',
        readOnly: true,
        backupState: 'present',
      });
      expect(() => store.add(precheTrackA)).toThrow(StoredTrackStorageError);
    });

    it('should keep the readable legacy conversion after a failed migration verification', () => {
      const storage = new TestStorage();
      const original = JSON.stringify([precheA]);
      storage.seed(KEY, original);
      let mainWrites = 0;

      storage.onAfterSetItem = (key) => {
        if (key !== KEY) return;

        mainWrites += 1;

        if (mainWrites === 1) {
          storage.seed(KEY, JSON.stringify({ version: 2, items: [] }));
        }
      };

      const store = new DownloadedTrackStore(storage);

      expect(store.getDownloads()).toEqual([toStoredTrackFromPreche(precheA)]);
      expect(store.downloadedKeys()).toEqual(new Set([audioTrackKey(precheTrackA)]));
      expect(storage.raw(KEY)).toBe(original);
      expect(storage.raw(BACKUP_KEY)).toBeNull();
      expect(store.status).toMatchObject({
        availability: 'read-only',
        storageState: 'legacy',
        migrationOutcome: 'failed',
        readOnly: true,
        backupState: 'absent',
      });
      expect(() => store.add(precheTrackA)).toThrow(StoredTrackStorageError);
    });

    it('should keep the backup when the legacy restoration also fails', () => {
      const storage = new TestStorage();
      const original = JSON.stringify([precheA]);
      storage.seed(KEY, original);
      let mainWrites = 0;

      storage.onSetItem = (key) => {
        if (key !== KEY) return;

        mainWrites += 1;

        if (mainWrites === 2) throw new Error('restore failure');
      };
      storage.onAfterSetItem = (key) => {
        if (key === KEY && mainWrites === 1) {
          storage.seed(KEY, JSON.stringify({ version: 2, items: [] }));
        }
      };

      const store = new DownloadedTrackStore(storage);

      expect(store.getDownloads()).toEqual([]);
      expect(storage.raw(KEY)).toBe(JSON.stringify({ version: 2, items: [] }));
      expect(storage.raw(BACKUP_KEY)).toBe(original);
      expect(store.status).toMatchObject({
        availability: 'read-only',
        storageState: 'current',
        migrationOutcome: 'failed',
        readOnly: true,
        backupState: 'present',
      });
    });

    it('should be idempotent after a successful recovery', () => {
      const storage = new TestStorage();
      storage.seed(KEY, '{not-json');
      storage.seed(BACKUP_KEY, JSON.stringify({ version: 2, items: [storedOf(precheTrackA)] }));

      const first = new DownloadedTrackStore(storage);
      const rawAfterFirst = storage.raw(KEY);
      const quarantineAfterFirst = storage.raw(QUARANTINE_KEY);
      const second = new DownloadedTrackStore(storage);

      expect(second.getDownloads()).toEqual(first.getDownloads());
      expect(storage.raw(KEY)).toBe(rawAfterFirst);
      expect(storage.raw(QUARANTINE_KEY)).toBe(quarantineAfterFirst);
      expect(storage.raw(BACKUP_KEY)).toBeNull();
      expect(second.status.migrationOutcome).toBe('unchanged');
    });
  });

  describe('échec de migration et relecture réelle', () => {
    it('should keep the readable legacy conversion after a write failure', () => {
      const storage = new TestStorage();
      const original = JSON.stringify([precheA, precheB]);
      storage.seed(KEY, original);
      storage.onSetItem = (key) => {
        if (key === KEY) throw new Error('quota exceeded');
      };

      const store = new DownloadedTrackStore(storage);

      expect(store.getDownloads()).toEqual([
        toStoredTrackFromPreche(precheA),
        toStoredTrackFromPreche(precheB),
      ]);
      expect(store.downloadedKeys()).toEqual(
        new Set([audioTrackKey(precheTrackA), audioTrackKey(precheTrackB)]),
      );
      expect(storage.raw(KEY)).toBe(original);
      expect(store.status).toMatchObject({
        availability: 'read-only',
        storageState: 'legacy',
        migrationOutcome: 'failed',
        readOnly: true,
      });
      expect(() => store.add(precheTrackA)).toThrow(StoredTrackStorageError);
    });

    it.each([
      ['invalid', JSON.stringify({ unexpected: true })],
      ['corrupt', '{not-json'],
    ])(
      'should not expose the legacy conversion when the reread is %s after a failure',
      (state, rereadRaw) => {
        const storage = new TestStorage();
        const original = JSON.stringify([precheA]);
        storage.seed(KEY, original);
        let mainWrites = 0;

        storage.onSetItem = (key) => {
          if (key !== KEY) return;

          mainWrites += 1;

          if (mainWrites === 2) throw new Error('restore failure');
        };
        storage.onAfterSetItem = (key) => {
          if (key === KEY && mainWrites === 1) storage.seed(KEY, rereadRaw);
        };

        const store = new DownloadedTrackStore(storage);

        expect(store.getDownloads()).toEqual([]);
        expect(store.downloadedKeys()).toEqual(new Set());
        expect(storage.raw(KEY)).toBe(rereadRaw);
        expect(storage.raw(BACKUP_KEY)).toBe(original);
        expect(store.status).toMatchObject({
          availability: 'read-only',
          storageState: state,
          migrationOutcome: 'failed',
          readOnly: true,
          backupState: 'present',
        });
        expect(() => store.add(precheTrackA)).toThrow(StoredTrackStorageError);
      },
    );

    it('should not expose the legacy conversion when the reread is unavailable after a failure', () => {
      const storage = new TestStorage();
      const original = JSON.stringify([precheA]);
      storage.seed(KEY, original);
      let readUnavailable = false;

      storage.onSetItem = (key) => {
        if (key !== KEY) return;

        readUnavailable = true;
        throw new Error('write failure');
      };
      storage.onGetItem = (key) => {
        if (key === KEY && readUnavailable) throw new Error('access denied');
      };

      const store = new DownloadedTrackStore(storage);

      expect(store.getDownloads()).toEqual([]);
      expect(store.downloadedKeys()).toEqual(new Set());
      expect(store.status).toMatchObject({
        availability: 'unavailable',
        storageState: 'unavailable',
        migrationOutcome: 'failed',
        readOnly: true,
        backupState: 'unknown',
      });
      expect(() => store.add(precheTrackA)).toThrow(StoredTrackStorageError);
    });
  });

  describe('robustesse', () => {
    it('should stay read-only when the quarantine cannot be written', () => {
      const storage = new TestStorage();
      const raw = '{not-json';
      const quarantineRaw = '{broken-quarantine';
      storage.seed(KEY, raw);
      storage.seed(QUARANTINE_KEY, quarantineRaw);

      const store = new DownloadedTrackStore(storage);

      expect(store.status).toMatchObject({
        availability: 'read-only',
        readOnly: true,
        quarantineSatisfied: false,
      });
      expect(storage.raw(KEY)).toBe(raw);
      expect(storage.raw(QUARANTINE_KEY)).toBe(quarantineRaw);
      expect(() => store.add(precheTrackA)).toThrow(StoredTrackStorageError);
    });

    it('should stay read-only when the backup cannot be removed', () => {
      const storage = new TestStorage();
      storage.seed(KEY, JSON.stringify({ version: 2, items: [storedOf(precheTrackA)] }));
      storage.seed(BACKUP_KEY, JSON.stringify({ version: 2, items: [storedOf(precheTrackB)] }));
      storage.onRemoveItem = (key) => (key === BACKUP_KEY ? false : undefined);

      const store = new DownloadedTrackStore(storage);

      expect(store.getDownloads()).toEqual([storedOf(precheTrackA)]);
      expect(store.status).toMatchObject({
        availability: 'read-only',
        readOnly: true,
        backupState: 'present',
      });
      expect(storage.raw(BACKUP_KEY)).not.toBeNull();
      expect(() => store.remove(precheTrackA)).toThrow(StoredTrackStorageError);
      expect(readCollection(storage)).toEqual({ version: 2, items: [storedOf(precheTrackA)] });
    });

    it('should allow a preserved outcome with a ready availability', () => {
      const storage = new TestStorage();
      storage.seed(BACKUP_KEY, '[]');

      const store = new DownloadedTrackStore(storage);

      expect(store.status).toMatchObject({
        availability: 'ready',
        storageState: 'missing',
        migrationOutcome: 'preserved',
        readOnly: false,
        backupState: 'absent',
      });
      expect(storage.raw(BACKUP_KEY)).toBeNull();
      expect(readQuarantine(storage)?.entries[0]?.reason).toBe('orphan-backup');
      expect(store.add(precheTrackA, precheDisplayA, 1)).toEqual(
        storedOf(precheTrackA, precheDisplayA, 1),
      );
    });

    it('should reject an invalid add even when the key already exists', () => {
      const storage = new TestStorage();
      const store = new DownloadedTrackStore(storage);
      store.add(precheTrackA, precheDisplayA, 1);
      const before = storage.raw(KEY);

      expect(() => store.add({ ...precheTrackA, titre: '' })).toThrow(StoredTrackStorageError);

      expect(storage.raw(KEY)).toBe(before);
      expect(store.getDownloads()).toEqual([storedOf(precheTrackA, precheDisplayA, 1)]);
      expect(store.readOnly).toBe(false);
    });

    it('should reject an invalid add on an empty storage without writing', () => {
      const storage = new TestStorage();
      const store = new DownloadedTrackStore(storage);

      expect(() => store.add({ ...precheTrackA, audioUrl: '' })).toThrow(StoredTrackStorageError);

      expect(storage.raw(KEY)).toBeNull();
      expect(store.readOnly).toBe(false);
    });

    it('should not touch warate_favoris', () => {
      const storage = new TestStorage();
      const favorisRaw = JSON.stringify([precheB]);
      storage.seed('warate_favoris', favorisRaw);

      const store = new DownloadedTrackStore(storage);
      store.add(precheTrackA, precheDisplayA, 1);
      store.remove(precheTrackA);

      expect(storage.raw('warate_favoris')).toBe(favorisRaw);
      expect(storage.raw('warate_favoris:quarantine')).toBeNull();
      expect(storage.raw('warate_favoris:backup')).toBeNull();
    });

    it('should return a frozen copy of its status', () => {
      const store = new DownloadedTrackStore(new TestStorage());
      const status = store.status;

      expect(Object.isFrozen(status)).toBe(true);
      expect(() => {
        status.readOnly = true;
      }).toThrow(TypeError);

      expect(store.status.readOnly).toBe(false);
      expect(store.status.availability).toBe('ready');
    });
  });

  describe('synchronisation externe passive (P9)', () => {
    it('should integrate an addition from another instance without writing', () => {
      const storage = new TestStorage();
      const first = new DownloadedTrackStore(storage);
      const second = new DownloadedTrackStore(storage);

      first.add(precheTrackA, precheDisplayA, 1);
      const setItem = vi.spyOn(storage, 'setItem');

      const result = second.syncFromExternalStorage();

      expect(result.changed).toBe(true);
      expect(result.status.availability).toBe('ready');
      expect(second.getDownloads()).toEqual([storedOf(precheTrackA, precheDisplayA, 1)]);
      expect(second.downloadedKeys()).toEqual(new Set([audioTrackKey(precheTrackA)]));
      expect(setItem).not.toHaveBeenCalled();
    });

    it('should integrate a removal from another instance without resurrecting it', () => {
      const storage = new TestStorage();
      const first = new DownloadedTrackStore(storage);

      first.add(precheTrackA, precheDisplayA, 1);
      first.add(precheTrackB, undefined, 2);
      const second = new DownloadedTrackStore(storage);

      first.remove(precheTrackA);
      const setItem = vi.spyOn(storage, 'setItem');

      expect(second.syncFromExternalStorage()).toMatchObject({ changed: true });
      expect(second.getDownloads()).toEqual([storedOf(precheTrackB, undefined, 2)]);
      expect(second.isDownloaded(precheTrackA)).toBe(false);
      expect(setItem).not.toHaveBeenCalled();
    });

    it('should report no change when the persisted value is already known', () => {
      const storage = new TestStorage();
      const store = new DownloadedTrackStore(storage);

      store.add(precheTrackA, precheDisplayA, 1);

      expect(store.hasExternalChanges()).toBe(false);
      expect(store.syncFromExternalStorage()).toMatchObject({ changed: false });
      expect(store.getDownloads()).toEqual([storedOf(precheTrackA, precheDisplayA, 1)]);
    });

    it('should keep the last known downloads when storage becomes unavailable', () => {
      const storage = new TestStorage();
      const store = new DownloadedTrackStore(storage);

      store.add(precheTrackA, precheDisplayA, 1);
      storage.onGetItem = (key) => {
        if (key === KEY) throw new Error('access denied');
      };

      const result = store.syncFromExternalStorage();

      expect(result.changed).toBe(false);
      expect(result.status).toMatchObject({
        availability: 'unavailable',
        storageState: 'unavailable',
        backupState: 'unknown',
      });
      expect(store.getDownloads()).toEqual([storedOf(precheTrackA, precheDisplayA, 1)]);
      expect(store.downloadedKeys()).toEqual(new Set([audioTrackKey(precheTrackA)]));
      expect(store.hasExternalChanges()).toBe(true);

      storage.onGetItem = undefined;

      expect(store.syncFromExternalStorage()).toMatchObject({
        changed: false,
        status: { availability: 'ready', storageState: 'current' },
      });
      expect(store.getDownloads()).toEqual([storedOf(precheTrackA, precheDisplayA, 1)]);
    });

    it('should preserve memory and quarantine state when an external value is corrupt', () => {
      const storage = new TestStorage();
      const store = new DownloadedTrackStore(storage);

      store.add(precheTrackA, precheDisplayA, 1);
      storage.seed(KEY, '{not-json');

      const result = store.syncFromExternalStorage();

      expect(result.changed).toBe(false);
      expect(result.status.storageState).toBe('corrupt');
      expect(store.getDownloads()).toEqual([storedOf(precheTrackA, precheDisplayA, 1)]);
      expect(storage.raw(KEY)).toBe('{not-json');
      expect(storage.raw(QUARANTINE_KEY)).toBeNull();
    });

    it('should defer integration while a backup is present', () => {
      const storage = new TestStorage();
      const store = new DownloadedTrackStore(storage);
      const external: StoredTrackCollection = { version: 2, items: [storedOf(precheTrackB)] };

      storage.seed(KEY, JSON.stringify(external));
      storage.seed(BACKUP_KEY, JSON.stringify({ version: 2, items: [storedOf(precheTrackA)] }));
      const setItem = vi.spyOn(storage, 'setItem');
      const removeItem = vi.spyOn(storage, 'removeItem');

      expect(store.syncFromExternalStorage()).toMatchObject({
        changed: false,
        status: { backupState: 'present' },
      });
      expect(store.getDownloads()).toEqual([]);
      expect(storage.raw(BACKUP_KEY)).not.toBeNull();
      expect(setItem).not.toHaveBeenCalled();
      expect(removeItem).not.toHaveBeenCalled();

      storage.removeItem(BACKUP_KEY);

      expect(store.syncFromExternalStorage()).toMatchObject({ changed: true });
      expect(store.getDownloads()).toEqual([storedOf(precheTrackB)]);
    });

    it('should never write or remove anything during a passive synchronization', () => {
      const storage = new TestStorage();
      const first = new DownloadedTrackStore(storage);

      first.add(precheTrackA, precheDisplayA, 1);
      const second = new DownloadedTrackStore(storage);
      const setItem = vi.spyOn(storage, 'setItem');
      const removeItem = vi.spyOn(storage, 'removeItem');

      second.syncFromExternalStorage();

      expect(second.getDownloads()).toEqual([storedOf(precheTrackA, precheDisplayA, 1)]);
      expect(setItem).not.toHaveBeenCalled();
      expect(removeItem).not.toHaveBeenCalled();
    });

    it.each([
      ['legacy', JSON.stringify([precheB])],
      ['invalid', JSON.stringify({ unexpected: true })],
      ['unknown-version', JSON.stringify({ version: 3, items: [] })],
      [
        'duplicates',
        JSON.stringify({ version: 2, items: [storedOf(precheTrackB), storedOf(precheTrackB)] }),
      ],
    ])('should preserve memory and write nothing for an external %s value', (_state, raw) => {
      const storage = new TestStorage();
      const store = new DownloadedTrackStore(storage);

      store.add(precheTrackA, precheDisplayA, 1);
      storage.seed(KEY, raw);
      const setItem = vi.spyOn(storage, 'setItem');
      const removeItem = vi.spyOn(storage, 'removeItem');

      const result = store.syncFromExternalStorage();

      expect(result.changed).toBe(false);
      expect(store.getDownloads()).toEqual([storedOf(precheTrackA, precheDisplayA, 1)]);
      expect(storage.raw(KEY)).toBe(raw);
      expect(storage.raw(QUARANTINE_KEY)).toBeNull();
      expect(setItem).not.toHaveBeenCalled();
      expect(removeItem).not.toHaveBeenCalled();
    });

    it('should restore availability after a successful write following a transient read failure', () => {
      const storage = new TestStorage();
      const store = new DownloadedTrackStore(storage);

      storage.onGetItem = (key) => {
        if (key === KEY) throw new Error('access denied');
      };

      expect(store.syncFromExternalStorage()).toMatchObject({
        changed: false,
        status: { availability: 'unavailable', storageState: 'unavailable' },
      });
      expect(store.status.readOnly).toBe(false);
      expect(store.status.error).toBeDefined();

      storage.onGetItem = undefined;

      store.add(precheTrackA, precheDisplayA, 1);

      expect(store.status).toMatchObject({
        availability: 'ready',
        storageState: 'current',
        readOnly: false,
      });
      expect(store.status.error).toBeUndefined();
      expect(store.getDownloads()).toEqual([storedOf(precheTrackA, precheDisplayA, 1)]);
    });

    it('should not restore availability after an idempotent operation without a write', () => {
      const storage = new TestStorage();
      const store = new DownloadedTrackStore(storage);

      store.add(precheTrackA, precheDisplayA, 1);
      storage.onGetItem = (key) => {
        if (key === KEY) throw new Error('access denied');
      };

      expect(store.syncFromExternalStorage()).toMatchObject({
        status: { availability: 'unavailable' },
      });

      storage.onGetItem = undefined;
      const setItem = vi.spyOn(storage, 'setItem');

      // La piste est déjà présente : `add` ne fait que relire la clé.
      store.add(precheTrackA, precheDisplayA, 1);

      expect(setItem).not.toHaveBeenCalled();
      expect(store.status).toMatchObject({
        availability: 'unavailable',
        storageState: 'current',
      });
      expect(store.status.error).toBeDefined();
      expect(store.getDownloads()).toEqual([storedOf(precheTrackA, precheDisplayA, 1)]);
    });

    it('should keep read-only and the error when a verified commit cannot restore writing', () => {
      const storage = new TestStorage();
      const store = new DownloadedTrackStore(storage);

      storage.onSetItem = () => {
        throw new Error('write denied');
      };

      expect(() => store.add(precheTrackA, precheDisplayA, 1)).toThrow(StoredTrackStorageError);
      expect(store.status.readOnly).toBe(true);
      expect(store.status.availability).toBe('read-only');
      expect(store.status.error).toBeDefined();
    });
  });
});
