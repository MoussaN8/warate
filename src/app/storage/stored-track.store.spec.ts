import { AudioTrack } from '../model/audio-track.model';
import { Preche } from '../model/preche.model';
import { StoredTrack, StoredTrackCollection } from '../model/stored-track.model';
import { toStoredTrackFromLegacyPreche, toStoredTrackFromPreche } from './stored-track.mapper';
import { isStoredTrackCollection } from './stored-track.validators';
import { StoredTrackStore, StoredTrackStorageError } from './stored-track.store';

const KEY = 'warate_test_collection';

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

function collectionOf(...preches: Preche[]): StoredTrackCollection {
  return { version: 2, items: preches.map(toStoredTrackFromPreche) };
}

function readJson(key: string): unknown {
  const raw = localStorage.getItem(key);
  return raw === null ? null : JSON.parse(raw);
}

interface QuarantinePayload {
  version: number;
  sourceKey: string;
  entries: Array<{ reason: string; value: unknown }>;
}

function readQuarantine(store: StoredTrackStore): QuarantinePayload {
  return readJson(store.quarantineKey) as QuarantinePayload;
}

function quarantineOf(store: StoredTrackStore): QuarantinePayload | null {
  const raw = localStorage.getItem(store.quarantineKey);
  return raw === null ? null : (JSON.parse(raw) as QuarantinePayload);
}

describe('StoredTrackStore', () => {
  let store: StoredTrackStore;

  beforeEach(() => {
    localStorage.clear();
    store = new StoredTrackStore(KEY);
  });

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('should expose deterministic storage keys', () => {
    expect(store.key).toBe(KEY);
    expect(store.quarantineKey).toBe(`${KEY}:quarantine`);
    expect(store.backupKey).toBe(`${KEY}:backup`);
  });

  it('should report a missing key without writing anything', () => {
    const read = store.load();

    expect(read.state).toBe('missing');
    expect(read.collection).toEqual({ version: 2, items: [] });
    expect(read.rejected).toEqual([]);
    expect(read.duplicates).toEqual([]);
    expect(read.raw).toBeNull();

    const migration = store.migrate();

    expect(migration.outcome).toBe('unchanged');
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(localStorage.getItem(store.quarantineKey)).toBeNull();
    expect(localStorage.getItem(store.backupKey)).toBeNull();
  });

  it('should read a valid version 2 collection', () => {
    const collection = collectionOf(precheA, precheB);
    localStorage.setItem(KEY, JSON.stringify(collection));

    const read = store.load();

    expect(read.state).toBe('current');
    expect(read.collection).toEqual(collection);
    expect(read.rejected).toEqual([]);
    expect(read.duplicates).toEqual([]);
  });

  it('should leave a valid version 2 collection untouched during migration', () => {
    localStorage.setItem(KEY, JSON.stringify(collectionOf(precheA)));
    const before = localStorage.getItem(KEY);

    const migration = store.migrate();

    expect(migration.outcome).toBe('unchanged');
    expect(localStorage.getItem(KEY)).toBe(before);
    expect(localStorage.getItem(store.backupKey)).toBeNull();
  });

  it('should convert a valid legacy list without inventing addedAt', () => {
    localStorage.setItem(KEY, JSON.stringify([precheA, precheB]));

    const read = store.load();

    expect(read.state).toBe('legacy');
    expect(read.collection.items).toHaveLength(2);
    expect(read.collection.items[0]?.track.id).toBe(precheA.id);
    expect(read.collection.items[0]?.addedAt).toBeUndefined();
    expect(read.collection.items[0] && 'addedAt' in read.collection.items[0]).toBe(false);
    expect(read.rejected).toEqual([]);

    const migration = store.migrate();

    expect(migration.outcome).toBe('migrated');

    const persisted = readJson(KEY);
    expect(isStoredTrackCollection(persisted)).toBe(true);
    expect(persisted).toEqual(read.collection);
    expect(localStorage.getItem(store.quarantineKey)).toBeNull();
    expect(localStorage.getItem(store.backupKey)).toBeNull();
  });

  it('should migrate an empty legacy list to an empty version 2 collection', () => {
    localStorage.setItem(KEY, '[]');

    const read = store.load();
    expect(read.state).toBe('legacy');
    expect(read.collection.items).toEqual([]);

    const migration = store.migrate();
    expect(migration.outcome).toBe('migrated');
    expect(readJson(KEY)).toEqual({ version: 2, items: [] });
  });

  it('should ignore isHero when converting legacy entries', () => {
    for (const isHero of [true, false, null, 'true', 1, {}, []]) {
      localStorage.clear();
      localStorage.setItem(KEY, JSON.stringify([{ ...precheA, isHero }]));

      const read = store.load();
      const stored = read.collection.items[0];

      expect(stored?.track).not.toHaveProperty('isHero');
      expect(stored).not.toHaveProperty('isHero');
      expect(read.rejected).toEqual([]);
    }
  });

  it('should migrate legacy entries with blank display fields', () => {
    const blank = { ...precheA, duree: '', imageUrl: '', oustaz: '', theme: '' };
    localStorage.setItem(KEY, JSON.stringify([blank]));

    const read = store.load();

    expect(read.state).toBe('legacy');
    expect(read.collection.items).toEqual([toStoredTrackFromLegacyPreche(blank)]);
    expect(read.collection.items[0]).not.toHaveProperty('display');
    expect(read.collection.items[0]?.track).not.toHaveProperty('interprete');
    expect(read.collection.items[0]?.track).not.toHaveProperty('imageUrl');
    expect(read.rejected).toEqual([]);

    const migration = store.migrate();

    expect(migration.outcome).toBe('migrated');
    expect(readJson(KEY)).toEqual(read.collection);
  });

  it('should migrate legacy entries with missing display fields', () => {
    const { duree, imageUrl, oustaz, theme, ...missing } = precheA;
    localStorage.setItem(KEY, JSON.stringify([missing]));

    const read = store.load();

    expect(read.state).toBe('legacy');
    expect(read.collection.items).toEqual([
      toStoredTrackFromLegacyPreche(missing as unknown as Preche),
    ]);
    expect(read.collection.items[0]).not.toHaveProperty('display');
    expect(read.rejected).toEqual([]);

    const migration = store.migrate();

    expect(migration.outcome).toBe('migrated');
    expect(readJson(KEY)).toEqual(read.collection);
  });

  it('should migrate legacy entries with null display fields', () => {
    const nullable = {
      ...precheA,
      duree: null,
      imageUrl: null,
      oustaz: null,
      theme: null,
    };
    localStorage.setItem(KEY, JSON.stringify([nullable]));

    const read = store.load();

    expect(read.state).toBe('legacy');
    expect(read.collection.items).toEqual([
      toStoredTrackFromLegacyPreche(nullable as unknown as Preche),
    ]);
    expect(read.collection.items[0]).not.toHaveProperty('display');
    expect(read.rejected).toEqual([]);

    const migration = store.migrate();

    expect(migration.outcome).toBe('migrated');
    expect(readJson(KEY)).toEqual(read.collection);
  });

  it('should migrate partial display fields and omit only the blank ones', () => {
    const partial = { ...precheA, duree: '', theme: null, imageUrl: '' };
    localStorage.setItem(KEY, JSON.stringify([partial]));

    const read = store.load();
    const stored = read.collection.items[0];

    expect(stored?.track.interprete).toBe(precheA.oustaz);
    expect(stored?.track.imageUrl).toBeUndefined();
    expect(stored?.display).toEqual({ author: precheA.oustaz });
    expect(read.rejected).toEqual([]);
  });

  it('should quarantine an invalid identity or title and preserve the raw value', () => {
    const invalidId = { ...precheA, id: '' };
    const invalidAudioUrl = { ...precheA, audioUrl: 42 };
    const invalidTitre = { ...precheA, titre: null };
    localStorage.setItem(KEY, JSON.stringify([precheA, invalidId, invalidAudioUrl, invalidTitre]));

    const read = store.load();

    expect(read.state).toBe('legacy');
    expect(read.collection.items).toEqual([toStoredTrackFromLegacyPreche(precheA)]);
    expect(read.rejected).toEqual([invalidId, invalidAudioUrl, invalidTitre]);

    const migration = store.migrate();

    expect(migration.outcome).toBe('migrated');
    expect(readJson(KEY)).toEqual(read.collection);

    const quarantine = readQuarantine(store);
    expect(quarantine.entries).toEqual([
      { reason: 'invalid-legacy', value: invalidId },
      { reason: 'invalid-legacy', value: invalidAudioUrl },
      { reason: 'invalid-legacy', value: invalidTitre },
    ]);
  });

  it('should remain idempotent for legacy entries with incomplete display fields', () => {
    const incomplete = { ...precheA, duree: '', oustaz: null };
    localStorage.setItem(KEY, JSON.stringify([incomplete]));

    const first = store.migrate();
    const storedAfterFirst = localStorage.getItem(KEY);

    const second = store.migrate();

    expect(first.outcome).toBe('migrated');
    expect(second.outcome).toBe('unchanged');
    expect(second.collection).toEqual(first.collection);
    expect(localStorage.getItem(KEY)).toBe(storedAfterFirst);
    expect(localStorage.getItem(store.quarantineKey)).toBeNull();
  });

  it('should isolate invalid legacy entries and keep them in quarantine', () => {
    const invalid = { id: 'broken' };
    localStorage.setItem(KEY, JSON.stringify([precheA, invalid, null]));

    const read = store.load();

    expect(read.state).toBe('legacy');
    expect(read.collection.items).toHaveLength(1);
    expect(read.rejected).toHaveLength(2);

    const migration = store.migrate();

    expect(migration.outcome).toBe('migrated');

    const persisted = readJson(KEY);
    expect(isStoredTrackCollection(persisted)).toBe(true);
    expect((persisted as StoredTrackCollection).items).toHaveLength(1);

    const quarantine = readQuarantine(store);
    expect(quarantine.version).toBe(1);
    expect(quarantine.sourceKey).toBe(KEY);
    expect(quarantine.entries).toHaveLength(2);
    expect(quarantine.entries.every((entry) => entry.reason === 'invalid-legacy')).toBe(true);
    expect(quarantine.entries.map((entry) => entry.value)).toEqual([invalid, null]);
  });

  it('should keep a non-empty legacy list without valid entries intact', () => {
    const raw = JSON.stringify([{ foo: 'bar' }, { id: 'broken' }]);
    localStorage.setItem(KEY, raw);

    const read = store.load();

    expect(read.state).toBe('invalid');
    expect(read.rejected).toHaveLength(2);

    const migration = store.migrate();

    expect(migration.outcome).toBe('preserved');
    expect(localStorage.getItem(KEY)).toBe(raw);
    expect(localStorage.getItem(store.backupKey)).toBeNull();

    const quarantine = readQuarantine(store);
    expect(quarantine.entries).toEqual([{ reason: 'invalid-structure', value: raw }]);
  });

  it('should report corrupted JSON without touching the original value', () => {
    localStorage.setItem(KEY, '{not-json');

    const read = store.load();

    expect(read.state).toBe('corrupt');
    expect(read.raw).toBe('{not-json');
    expect(read.collection.items).toEqual([]);

    const migration = store.migrate();

    expect(migration.outcome).toBe('preserved');
    expect(localStorage.getItem(KEY)).toBe('{not-json');

    const quarantine = readQuarantine(store);
    expect(quarantine.entries).toEqual([{ reason: 'corrupt-json', value: '{not-json' }]);
  });

  it('should report valid JSON with an unknown structure', () => {
    const raw = '{"foo":"bar"}';
    localStorage.setItem(KEY, raw);

    const read = store.load();

    expect(read.state).toBe('invalid');
    expect(read.collection.items).toEqual([]);

    const migration = store.migrate();

    expect(migration.outcome).toBe('preserved');
    expect(localStorage.getItem(KEY)).toBe(raw);

    const quarantine = readQuarantine(store);
    expect(quarantine.entries).toEqual([{ reason: 'invalid-structure', value: raw }]);
  });

  it('should report a version 2 collection with invalid entries', () => {
    const raw = JSON.stringify({ version: 2, items: [{ track: { id: '' } }] });
    localStorage.setItem(KEY, raw);

    const read = store.load();

    expect(read.state).toBe('invalid');

    const migration = store.migrate();

    expect(migration.outcome).toBe('preserved');
    expect(localStorage.getItem(KEY)).toBe(raw);

    const quarantine = readQuarantine(store);
    expect(quarantine.entries).toEqual([{ reason: 'invalid-structure', value: raw }]);
  });

  it('should report an unknown version without converting it', () => {
    const raw = JSON.stringify({ version: 3, items: [] });
    localStorage.setItem(KEY, raw);

    const read = store.load();

    expect(read.state).toBe('unknown-version');

    const migration = store.migrate();

    expect(migration.outcome).toBe('preserved');
    expect(localStorage.getItem(KEY)).toBe(raw);

    const quarantine = readQuarantine(store);
    expect(quarantine.entries).toEqual([{ reason: 'unknown-version', value: raw }]);
  });

  it('should deduplicate legacy entries by audioTrackKey', () => {
    localStorage.setItem(KEY, JSON.stringify([precheA, precheA]));

    const read = store.load();

    expect(read.state).toBe('legacy');
    expect(read.collection.items).toHaveLength(1);
    expect(read.duplicates).toHaveLength(1);

    const migration = store.migrate();

    expect(migration.outcome).toBe('migrated');
    expect((readJson(KEY) as StoredTrackCollection).items).toHaveLength(1);

    const quarantine = readQuarantine(store);
    expect(quarantine.entries).toEqual([{ reason: 'duplicate', value: read.duplicates[0] }]);
  });

  it('should normalize a current collection containing duplicates', () => {
    const item = toStoredTrackFromPreche(precheA);
    localStorage.setItem(KEY, JSON.stringify({ version: 2, items: [item, item] }));

    const read = store.load();

    expect(read.state).toBe('current');
    expect(read.collection.items).toHaveLength(1);
    expect(read.duplicates).toHaveLength(1);

    const migration = store.migrate();

    expect(migration.outcome).toBe('normalized');
    expect(migration.duplicates).toHaveLength(1);
    expect((readJson(KEY) as StoredTrackCollection).items).toHaveLength(1);
    expect(localStorage.getItem(store.backupKey)).toBeNull();

    const quarantine = readQuarantine(store);
    expect(quarantine.entries[0]?.reason).toBe('duplicate');
  });

  it('should keep a normalized collection stable when migration runs twice', () => {
    const item = toStoredTrackFromPreche(precheA);
    localStorage.setItem(KEY, JSON.stringify({ version: 2, items: [item, item] }));

    const first = store.migrate();
    const storedAfterFirst = localStorage.getItem(KEY);
    const quarantineAfterFirst = localStorage.getItem(store.quarantineKey);

    const second = store.migrate();

    expect(first.outcome).toBe('normalized');
    expect(second.outcome).toBe('unchanged');
    expect(localStorage.getItem(KEY)).toBe(storedAfterFirst);
    expect(localStorage.getItem(store.quarantineKey)).toBe(quarantineAfterFirst);
    expect(readQuarantine(store).entries).toHaveLength(1);
  });

  it('should keep identical ids from different libraries distinct', () => {
    const precheTrack: AudioTrack = {
      id: 'shared-id',
      library: 'preches',
      audioUrl: 'https://example.com/preche.mp3',
      titre: 'Preche',
    };
    const khassidaTrack: AudioTrack = {
      id: 'shared-id',
      library: 'khassidas',
      audioUrl: 'https://example.com/khassida.mp3',
      titre: 'Khassida',
    };

    localStorage.setItem(
      KEY,
      JSON.stringify({
        version: 2,
        items: [{ track: precheTrack }, { track: khassidaTrack }],
      }),
    );

    const read = store.load();

    expect(read.state).toBe('current');
    expect(read.collection.items).toHaveLength(2);
    expect(read.duplicates).toEqual([]);
  });

  it('should be idempotent when migration runs twice', () => {
    localStorage.setItem(KEY, JSON.stringify([precheA]));

    const first = store.migrate();
    const storedAfterFirst = localStorage.getItem(KEY);
    const quarantineAfterFirst = localStorage.getItem(store.quarantineKey);

    const second = store.migrate();

    expect(first.outcome).toBe('migrated');
    expect(second.outcome).toBe('unchanged');
    expect(second.collection).toEqual(first.collection);
    expect(localStorage.getItem(KEY)).toBe(storedAfterFirst);
    expect(localStorage.getItem(store.quarantineKey)).toBe(quarantineAfterFirst);
  });

  describe('écriture protégée', () => {
    it('should write a valid version 2 collection', () => {
      const collection = collectionOf(precheA, precheB);

      const saved = store.save(collection);

      expect(saved).toEqual(collection);
      expect(readJson(KEY)).toEqual(collection);
    });

    it('should accept a rewrite over a valid version 2 collection', () => {
      localStorage.setItem(KEY, JSON.stringify(collectionOf(precheA)));

      const saved = store.save(collectionOf(precheB));

      expect(saved.items[0]?.track.id).toBe(precheB.id);
      expect((readJson(KEY) as StoredTrackCollection).items[0]?.track.id).toBe(precheB.id);
    });

    it('should deduplicate entries before writing', () => {
      const item = toStoredTrackFromPreche(precheA);

      const saved = store.save({ version: 2, items: [item, item] });

      expect(saved.items).toHaveLength(1);
      expect((readJson(KEY) as StoredTrackCollection).items).toHaveLength(1);
    });

    it('should refuse to overwrite a legacy collection', () => {
      const raw = JSON.stringify([precheA]);
      localStorage.setItem(KEY, raw);

      expect(() => store.save(collectionOf(precheB))).toThrow(StoredTrackStorageError);
      expect(localStorage.getItem(KEY)).toBe(raw);
      expect(localStorage.getItem(store.quarantineKey)).toBeNull();
    });

    it('should refuse to overwrite corrupted JSON', () => {
      localStorage.setItem(KEY, '{not-json');

      expect(() => store.save(collectionOf(precheA))).toThrow(StoredTrackStorageError);
      expect(localStorage.getItem(KEY)).toBe('{not-json');
    });

    it('should refuse to overwrite an invalid structure', () => {
      const raw = '{"foo":"bar"}';
      localStorage.setItem(KEY, raw);

      expect(() => store.save(collectionOf(precheA))).toThrow(StoredTrackStorageError);
      expect(localStorage.getItem(KEY)).toBe(raw);
    });

    it('should refuse to overwrite an unknown version', () => {
      const raw = JSON.stringify({ version: 3, items: [] });
      localStorage.setItem(KEY, raw);

      expect(() => store.save(collectionOf(precheA))).toThrow(StoredTrackStorageError);
      expect(localStorage.getItem(KEY)).toBe(raw);
    });

    it('should refuse to overwrite a collection containing duplicates', () => {
      const item = toStoredTrackFromPreche(precheA);
      const raw = JSON.stringify({ version: 2, items: [item, item] });
      localStorage.setItem(KEY, raw);

      expect(() => store.save(collectionOf(precheB))).toThrow(StoredTrackStorageError);
      expect(localStorage.getItem(KEY)).toBe(raw);
    });

    it('refuse save quand un backup est présent sans modifier la clé principale', () => {
      const currentRaw = JSON.stringify(collectionOf(precheA));
      const backupRaw = JSON.stringify([precheB]);
      localStorage.setItem(KEY, currentRaw);
      localStorage.setItem(store.backupKey, backupRaw);

      expect(() => store.save(collectionOf(precheB))).toThrow(StoredTrackStorageError);
      expect(localStorage.getItem(KEY)).toBe(currentRaw);
      expect(localStorage.getItem(store.backupKey)).toBe(backupRaw);
      expect(localStorage.getItem(store.quarantineKey)).toBeNull();
    });

    it('refuse save quand la clé principale est absente mais qu’un backup existe', () => {
      const backupRaw = JSON.stringify([precheB]);
      localStorage.setItem(store.backupKey, backupRaw);

      expect(() => store.save(collectionOf(precheA))).toThrow(StoredTrackStorageError);
      expect(localStorage.getItem(KEY)).toBeNull();
      expect(localStorage.getItem(store.backupKey)).toBe(backupRaw);
    });

    it('autorise save lorsque aucun backup n’est présent', () => {
      const saved = store.save(collectionOf(precheA));

      expect(saved).toEqual(collectionOf(precheA));
      expect(readJson(KEY)).toEqual(collectionOf(precheA));
      expect(localStorage.getItem(store.backupKey)).toBeNull();
    });

    it('refuse save quand la lecture du backup échoue', () => {
      localStorage.setItem(KEY, JSON.stringify(collectionOf(precheA)));
      const originalGetItem = Storage.prototype.getItem;

      vi.spyOn(Storage.prototype, 'getItem').mockImplementation((key) => {
        if (key === store.backupKey) {
          throw new Error('access denied');
        }

        return originalGetItem.call(localStorage, key);
      });

      expect(() => store.save(collectionOf(precheB))).toThrow(StoredTrackStorageError);
      expect(readJson(KEY)).toEqual(collectionOf(precheA));
    });

    it('should refuse to write when storage is unavailable', () => {
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('access denied');
      });

      expect(() => store.save(collectionOf(precheA))).toThrow(StoredTrackStorageError);
    });

    it('should refuse to write an invalid collection', () => {
      const invalid = {
        version: 2,
        items: [{ track: {} }],
      } as unknown as StoredTrackCollection;

      expect(() => store.save(invalid)).toThrow(StoredTrackStorageError);
      expect(localStorage.getItem(KEY)).toBeNull();
    });

    it('should refuse to write a sparse collection', () => {
      const items = new Array(1) as StoredTrack[];

      expect(() => store.save({ version: 2, items })).toThrow(StoredTrackStorageError);
      expect(localStorage.getItem(KEY)).toBeNull();
    });

    it('should refuse an unsupported version on write', () => {
      const invalid = { version: 3, items: [] } as unknown as StoredTrackCollection;

      expect(() => store.save(invalid)).toThrow(StoredTrackStorageError);
    });
  });

  describe('interruptions et reprise', () => {
    it('should preserve the original value when localStorage.setItem fails', () => {
      localStorage.setItem(KEY, JSON.stringify([precheA]));
      const originalRaw = localStorage.getItem(KEY);

      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('quota exceeded');
      });

      const migration = store.migrate();

      expect(migration.outcome).toBe('failed');
      expect(migration.error).toBeInstanceOf(Error);
      expect(localStorage.getItem(KEY)).toBe(originalRaw);
    });

    it('should preserve the original value when the quarantine cannot be written', () => {
      localStorage.setItem(KEY, JSON.stringify([precheA, { id: 'broken' }]));
      const originalRaw = localStorage.getItem(KEY);
      const originalSetItem = Storage.prototype.setItem;

      vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key, value) => {
        if (key === store.quarantineKey) {
          throw new Error('quota exceeded');
        }

        originalSetItem.call(localStorage, key, value);
      });

      const migration = store.migrate();

      expect(migration.outcome).toBe('failed');
      expect(migration.quarantine.satisfied).toBe(false);
      expect(localStorage.getItem(KEY)).toBe(originalRaw);
      expect(localStorage.getItem(store.quarantineKey)).toBeNull();
    });

    it('should preserve the original value when the backup cannot be written', () => {
      localStorage.setItem(KEY, JSON.stringify([precheA]));
      const originalRaw = localStorage.getItem(KEY);
      const originalSetItem = Storage.prototype.setItem;

      vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key, value) => {
        if (key === store.backupKey) {
          throw new Error('quota exceeded');
        }

        originalSetItem.call(localStorage, key, value);
      });

      const migration = store.migrate();

      expect(migration.outcome).toBe('failed');
      expect(migration.backup.present).toBe(false);
      expect(localStorage.getItem(KEY)).toBe(originalRaw);
      expect(localStorage.getItem(store.backupKey)).toBeNull();
    });

    it('should keep the original value when the main write fails after the backup', () => {
      localStorage.setItem(KEY, JSON.stringify([precheA]));
      const originalRaw = localStorage.getItem(KEY);
      const originalSetItem = Storage.prototype.setItem;

      vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key, value) => {
        if (key === KEY) {
          throw new Error('write failure');
        }

        originalSetItem.call(localStorage, key, value);
      });

      const migration = store.migrate();

      expect(migration.outcome).toBe('failed');
      expect(localStorage.getItem(KEY)).toBe(originalRaw);
      expect(localStorage.getItem(store.backupKey)).toBeNull();
    });

    it('should restore and clean the backup when the written collection cannot be read back', () => {
      localStorage.setItem(KEY, JSON.stringify([precheA]));
      const originalRaw = localStorage.getItem(KEY);
      const originalGetItem = Storage.prototype.getItem;
      const originalSetItem = Storage.prototype.setItem;
      const written = new Set<string>();
      let keyReadsAfterWrite = 0;

      vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key, value) => {
        originalSetItem.call(localStorage, key, value);
        written.add(key);
      });
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation((key) => {
        if (key === KEY && written.has(KEY)) {
          keyReadsAfterWrite += 1;

          if (keyReadsAfterWrite === 1) {
            throw new Error('read failure');
          }
        }

        return originalGetItem.call(localStorage, key);
      });

      const migration = store.migrate();

      expect(migration.outcome).toBe('failed');
      expect(migration.error).toBeInstanceOf(Error);
      expect(migration.restore?.succeeded).toBe(true);

      vi.restoreAllMocks();

      expect(localStorage.getItem(KEY)).toBe(originalRaw);
      expect(localStorage.getItem(store.backupKey)).toBeNull();
    });

    it('should signal a failed restore and keep the original in the backup', () => {
      localStorage.setItem(KEY, JSON.stringify([precheA]));
      const originalRaw = localStorage.getItem(KEY);
      const originalGetItem = Storage.prototype.getItem;
      const originalSetItem = Storage.prototype.setItem;
      let keyWrites = 0;
      let keyReadsAfterWrite = 0;

      vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key, value) => {
        if (key === KEY) {
          keyWrites += 1;

          if (keyWrites > 1) {
            throw new Error('restore failure');
          }
        }

        originalSetItem.call(localStorage, key, value);
      });
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation((key) => {
        if (key === KEY && keyWrites > 0) {
          keyReadsAfterWrite += 1;

          if (keyReadsAfterWrite > 0) {
            throw new Error('read failure');
          }
        }

        return originalGetItem.call(localStorage, key);
      });

      const migration = store.migrate();

      expect(migration.outcome).toBe('failed');
      expect(migration.restore?.attempted).toBe(true);
      expect(migration.restore?.succeeded).toBe(false);
      expect(migration.backup.present).toBe(true);

      vi.restoreAllMocks();

      expect(localStorage.getItem(store.backupKey)).toBe(originalRaw);
      expect(isStoredTrackCollection(readJson(KEY))).toBe(true);
    });

    it('should not duplicate quarantine entries when a migration is retried', () => {
      localStorage.setItem(KEY, JSON.stringify([precheA, { id: 'broken' }]));
      const originalSetItem = Storage.prototype.setItem;
      const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key, value) => {
        if (key === KEY) {
          throw new Error('quota exceeded');
        }

        originalSetItem.call(localStorage, key, value);
      });

      expect(store.migrate().outcome).toBe('failed');

      setItem.mockRestore();

      const quarantineAfterFailure = localStorage.getItem(store.quarantineKey);

      expect(store.migrate().outcome).toBe('migrated');
      expect(localStorage.getItem(store.quarantineKey)).toBe(quarantineAfterFailure);
      expect(readQuarantine(store).entries).toHaveLength(1);
    });

    it('should merge new quarantine entries with existing ones', () => {
      const existingEntry = { reason: 'invalid-legacy', value: { id: 'older' } };
      localStorage.setItem(
        store.quarantineKey,
        JSON.stringify({ version: 1, sourceKey: KEY, entries: [existingEntry] }),
      );
      localStorage.setItem(KEY, JSON.stringify([precheA, { id: 'broken' }]));

      const migration = store.migrate();

      expect(migration.outcome).toBe('migrated');

      const quarantine = readQuarantine(store);
      expect(quarantine.entries).toHaveLength(2);
      expect(quarantine.entries[0]).toEqual(existingEntry);
      expect(quarantine.entries[1]?.reason).toBe('invalid-legacy');
    });

    it('should preserve the original value when the quarantine is unreadable', () => {
      localStorage.setItem(KEY, JSON.stringify([precheA, { id: 'broken' }]));
      localStorage.setItem(store.quarantineKey, '{broken');
      const originalRaw = localStorage.getItem(KEY);

      const migration = store.migrate();

      expect(migration.outcome).toBe('failed');
      expect(localStorage.getItem(KEY)).toBe(originalRaw);
      expect(localStorage.getItem(store.quarantineKey)).toBe('{broken');
    });

    it('should not duplicate quarantine entries when a corrupted value is migrated twice', () => {
      localStorage.setItem(KEY, '{broken');

      expect(store.migrate().outcome).toBe('preserved');
      const quarantineAfterFirst = localStorage.getItem(store.quarantineKey);

      expect(store.migrate().outcome).toBe('preserved');
      expect(localStorage.getItem(store.quarantineKey)).toBe(quarantineAfterFirst);
      expect(readQuarantine(store).entries).toHaveLength(1);
    });

    it('should signal a quarantine failure while preserving corrupted data', () => {
      localStorage.setItem(KEY, '{broken');
      const originalSetItem = Storage.prototype.setItem;

      vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key, value) => {
        if (key === store.quarantineKey) {
          throw new Error('quota exceeded');
        }

        originalSetItem.call(localStorage, key, value);
      });

      const migration = store.migrate();

      expect(migration.outcome).toBe('preserved');
      expect(migration.quarantine.satisfied).toBe(false);
      expect(migration.error).toBeInstanceOf(Error);
      expect(localStorage.getItem(KEY)).toBe('{broken');
    });

    it('should report unavailable storage without throwing', () => {
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('access denied');
      });

      const read = store.load();

      expect(read.state).toBe('unavailable');
      expect(read.error).toBeInstanceOf(Error);

      const migration = store.migrate();

      expect(migration.outcome).toBe('failed');
      expect(migration.error).toBeInstanceOf(Error);
    });
  });

  describe('backups préexistants et orphelins', () => {
    it('should preserve a different pre-existing backup before overwriting it', () => {
      const staleRaw = JSON.stringify([precheB]);
      localStorage.setItem(store.backupKey, staleRaw);
      localStorage.setItem(KEY, JSON.stringify([precheA]));

      const migration = store.migrate();

      expect(migration.outcome).toBe('migrated');

      const quarantine = readQuarantine(store);
      expect(quarantine.entries).toContainEqual({ reason: 'stale-backup', value: staleRaw });
      expect(localStorage.getItem(store.backupKey)).toBeNull();
      expect((readJson(KEY) as StoredTrackCollection).items[0]?.track.id).toBe(precheA.id);
    });

    it('should refuse to overwrite a backup that cannot be preserved', () => {
      const staleRaw = JSON.stringify([precheB]);
      const originalRaw = JSON.stringify([precheA]);
      localStorage.setItem(store.backupKey, staleRaw);
      localStorage.setItem(KEY, originalRaw);
      const originalSetItem = Storage.prototype.setItem;

      vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key, value) => {
        if (key === store.quarantineKey) {
          throw new Error('quota exceeded');
        }

        originalSetItem.call(localStorage, key, value);
      });

      const migration = store.migrate();

      expect(migration.outcome).toBe('failed');
      expect(localStorage.getItem(KEY)).toBe(originalRaw);
      expect(localStorage.getItem(store.backupKey)).toBe(staleRaw);
    });

    it('should reuse an identical pre-existing backup', () => {
      const raw = JSON.stringify([precheA]);
      localStorage.setItem(store.backupKey, raw);
      localStorage.setItem(KEY, raw);

      const migration = store.migrate();

      expect(migration.outcome).toBe('migrated');
      expect(quarantineOf(store)).toBeNull();
      expect(localStorage.getItem(store.backupKey)).toBeNull();
    });

    it('should recover an orphan backup left next to a current collection', () => {
      const currentRaw = JSON.stringify(collectionOf(precheA));
      const backupRaw = JSON.stringify([precheB]);
      localStorage.setItem(KEY, currentRaw);
      localStorage.setItem(store.backupKey, backupRaw);

      const migration = store.migrate();

      expect(migration.outcome).toBe('recovered');
      expect(localStorage.getItem(KEY)).toBe(currentRaw);
      expect(localStorage.getItem(store.backupKey)).toBeNull();

      const quarantine = readQuarantine(store);
      expect(quarantine.entries).toContainEqual({ reason: 'orphan-backup', value: backupRaw });
    });

    it('restaure un backup legacy valide quand la clé principale est absente', () => {
      const backupRaw = JSON.stringify([precheA, precheB]);
      localStorage.setItem(store.backupKey, backupRaw);

      const migration = store.migrate();

      expect(migration.outcome).toBe('recovered');
      expect(migration.restore?.succeeded).toBe(true);
      expect(readJson(KEY)).toEqual(collectionOf(precheA, precheB));
      expect(localStorage.getItem(store.backupKey)).toBeNull();
      expect(quarantineOf(store)).toBeNull();
    });

    it('restaure un backup legacy dont les champs d’affichage sont incomplets', () => {
      const blank = { ...precheA, duree: '', imageUrl: '', oustaz: '', theme: '' };
      const { duree, imageUrl, oustaz, theme, ...missing } = precheB;
      const backupRaw = JSON.stringify([blank, missing]);
      localStorage.setItem(store.backupKey, backupRaw);

      const migration = store.migrate();

      expect(migration.outcome).toBe('recovered');
      expect(migration.restore?.succeeded).toBe(true);
      expect(readJson(KEY)).toEqual({
        version: 2,
        items: [
          toStoredTrackFromLegacyPreche(blank),
          toStoredTrackFromLegacyPreche(missing as unknown as Preche),
        ],
      });
      expect(localStorage.getItem(store.backupKey)).toBeNull();
      expect(quarantineOf(store)).toBeNull();
    });

    it('restaure un backup version 2 valide quand la clé principale est absente', () => {
      const backupRaw = JSON.stringify(collectionOf(precheA, precheB));
      localStorage.setItem(store.backupKey, backupRaw);

      const migration = store.migrate();

      expect(migration.outcome).toBe('recovered');
      expect(migration.restore?.succeeded).toBe(true);
      expect(readJson(KEY)).toEqual(collectionOf(precheA, precheB));
      expect(localStorage.getItem(store.backupKey)).toBeNull();
    });

    it('restaure les entrées valides d’un backup legacy mixte et isole les invalides', () => {
      const invalid = { id: 'broken' };
      const backupRaw = JSON.stringify([precheA, invalid, null]);
      localStorage.setItem(store.backupKey, backupRaw);

      const migration = store.migrate();

      expect(migration.outcome).toBe('recovered');
      expect(migration.restore?.succeeded).toBe(true);
      expect(migration.rejected).toEqual([invalid, null]);
      expect((readJson(KEY) as StoredTrackCollection).items).toHaveLength(1);
      expect(localStorage.getItem(store.backupKey)).toBeNull();

      const quarantine = readQuarantine(store);
      expect(quarantine.entries).toEqual([
        { reason: 'invalid-legacy', value: invalid },
        { reason: 'invalid-legacy', value: null },
      ]);
    });

    it('normalise les doublons d’un backup version 2 avant de le restaurer', () => {
      const item = toStoredTrackFromPreche(precheA);
      const backupRaw = JSON.stringify({ version: 2, items: [item, item] });
      localStorage.setItem(store.backupKey, backupRaw);

      const migration = store.migrate();

      expect(migration.outcome).toBe('recovered');
      expect(migration.duplicates).toEqual([item]);
      expect((readJson(KEY) as StoredTrackCollection).items).toHaveLength(1);
      expect(readQuarantine(store).entries).toEqual([{ reason: 'duplicate', value: item }]);
    });

    it('ne restaure pas un backup legacy vide et le conserve en quarantaine', () => {
      const backupRaw = '[]';
      localStorage.setItem(store.backupKey, backupRaw);

      const migration = store.migrate();

      expect(migration.outcome).toBe('preserved');
      expect(migration.restore).toBeUndefined();
      expect(localStorage.getItem(KEY)).toBeNull();
      expect(localStorage.getItem(store.backupKey)).toBeNull();
      expect(readQuarantine(store).entries).toEqual([
        { reason: 'orphan-backup', value: backupRaw },
      ]);
    });

    it('ne restaure pas un backup version 2 vide et le conserve en quarantaine', () => {
      const backupRaw = JSON.stringify({ version: 2, items: [] });
      localStorage.setItem(store.backupKey, backupRaw);

      const migration = store.migrate();

      expect(migration.outcome).toBe('preserved');
      expect(localStorage.getItem(KEY)).toBeNull();
      expect(readQuarantine(store).entries).toEqual([
        { reason: 'orphan-backup', value: backupRaw },
      ]);
    });

    it('conserve un backup corrompu en quarantaine sans restaurer', () => {
      const backupRaw = '{broken';
      localStorage.setItem(store.backupKey, backupRaw);

      const migration = store.migrate();

      expect(migration.outcome).toBe('preserved');
      expect(migration.restore).toBeUndefined();
      expect(localStorage.getItem(KEY)).toBeNull();
      expect(localStorage.getItem(store.backupKey)).toBeNull();
      expect(readQuarantine(store).entries).toEqual([
        { reason: 'orphan-backup', value: backupRaw },
      ]);
    });

    it('conserve un backup de structure invalide en quarantaine sans restaurer', () => {
      const backupRaw = '{"version":3,"items":[]}';
      localStorage.setItem(store.backupKey, backupRaw);

      const migration = store.migrate();

      expect(migration.outcome).toBe('preserved');
      expect(localStorage.getItem(KEY)).toBeNull();
      expect(readQuarantine(store).entries).toEqual([
        { reason: 'orphan-backup', value: backupRaw },
      ]);
    });

    it('ne fusionne pas un backup orphelin avec une collection version 2 prioritaire', () => {
      const currentRaw = JSON.stringify(collectionOf(precheA));
      const backupRaw = JSON.stringify([precheB]);
      localStorage.setItem(KEY, currentRaw);
      localStorage.setItem(store.backupKey, backupRaw);

      const migration = store.migrate();

      expect(migration.outcome).toBe('recovered');
      expect(localStorage.getItem(KEY)).toBe(currentRaw);
      expect(localStorage.getItem(store.backupKey)).toBeNull();
      expect(readQuarantine(store).entries).toEqual([
        { reason: 'orphan-backup', value: backupRaw },
      ]);
    });

    it('préserve le backup et la clé absente quand l’écriture de restauration échoue', () => {
      const backupRaw = JSON.stringify([precheA]);
      localStorage.setItem(store.backupKey, backupRaw);
      const originalSetItem = Storage.prototype.setItem;

      vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key, value) => {
        if (key === KEY) {
          throw new Error('write failure');
        }

        originalSetItem.call(localStorage, key, value);
      });

      const migration = store.migrate();

      expect(migration.outcome).toBe('failed');
      expect(migration.restore).toBeUndefined();
      expect(localStorage.getItem(KEY)).toBeNull();
      expect(localStorage.getItem(store.backupKey)).toBe(backupRaw);
    });

    it('préserve le backup quand la relecture après restauration échoue', () => {
      const backupRaw = JSON.stringify([precheA]);
      localStorage.setItem(store.backupKey, backupRaw);
      const originalGetItem = Storage.prototype.getItem;
      const originalSetItem = Storage.prototype.setItem;
      const written = new Set<string>();
      let keyReadsAfterWrite = 0;

      vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key, value) => {
        originalSetItem.call(localStorage, key, value);
        written.add(key);
      });
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation((key) => {
        if (key === KEY && written.has(KEY)) {
          keyReadsAfterWrite += 1;

          if (keyReadsAfterWrite === 1) {
            throw new Error('read failure');
          }
        }

        return originalGetItem.call(localStorage, key);
      });

      const migration = store.migrate();

      expect(migration.outcome).toBe('failed');
      expect(migration.restore?.succeeded).toBe(true);
      expect(localStorage.getItem(KEY)).toBeNull();
      expect(localStorage.getItem(store.backupKey)).toBe(backupRaw);
    });

    it('permet une nouvelle tentative après un échec d’écriture de restauration', () => {
      const backupRaw = JSON.stringify([precheA]);
      localStorage.setItem(store.backupKey, backupRaw);
      const originalSetItem = Storage.prototype.setItem;

      const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key, value) => {
        if (key === KEY) {
          throw new Error('write failure');
        }

        originalSetItem.call(localStorage, key, value);
      });

      expect(store.migrate().outcome).toBe('failed');

      setItem.mockRestore();

      const retry = store.migrate();

      expect(retry.outcome).toBe('recovered');
      expect(retry.restore?.succeeded).toBe(true);
      expect(readJson(KEY)).toEqual(collectionOf(precheA));
      expect(localStorage.getItem(store.backupKey)).toBeNull();
    });

    it('signale un échec de suppression du backup après une restauration réussie', () => {
      const backupRaw = JSON.stringify([precheA]);
      localStorage.setItem(store.backupKey, backupRaw);
      const originalRemoveItem = Storage.prototype.removeItem;

      const removeItem = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation((key) => {
        if (key === store.backupKey) {
          throw new Error('remove failure');
        }

        originalRemoveItem.call(localStorage, key);
      });

      const first = store.migrate();

      expect(first.outcome).toBe('recovered');
      expect(first.restore?.succeeded).toBe(true);
      expect(first.backup.present).toBe(true);
      expect(first.error).toBeInstanceOf(Error);
      expect(readJson(KEY)).toEqual(collectionOf(precheA));
      expect(localStorage.getItem(store.backupKey)).toBe(backupRaw);

      removeItem.mockRestore();

      const second = store.migrate();

      expect(second.outcome).toBe('recovered');
      expect(second.backup.present).toBe(false);
      expect(localStorage.getItem(store.backupKey)).toBeNull();
    });

    it('conserve un backup invalide quand sa mise en quarantaine échoue', () => {
      const backupRaw = '{broken';
      localStorage.setItem(store.backupKey, backupRaw);
      const originalSetItem = Storage.prototype.setItem;

      vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key, value) => {
        if (key === store.quarantineKey) {
          throw new Error('quota exceeded');
        }

        originalSetItem.call(localStorage, key, value);
      });

      const migration = store.migrate();

      expect(migration.outcome).toBe('failed');
      expect(migration.quarantine.satisfied).toBe(false);
      expect(localStorage.getItem(KEY)).toBeNull();
      expect(localStorage.getItem(store.backupKey)).toBe(backupRaw);
    });

    it('conserve un backup mixte quand la quarantaine des entrées invalides échoue', () => {
      const backupRaw = JSON.stringify([precheA, { id: 'broken' }]);
      localStorage.setItem(store.backupKey, backupRaw);
      const originalSetItem = Storage.prototype.setItem;

      vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key, value) => {
        if (key === store.quarantineKey) {
          throw new Error('quota exceeded');
        }

        originalSetItem.call(localStorage, key, value);
      });

      const migration = store.migrate();

      expect(migration.outcome).toBe('failed');
      expect(migration.quarantine.satisfied).toBe(false);
      expect(localStorage.getItem(KEY)).toBeNull();
      expect(localStorage.getItem(store.backupKey)).toBe(backupRaw);
    });

    it('should signal a failed backup removal and allow a retry', () => {
      const backupRaw = JSON.stringify([precheA]);
      localStorage.setItem(store.backupKey, backupRaw);
      const originalRemoveItem = Storage.prototype.removeItem;

      const removeItem = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation((key) => {
        if (key === store.backupKey) {
          throw new Error('remove failure');
        }

        originalRemoveItem.call(localStorage, key);
      });

      const first = store.migrate();

      expect(first.outcome).toBe('recovered');
      expect(first.backup.present).toBe(true);
      expect(first.error).toBeInstanceOf(Error);
      expect(localStorage.getItem(store.backupKey)).toBe(backupRaw);

      removeItem.mockRestore();

      const second = store.migrate();

      expect(second.outcome).toBe('recovered');
      expect(second.backup.present).toBe(false);
      expect(localStorage.getItem(store.backupKey)).toBeNull();
    });

    it('should signal a failed backup cleanup after a successful migration', () => {
      localStorage.setItem(KEY, JSON.stringify([precheA]));
      const originalRemoveItem = Storage.prototype.removeItem;

      const removeItem = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation((key) => {
        if (key === store.backupKey) {
          throw new Error('remove failure');
        }

        originalRemoveItem.call(localStorage, key);
      });

      const first = store.migrate();

      expect(first.outcome).toBe('migrated');
      expect(first.backup.present).toBe(true);
      expect(first.error).toBeInstanceOf(Error);
      expect(isStoredTrackCollection(readJson(KEY))).toBe(true);

      removeItem.mockRestore();

      const second = store.migrate();

      expect(second.outcome).toBe('recovered');
      expect(second.backup.present).toBe(false);
      expect(localStorage.getItem(store.backupKey)).toBeNull();
    });
  });
});
