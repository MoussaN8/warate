import { TestBed } from '@angular/core/testing';

import { audioTrackKey } from '../model/audio-track.model';
import { Preche } from '../model/preche.model';
import { StoredTrack, StoredTrackCollection } from '../model/stored-track.model';
import { toStoredTrackFromPreche } from '../storage/stored-track.mapper';
import { StoredTrackStorageError } from '../storage/stored-track.store';
import { FavorisService } from './favoris';

const KEY = 'warate_favoris';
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

const precheC: Preche = {
  id: 'preche-3',
  audioUrl: 'https://example.com/audio-3.mp3',
  duree: '30:00',
  imageUrl: 'https://example.com/image-3.jpg',
  oustaz: 'Oustaz C',
  theme: 'Tafsir',
  titre: 'Preche C',
};

/**
 * Entrée d'une autre bibliothèque, volontairement avec le même identifiant
 * que `precheA` pour vérifier que l'identité inclut la bibliothèque.
 */
const khassidaTrack: StoredTrack = {
  track: {
    id: precheA.id,
    library: 'khassidas',
    audioUrl: 'https://example.com/khassida-1.mp3',
    titre: 'Khassida A',
    interprete: 'Cheikh A',
    imageUrl: 'https://example.com/khassida-1.jpg',
  },
  display: {
    author: 'Cheikh A',
    duration: '05:00',
    category: 'Wolof',
  },
};

interface QuarantinePayload {
  version: number;
  sourceKey: string;
  entries: Array<{ reason: string; value: unknown }>;
}

function collectionOf(...preches: Preche[]): StoredTrackCollection {
  return { version: 2, items: preches.map(toStoredTrackFromPreche) };
}

function readCollection(): StoredTrackCollection {
  const raw = localStorage.getItem(KEY);

  if (raw === null) {
    throw new Error('Collection absente du stockage.');
  }

  return JSON.parse(raw) as StoredTrackCollection;
}

function readQuarantine(): QuarantinePayload | null {
  const raw = localStorage.getItem(QUARANTINE_KEY);

  return raw === null ? null : (JSON.parse(raw) as QuarantinePayload);
}

describe('FavorisService', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('should be created through Angular dependency injection', () => {
    TestBed.configureTestingModule({});

    expect(TestBed.inject(FavorisService)).toBeTruthy();
  });

  describe('initialisation', () => {
    it('should start empty without writing anything when the key is missing', () => {
      const service = new FavorisService();

      expect(service.getFavoris()).toEqual([]);
      expect(localStorage.getItem(KEY)).toBeNull();
      expect(localStorage.getItem(QUARANTINE_KEY)).toBeNull();
      expect(localStorage.getItem(BACKUP_KEY)).toBeNull();
    });

    it('should load a valid version 2 collection without rewriting it', () => {
      const collection = collectionOf(precheA, precheB);
      localStorage.setItem(KEY, JSON.stringify(collection));
      const before = localStorage.getItem(KEY);

      const service = new FavorisService();

      expect(service.getFavoris()).toEqual([precheA, precheB]);
      expect(localStorage.getItem(KEY)).toBe(before);
      expect(localStorage.getItem(BACKUP_KEY)).toBeNull();
    });

    it('should keep a valid empty version 2 collection empty without writing', () => {
      const raw = JSON.stringify({ version: 2, items: [] });
      localStorage.setItem(KEY, raw);

      const service = new FavorisService();

      expect(service.getFavoris()).toEqual([]);
      expect(localStorage.getItem(KEY)).toBe(raw);
      expect(localStorage.getItem(QUARANTINE_KEY)).toBeNull();
      expect(localStorage.getItem(BACKUP_KEY)).toBeNull();
    });

    it('should migrate a legacy Preche list to version 2', () => {
      localStorage.setItem(KEY, JSON.stringify([precheA, precheB]));

      const service = new FavorisService();

      expect(service.getFavoris()).toEqual([precheA, precheB]);
      expect(readCollection()).toEqual(collectionOf(precheA, precheB));
      expect(localStorage.getItem(QUARANTINE_KEY)).toBeNull();
      expect(localStorage.getItem(BACKUP_KEY)).toBeNull();
    });

    it('should migrate an empty legacy list to an empty version 2 collection', () => {
      localStorage.setItem(KEY, '[]');

      const service = new FavorisService();

      expect(service.getFavoris()).toEqual([]);
      expect(readCollection()).toEqual({ version: 2, items: [] });
    });

    it('should keep valid legacy entries and quarantine invalid ones', () => {
      localStorage.setItem(KEY, JSON.stringify([precheA, { id: 'broken' }, null, precheB]));

      const service = new FavorisService();

      expect(service.getFavoris()).toEqual([precheA, precheB]);
      expect(readCollection()).toEqual(collectionOf(precheA, precheB));

      const quarantine = readQuarantine();
      expect(quarantine?.entries).toHaveLength(2);
      expect(quarantine?.entries.every((entry) => entry.reason === 'invalid-legacy')).toBe(true);
    });

    it('should normalize version 2 duplicates and expose a single favorite', () => {
      const duplicate: StoredTrack = {
        ...toStoredTrackFromPreche(precheA),
        display: { author: 'Autre oustaz', duration: '99:00', category: 'Autre theme' },
      };
      localStorage.setItem(
        KEY,
        JSON.stringify({ version: 2, items: [toStoredTrackFromPreche(precheA), duplicate] }),
      );

      const service = new FavorisService();

      expect(service.getFavoris()).toEqual([precheA]);
      expect(readCollection()).toEqual(collectionOf(precheA));
      expect(readQuarantine()?.entries[0]?.reason).toBe('duplicate');
    });
  });

  describe('fonctionnalités', () => {
    it('should add a favorite and persist it in version 2', () => {
      const service = new FavorisService();

      service.toggleFavoris(precheA);

      expect(service.isFavoris(precheA)).toBe(true);
      expect(service.getFavoris()).toEqual([precheA]);
      expect(readCollection()).toEqual(collectionOf(precheA));
    });

    it('should remove an existing favorite', () => {
      const service = new FavorisService();

      service.toggleFavoris(precheA);
      service.toggleFavoris(precheA);

      expect(service.isFavoris(precheA)).toBe(false);
      expect(service.getFavoris()).toEqual([]);
      expect(readCollection()).toEqual({ version: 2, items: [] });
    });

    it('should identify a favorite with audioTrackKey rather than a single id', () => {
      const service = new FavorisService();
      const sameRecordingWithOtherMetadata: Preche = {
        ...precheA,
        titre: 'Titre modifie',
        theme: 'Theme modifie',
      };

      service.toggleFavoris(precheA);

      expect(service.isFavoris(sameRecordingWithOtherMetadata)).toBe(true);
      expect(audioTrackKey(toStoredTrackFromPreche(precheA).track)).toBe(
        audioTrackKey(toStoredTrackFromPreche(sameRecordingWithOtherMetadata).track),
      );

      service.toggleFavoris(sameRecordingWithOtherMetadata);

      expect(service.getFavoris()).toEqual([]);
    });

    it('should keep two recordings with the same audio URL but different ids', () => {
      const service = new FavorisService();
      const twin: Preche = {
        ...precheA,
        id: 'preche-1-bis',
        titre: 'Preche A bis',
      };

      service.toggleFavoris(precheA);
      service.toggleFavoris(twin);

      expect(service.getFavoris()).toEqual([precheA, twin]);
      expect(readCollection()).toEqual(collectionOf(precheA, twin));
    });

    it('should round-trip the Preche fields and ignore isHero', () => {
      const service = new FavorisService();

      service.toggleFavoris({ ...precheA, isHero: true });

      expect(service.getFavoris()).toEqual([precheA]);

      const stored = readCollection().items[0];
      expect(stored?.track).toEqual({
        id: precheA.id,
        library: 'preches',
        audioUrl: precheA.audioUrl,
        titre: precheA.titre,
        interprete: precheA.oustaz,
        imageUrl: precheA.imageUrl,
      });
      expect(stored?.display).toEqual({
        author: precheA.oustaz,
        duration: precheA.duree,
        category: precheA.theme,
      });
      expect(stored?.addedAt).toBeUndefined();
    });

    it('should use empty fallbacks when display or optional track fields are missing', () => {
      const minimalTrack: StoredTrack = {
        track: {
          id: 'preche-minimal',
          library: 'preches',
          audioUrl: 'https://example.com/minimal.mp3',
          titre: 'Preche minimal',
          interprete: 'Oustaz minimal',
        },
      };
      localStorage.setItem(KEY, JSON.stringify({ version: 2, items: [minimalTrack] }));

      const service = new FavorisService();

      expect(service.getFavoris()).toEqual([
        {
          id: 'preche-minimal',
          audioUrl: 'https://example.com/minimal.mp3',
          titre: 'Preche minimal',
          imageUrl: '',
          oustaz: 'Oustaz minimal',
          theme: '',
          duree: '',
        },
      ]);
    });

    it('should preserve entries from other libraries', () => {
      localStorage.setItem(KEY, JSON.stringify({ version: 2, items: [khassidaTrack] }));
      const service = new FavorisService();

      expect(service.getFavoris()).toEqual([]);
      expect(service.isFavoris(precheA)).toBe(false);

      service.toggleFavoris(precheA);

      expect(readCollection()).toEqual({
        version: 2,
        items: [khassidaTrack, toStoredTrackFromPreche(precheA)],
      });

      service.toggleFavoris(precheA);

      expect(readCollection()).toEqual({ version: 2, items: [khassidaTrack] });
    });

    it('should preserve the insertion order when adding and removing favorites', () => {
      const service = new FavorisService();

      service.toggleFavoris(precheA);
      service.toggleFavoris(precheB);
      service.toggleFavoris(precheC);

      expect(service.getFavoris()).toEqual([precheA, precheB, precheC]);

      service.toggleFavoris(precheB);

      expect(service.getFavoris()).toEqual([precheA, precheC]);
      expect(readCollection()).toEqual(collectionOf(precheA, precheC));
    });
  });

  describe('protection des données', () => {
    it('should stay read-only and preserve corrupted JSON', () => {
      localStorage.setItem(KEY, '{not-json');

      const service = new FavorisService();

      expect(service.getFavoris()).toEqual([]);
      expect(localStorage.getItem(KEY)).toBe('{not-json');
      expect(readQuarantine()?.entries[0]?.reason).toBe('corrupt-json');

      expect(() => service.toggleFavoris(precheA)).toThrow(StoredTrackStorageError);
      expect(localStorage.getItem(KEY)).toBe('{not-json');
    });

    it('should stay read-only and preserve an invalid structure', () => {
      const raw = JSON.stringify({ favorites: [] });
      localStorage.setItem(KEY, raw);

      const service = new FavorisService();

      expect(service.getFavoris()).toEqual([]);
      expect(localStorage.getItem(KEY)).toBe(raw);
      expect(readQuarantine()?.entries[0]?.reason).toBe('invalid-structure');

      expect(() => service.toggleFavoris(precheA)).toThrow(StoredTrackStorageError);
      expect(localStorage.getItem(KEY)).toBe(raw);
    });

    it('should stay read-only and preserve an unknown version', () => {
      const raw = JSON.stringify({ version: 3, items: [] });
      localStorage.setItem(KEY, raw);

      const service = new FavorisService();

      expect(service.getFavoris()).toEqual([]);
      expect(localStorage.getItem(KEY)).toBe(raw);
      expect(readQuarantine()?.entries[0]?.reason).toBe('unknown-version');

      expect(() => service.toggleFavoris(precheA)).toThrow(StoredTrackStorageError);
      expect(localStorage.getItem(KEY)).toBe(raw);
    });

    it('should stay read-only when a non-empty legacy list has no valid entry', () => {
      const raw = JSON.stringify([{ id: 'broken' }]);
      localStorage.setItem(KEY, raw);

      const service = new FavorisService();

      expect(service.getFavoris()).toEqual([]);
      expect(localStorage.getItem(KEY)).toBe(raw);
      expect(readQuarantine()?.entries[0]?.reason).toBe('invalid-structure');

      expect(() => service.toggleFavoris(precheA)).toThrow(StoredTrackStorageError);
      expect(localStorage.getItem(KEY)).toBe(raw);
    });

    it('should stay read-only when the quarantine cannot be written', () => {
      const raw = '{not-json';
      const quarantineRaw = '{broken-quarantine';
      localStorage.setItem(KEY, raw);
      localStorage.setItem(QUARANTINE_KEY, quarantineRaw);

      const service = new FavorisService();

      expect(service.getFavoris()).toEqual([]);
      expect(localStorage.getItem(KEY)).toBe(raw);
      expect(localStorage.getItem(QUARANTINE_KEY)).toBe(quarantineRaw);

      expect(() => service.toggleFavoris(precheA)).toThrow(StoredTrackStorageError);
      expect(localStorage.getItem(KEY)).toBe(raw);
      expect(localStorage.getItem(QUARANTINE_KEY)).toBe(quarantineRaw);
    });

    it('should not throw at construction and stay read-only when storage is unavailable', () => {
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('access denied');
      });

      const service = new FavorisService();

      expect(service.getFavoris()).toEqual([]);
      expect(() => service.toggleFavoris(precheA)).toThrow(StoredTrackStorageError);

      vi.restoreAllMocks();

      expect(localStorage.getItem(KEY)).toBeNull();
    });

    it('should restore a valid backup when the main key is missing', () => {
      localStorage.setItem(BACKUP_KEY, JSON.stringify(collectionOf(precheA, precheB)));

      const service = new FavorisService();

      expect(service.getFavoris()).toEqual([precheA, precheB]);
      expect(readCollection()).toEqual(collectionOf(precheA, precheB));
      expect(localStorage.getItem(BACKUP_KEY)).toBeNull();

      service.toggleFavoris(precheC);

      expect(service.getFavoris()).toEqual([precheA, precheB, precheC]);
    });

    it('should keep the main collection when an orphan backup exists', () => {
      localStorage.setItem(KEY, JSON.stringify(collectionOf(precheA)));
      localStorage.setItem(BACKUP_KEY, JSON.stringify(collectionOf(precheB)));

      const service = new FavorisService();

      expect(service.getFavoris()).toEqual([precheA]);
      expect(readCollection()).toEqual(collectionOf(precheA));
      expect(localStorage.getItem(BACKUP_KEY)).toBeNull();
      expect(readQuarantine()?.entries[0]?.reason).toBe('orphan-backup');

      service.toggleFavoris(precheB);

      expect(service.getFavoris()).toEqual([precheA, precheB]);
    });

    it('should stay read-only when the backup cannot be removed', () => {
      localStorage.setItem(KEY, JSON.stringify(collectionOf(precheA)));
      localStorage.setItem(BACKUP_KEY, JSON.stringify(collectionOf(precheB)));
      const originalRemoveItem = Storage.prototype.removeItem;

      vi.spyOn(Storage.prototype, 'removeItem').mockImplementation((key) => {
        if (key === BACKUP_KEY) return;

        originalRemoveItem.call(localStorage, key);
      });

      const service = new FavorisService();

      expect(service.getFavoris()).toEqual([precheA]);
      expect(localStorage.getItem(BACKUP_KEY)).not.toBeNull();

      expect(() => service.toggleFavoris(precheB)).toThrow(StoredTrackStorageError);
      expect(readCollection()).toEqual(collectionOf(precheA));
    });

    it('should stay read-only when restoring a backup fails', () => {
      localStorage.setItem(BACKUP_KEY, JSON.stringify(collectionOf(precheA)));
      const originalSetItem = Storage.prototype.setItem;

      vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key, value) => {
        if (key === KEY) {
          throw new Error('write failure');
        }

        originalSetItem.call(localStorage, key, value);
      });

      const service = new FavorisService();

      expect(service.getFavoris()).toEqual([]);
      expect(localStorage.getItem(KEY)).toBeNull();
      expect(localStorage.getItem(BACKUP_KEY)).not.toBeNull();

      expect(() => service.toggleFavoris(precheA)).toThrow(StoredTrackStorageError);
      expect(localStorage.getItem(KEY)).toBeNull();
    });

    it('should remain writable after quarantining an invalid orphan backup', () => {
      localStorage.setItem(BACKUP_KEY, '{not-json');

      const service = new FavorisService();

      expect(service.getFavoris()).toEqual([]);
      expect(localStorage.getItem(KEY)).toBeNull();
      expect(localStorage.getItem(BACKUP_KEY)).toBeNull();
      expect(readQuarantine()?.entries[0]?.reason).toBe('orphan-backup');

      service.toggleFavoris(precheA);

      expect(service.getFavoris()).toEqual([precheA]);
      expect(readCollection()).toEqual(collectionOf(precheA));
    });
  });

  describe('observable', () => {
    it('should emit the initial list and each successful change', () => {
      localStorage.setItem(KEY, JSON.stringify([precheA]));
      const service = new FavorisService();
      const emissions: Preche[][] = [];
      const subscription = service.favorisWarate$.subscribe((value) => emissions.push(value));

      expect(emissions).toEqual([[precheA]]);

      service.toggleFavoris(precheB);

      expect(emissions).toEqual([[precheA], [precheA, precheB]]);

      service.toggleFavoris(precheA);

      expect(emissions).toEqual([[precheA], [precheA, precheB], [precheB]]);

      subscription.unsubscribe();
    });

    it('should not emit and should keep the previous state when saving fails', () => {
      localStorage.setItem(KEY, JSON.stringify(collectionOf(precheA)));
      const service = new FavorisService();
      const emissions: Preche[][] = [];
      const subscription = service.favorisWarate$.subscribe((value) => emissions.push(value));
      const before = localStorage.getItem(KEY);

      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('quota exceeded');
      });

      expect(() => service.toggleFavoris(precheB)).toThrow();

      expect(service.getFavoris()).toEqual([precheA]);
      expect(service.isFavoris(precheB)).toBe(false);
      expect(emissions).toEqual([[precheA]]);
      expect(localStorage.getItem(KEY)).toBe(before);

      subscription.unsubscribe();
    });
  });
});
