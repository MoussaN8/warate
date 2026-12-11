import { TestBed } from '@angular/core/testing';

import { AudioTrack, audioTrackKey } from '../model/audio-track.model';
import { Preche } from '../model/preche.model';
import {
  StoredTrack,
  StoredTrackCollection,
  StoredTrackDisplay,
} from '../model/stored-track.model';
import {
  toStoredTrackFromLegacyPreche,
  toStoredTrackFromPreche,
} from '../storage/stored-track.mapper';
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

const khassidaRecording: AudioTrack = {
  id: 'khassida-rec-1',
  library: 'khassidas',
  workId: 'khassida-work-1',
  audioUrl: 'https://example.com/khassida-1.mp3',
  titre: 'Le poème du matin',
  interprete: 'Ahmadou Ndiaye',
  imageUrl: 'https://example.com/khassida-1.jpg',
};

const khassidaDisplay: StoredTrackDisplay = {
  author: 'Cheikh Ahmadou Bamba',
  duration: '10:00',
  category: 'Panégyrique',
  recordingLabel: 'Version intégrale',
};

const taissirRecording: AudioTrack = {
  ...khassidaRecording,
  id: 'khassida-rec-1',
  library: 'taissir',
  audioUrl: 'https://example.com/taissir-1.mp3',
  titre: 'Tafsir de la sourate Al-Fatiha',
  interprete: 'Fatou Sow',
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

    it('should migrate legacy favorites with blank, missing or null display fields', () => {
      const blank = { ...precheA, duree: '', imageUrl: '', oustaz: '', theme: '' };
      const { duree, imageUrl, oustaz, theme, ...missing } = precheB;
      const nullable = {
        ...precheC,
        duree: null,
        imageUrl: null,
        oustaz: null,
        theme: null,
      };
      localStorage.setItem(KEY, JSON.stringify([blank, missing, nullable]));

      const service = new FavorisService();

      expect(service.getFavoris()).toEqual([
        blank,
        { ...precheB, duree: '', imageUrl: '', oustaz: '', theme: '' },
        { ...precheC, duree: '', imageUrl: '', oustaz: '', theme: '' },
      ]);
      expect(readCollection()).toEqual({
        version: 2,
        items: [
          toStoredTrackFromLegacyPreche(blank),
          toStoredTrackFromLegacyPreche(missing as unknown as Preche),
          toStoredTrackFromLegacyPreche(nullable as unknown as Preche),
        ],
      });
      expect(localStorage.getItem(QUARANTINE_KEY)).toBeNull();
      expect(localStorage.getItem(BACKUP_KEY)).toBeNull();
    });

    it('should accept a legacy favorite whose isHero is null or unexpected', () => {
      for (const isHero of [null, 'true', 1, {}, []]) {
        localStorage.clear();
        localStorage.setItem(KEY, JSON.stringify([{ ...precheA, isHero }]));

        const service = new FavorisService();

        expect(service.getFavoris()).toEqual([precheA]);
        expect(localStorage.getItem(QUARANTINE_KEY)).toBeNull();
      }
    });

    it('should keep toggleFavoris usable after migrating incomplete legacy favorites', () => {
      const incomplete = { ...precheA, duree: '', oustaz: null };
      localStorage.setItem(KEY, JSON.stringify([incomplete]));

      const service = new FavorisService();

      expect(service.isFavoris(precheA)).toBe(true);

      service.toggleFavoris(precheC);

      expect(service.getFavoris()).toEqual([{ ...precheA, duree: '', oustaz: '' }, precheC]);
      expect(readCollection()).toEqual({
        version: 2,
        items: [
          toStoredTrackFromLegacyPreche(incomplete as unknown as Preche),
          toStoredTrackFromPreche(precheC),
        ],
      });

      service.toggleFavoris(precheA);

      expect(service.getFavoris()).toEqual([precheC]);
      expect(readCollection()).toEqual(collectionOf(precheC));
    });

    it('should quarantine invalid legacy favorites and preserve their raw values', () => {
      const invalidId = { ...precheA, id: '' };
      const invalidTitre = { ...precheB, titre: null };
      localStorage.setItem(KEY, JSON.stringify([precheA, invalidId, invalidTitre]));

      const service = new FavorisService();

      expect(service.getFavoris()).toEqual([precheA]);
      expect(readCollection()).toEqual(collectionOf(precheA));

      const quarantine = readQuarantine();
      expect(quarantine?.entries).toEqual([
        { reason: 'invalid-legacy', value: invalidId },
        { reason: 'invalid-legacy', value: invalidTitre },
      ]);

      service.toggleFavoris(precheB);

      expect(service.getFavoris()).toEqual([precheA, precheB]);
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

    it('should expose the read-only flag when storage is unavailable', () => {
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('access denied');
      });

      const service = new FavorisService();

      expect(service.isReadOnly).toBe(true);
      expect(service.getFavoris()).toEqual([]);

      vi.restoreAllMocks();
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

    it('should keep readable legacy favorites after a write failure', () => {
      const legacyRaw = JSON.stringify([precheA, precheB]);
      localStorage.setItem(KEY, legacyRaw);
      const originalSetItem = Storage.prototype.setItem;

      vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key, value) => {
        if (key === KEY) throw new Error('quota exceeded');

        originalSetItem.call(localStorage, key, value);
      });

      const service = new FavorisService();
      const emissions: Preche[][] = [];
      const subscription = service.favorisWarate$.subscribe((value) => emissions.push(value));

      expect(service.getFavoris()).toEqual([precheA, precheB]);
      expect(emissions).toEqual([[precheA, precheB]]);
      expect(service.isFavoris(precheA)).toBe(true);
      expect(localStorage.getItem(KEY)).toBe(legacyRaw);
      expect(() => service.toggleFavoris(precheC)).toThrow(StoredTrackStorageError);
      expect(localStorage.getItem(KEY)).toBe(legacyRaw);

      subscription.unsubscribe();
    });

    it.each([
      ['invalid', JSON.stringify({ unexpected: true })],
      ['corrupt', '{not-json'],
    ])(
      'should not expose legacy favorites when the reread is %s after a failure',
      (_state, rereadRaw) => {
        const legacyRaw = JSON.stringify([precheA]);
        localStorage.setItem(KEY, legacyRaw);
        const originalSetItem = Storage.prototype.setItem;
        let mainWrites = 0;

        vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key, value) => {
          if (key !== KEY) {
            originalSetItem.call(localStorage, key, value);
            return;
          }

          mainWrites += 1;

          if (mainWrites === 2) throw new Error('restore failure');

          originalSetItem.call(localStorage, key, value);

          if (mainWrites === 1) {
            originalSetItem.call(localStorage, key, rereadRaw);
          }
        });

        const service = new FavorisService();
        const emissions: Preche[][] = [];
        const subscription = service.favorisWarate$.subscribe((value) => emissions.push(value));

        expect(service.getFavoris()).toEqual([]);
        expect(emissions).toEqual([[]]);
        expect(service.isFavoris(precheA)).toBe(false);
        expect(localStorage.getItem(KEY)).toBe(rereadRaw);
        expect(localStorage.getItem(BACKUP_KEY)).toBe(legacyRaw);
        expect(() => service.toggleFavoris(precheA)).toThrow(StoredTrackStorageError);

        subscription.unsubscribe();
      },
    );

    it('should not expose legacy favorites when the reread is unavailable after a failure', () => {
      const legacyRaw = JSON.stringify([precheA]);
      localStorage.setItem(KEY, legacyRaw);
      const originalGetItem = Storage.prototype.getItem;
      const originalSetItem = Storage.prototype.setItem;
      let readUnavailable = false;

      vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key, value) => {
        if (key === KEY) {
          readUnavailable = true;
          throw new Error('write failure');
        }

        originalSetItem.call(localStorage, key, value);
      });
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation((key) => {
        if (key === KEY && readUnavailable) throw new Error('access denied');

        return originalGetItem.call(localStorage, key);
      });

      const service = new FavorisService();
      const emissions: Preche[][] = [];
      const subscription = service.favorisWarate$.subscribe((value) => emissions.push(value));

      expect(service.getFavoris()).toEqual([]);
      expect(emissions).toEqual([[]]);
      expect(service.isFavoris(precheA)).toBe(false);
      expect(originalGetItem.call(localStorage, KEY)).toBe(legacyRaw);
      expect(() => service.toggleFavoris(precheA)).toThrow(StoredTrackStorageError);

      subscription.unsubscribe();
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

  describe('synchronisation inter-onglets (P9)', () => {
    it('should merge concurrent additions from two instances', () => {
      const first = new FavorisService();
      const second = new FavorisService();

      first.toggleFavoris(precheA);
      second.toggleFavoris(precheB);

      expect(readCollection()).toEqual(collectionOf(precheA, precheB));
      expect(first.hasExternalChanges()).toBe(true);
      expect(second.hasExternalChanges()).toBe(false);

      expect(first.syncFromExternalStorage()).toBe(true);
      expect(first.getFavoris()).toEqual([precheA, precheB]);
      expect(first.hasExternalChanges()).toBe(false);
    });

    it('should preserve other-library entries during concurrent toggles', () => {
      localStorage.setItem(KEY, JSON.stringify({ version: 2, items: [khassidaTrack] }));
      const first = new FavorisService();
      const second = new FavorisService();

      first.toggleFavoris(precheA);
      second.toggleFavoris(precheB);

      expect(readCollection()).toEqual({
        version: 2,
        items: [khassidaTrack, toStoredTrackFromPreche(precheA), toStoredTrackFromPreche(precheB)],
      });
    });

    it('should integrate an external removal without writing', () => {
      const first = new FavorisService();
      first.toggleFavoris(precheA);
      first.toggleFavoris(precheB);
      const second = new FavorisService();

      first.toggleFavoris(precheA);
      const setItem = vi.spyOn(Storage.prototype, 'setItem');
      const removeItem = vi.spyOn(Storage.prototype, 'removeItem');

      expect(second.hasExternalChanges()).toBe(true);
      expect(second.syncFromExternalStorage()).toBe(true);
      expect(second.getFavoris()).toEqual([precheB]);
      expect(setItem).not.toHaveBeenCalled();
      expect(removeItem).not.toHaveBeenCalled();
    });

    it('should publish an external collection through the observable', () => {
      const service = new FavorisService();
      const emissions: Preche[][] = [];
      const subscription = service.favorisWarate$.subscribe((value) => emissions.push(value));

      localStorage.setItem(KEY, JSON.stringify(collectionOf(precheA, precheB)));

      expect(service.syncFromExternalStorage()).toBe(true);
      expect(emissions).toEqual([[], [precheA, precheB]]);

      subscription.unsubscribe();
    });

    it('should not emit or write when the persisted value is already known', () => {
      const service = new FavorisService();
      service.toggleFavoris(precheA);
      const emissions: Preche[][] = [];
      const subscription = service.favorisWarate$.subscribe((value) => emissions.push(value));
      const setItem = vi.spyOn(Storage.prototype, 'setItem');

      expect(service.hasExternalChanges()).toBe(false);
      expect(service.syncFromExternalStorage()).toBe(false);
      expect(emissions).toEqual([[precheA]]);
      expect(setItem).not.toHaveBeenCalled();

      subscription.unsubscribe();
    });

    it('should keep the last known favorites when storage becomes unavailable', () => {
      const service = new FavorisService();
      service.toggleFavoris(precheA);

      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('access denied');
      });

      expect(service.hasExternalChanges()).toBe(true);
      expect(service.syncFromExternalStorage()).toBe(false);
      expect(service.getFavoris()).toEqual([precheA]);
    });

    it('should preserve the last known state and not quarantine an external corrupt value', () => {
      const service = new FavorisService();
      service.toggleFavoris(precheA);
      localStorage.setItem(KEY, '{not-json');

      expect(service.syncFromExternalStorage()).toBe(false);
      expect(service.getFavoris()).toEqual([precheA]);
      expect(localStorage.getItem(KEY)).toBe('{not-json');
      expect(localStorage.getItem(QUARANTINE_KEY)).toBeNull();
    });

    it('should defer integration while a backup is present', () => {
      const service = new FavorisService();
      localStorage.setItem(KEY, JSON.stringify(collectionOf(precheB)));
      localStorage.setItem(BACKUP_KEY, JSON.stringify(collectionOf(precheA)));

      expect(service.syncFromExternalStorage()).toBe(false);
      expect(service.getFavoris()).toEqual([]);
      expect(localStorage.getItem(BACKUP_KEY)).not.toBeNull();

      localStorage.removeItem(BACKUP_KEY);

      expect(service.syncFromExternalStorage()).toBe(true);
      expect(service.getFavoris()).toEqual([precheB]);
    });

    it.each([
      ['legacy', () => JSON.stringify([precheB])],
      ['invalid', () => JSON.stringify({ unexpected: true })],
      ['unknown-version', () => JSON.stringify({ version: 3, items: [] })],
      ['duplicates', () => JSON.stringify(collectionOf(precheB, precheB))],
    ])('should preserve memory and write nothing for an external %s value', (_state, rawOf) => {
      const service = new FavorisService();
      service.toggleFavoris(precheA);
      const raw = rawOf();
      localStorage.setItem(KEY, raw);
      const setItem = vi.spyOn(Storage.prototype, 'setItem');
      const removeItem = vi.spyOn(Storage.prototype, 'removeItem');

      expect(service.syncFromExternalStorage()).toBe(false);
      expect(service.getFavoris()).toEqual([precheA]);
      expect(localStorage.getItem(KEY)).toBe(raw);
      expect(localStorage.getItem(QUARANTINE_KEY)).toBeNull();
      expect(setItem).not.toHaveBeenCalled();
      expect(removeItem).not.toHaveBeenCalled();
    });

    it('should retry and merge when an external write lands after the first save', () => {
      const service = new FavorisService();
      const originalSetItem = Storage.prototype.setItem;
      let injected = false;

      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
        this: Storage,
        key: string,
        value: string,
      ) {
        originalSetItem.call(this, key, value);

        if (key === KEY && !injected) {
          injected = true;
          // Simule un autre onglet qui ajoute `precheB` juste après notre
          // écriture, avant la relecture de vérification.
          originalSetItem.call(this, KEY, JSON.stringify(collectionOf(precheB)));
        }
      });

      service.toggleFavoris(precheA);

      expect(injected).toBe(true);
      expect(readCollection()).toEqual(collectionOf(precheB, precheA));
      expect(service.getFavoris()).toEqual([precheB, precheA]);
    });
  });

  describe('API générique (khassidas / taissir)', () => {
    it('should add and remove a Khassida favorite with its display', () => {
      const service = new FavorisService();
      const key = audioTrackKey(khassidaRecording);

      service.toggleTrack(khassidaRecording, khassidaDisplay);

      expect(service.isTrackFavorite(khassidaRecording)).toBe(true);
      expect(service.favoriteKeys().has(key)).toBe(true);
      expect(service.getFavoris()).toEqual([]);
      expect(readCollection()).toEqual({
        version: 2,
        items: [{ track: khassidaRecording, display: khassidaDisplay }],
      });
      expect(service.listFavoriteTracks('khassidas')).toEqual([
        { track: khassidaRecording, display: khassidaDisplay },
      ]);

      service.toggleTrack(khassidaRecording, khassidaDisplay);

      expect(service.isTrackFavorite(khassidaRecording)).toBe(false);
      expect(service.favoriteKeys().has(key)).toBe(false);
      expect(readCollection()).toEqual({ version: 2, items: [] });
      expect(service.listFavoriteTracks('khassidas')).toEqual([]);
    });

    it('should add and remove a Taissir favorite', () => {
      const service = new FavorisService();
      const key = audioTrackKey(taissirRecording);

      service.toggleTrack(taissirRecording);

      expect(service.isTrackFavorite(taissirRecording)).toBe(true);
      expect(service.favoriteKeys().has(key)).toBe(true);
      expect(readCollection()).toEqual({
        version: 2,
        items: [{ track: taissirRecording }],
      });

      service.toggleTrack(taissirRecording);

      expect(service.isTrackFavorite(taissirRecording)).toBe(false);
      expect(service.favoriteKeys().has(key)).toBe(false);
    });

    it('should preserve Preche favorites when toggling library tracks', () => {
      const service = new FavorisService();

      service.toggleFavoris(precheA);
      service.toggleTrack(khassidaRecording, khassidaDisplay);

      expect(service.getFavoris()).toEqual([precheA]);
      expect(service.listFavoriteTracks()).toHaveLength(2);
      expect(service.listFavoriteTracks('preches')).toEqual([toStoredTrackFromPreche(precheA)]);
      expect(service.listFavoriteTracks('khassidas')).toEqual([
        { track: khassidaRecording, display: khassidaDisplay },
      ]);
      expect(service.favoriteKeys()).toEqual(
        new Set([
          audioTrackKey(toStoredTrackFromPreche(precheA).track),
          audioTrackKey(khassidaRecording),
        ]),
      );

      service.toggleFavoris(precheA);

      expect(service.isTrackFavorite(khassidaRecording)).toBe(true);
      expect(readCollection()).toEqual({
        version: 2,
        items: [{ track: khassidaRecording, display: khassidaDisplay }],
      });
    });

    it('should never confuse two libraries sharing the same id', () => {
      const service = new FavorisService();
      const khassidaKey = audioTrackKey(khassidaRecording);
      const taissirKey = audioTrackKey(taissirRecording);

      expect(khassidaKey).not.toBe(taissirKey);

      service.toggleTrack(khassidaRecording, khassidaDisplay);

      expect(service.isTrackFavorite(khassidaRecording)).toBe(true);
      expect(service.isTrackFavorite(taissirRecording)).toBe(false);

      service.toggleTrack(taissirRecording);

      expect(service.isTrackFavorite(khassidaRecording)).toBe(true);
      expect(service.isTrackFavorite(taissirRecording)).toBe(true);
      expect(service.listFavoriteTracks('khassidas')).toHaveLength(1);
      expect(service.listFavoriteTracks('taissir')).toHaveLength(1);

      service.toggleTrack(khassidaRecording, khassidaDisplay);

      expect(service.isTrackFavorite(khassidaRecording)).toBe(false);
      expect(service.isTrackFavorite(taissirRecording)).toBe(true);
      expect(readCollection()).toEqual({
        version: 2,
        items: [{ track: taissirRecording }],
      });
    });

    it('should initialize favoriteKeys from the persisted collection', () => {
      localStorage.setItem(
        KEY,
        JSON.stringify({
          version: 2,
          items: [
            toStoredTrackFromPreche(precheA),
            { track: khassidaRecording, display: khassidaDisplay },
          ],
        }),
      );

      const service = new FavorisService();

      expect(
        service.favoriteKeys().has(audioTrackKey(toStoredTrackFromPreche(precheA).track)),
      ).toBe(true);
      expect(service.favoriteKeys().has(audioTrackKey(khassidaRecording))).toBe(true);
      expect(service.favoriteKeys().size).toBe(2);
    });

    it('should update favoriteKeys after an external synchronization', () => {
      const service = new FavorisService();
      expect(service.favoriteKeys().size).toBe(0);

      localStorage.setItem(
        KEY,
        JSON.stringify({
          version: 2,
          items: [toStoredTrackFromPreche(precheA), { track: khassidaRecording }],
        }),
      );

      expect(service.syncFromExternalStorage()).toBe(true);
      expect(
        service.favoriteKeys().has(audioTrackKey(toStoredTrackFromPreche(precheA).track)),
      ).toBe(true);
      expect(service.favoriteKeys().has(audioTrackKey(khassidaRecording))).toBe(true);

      localStorage.setItem(KEY, JSON.stringify({ version: 2, items: [] }));

      expect(service.syncFromExternalStorage()).toBe(true);
      expect(service.favoriteKeys().size).toBe(0);
    });

    it('should return defensive copies from listFavoriteTracks', () => {
      const service = new FavorisService();
      service.toggleTrack(khassidaRecording, khassidaDisplay);

      const [listed] = service.listFavoriteTracks('khassidas');
      if (listed === undefined) throw new Error('Favori Khassida introuvable');

      listed.track.titre = 'Titre modifié';
      if (listed.display !== undefined) listed.display.author = 'Auteur modifié';

      const [fresh] = service.listFavoriteTracks('khassidas');
      expect(fresh?.track.titre).toBe(khassidaRecording.titre);
      expect(fresh?.display?.author).toBe(khassidaDisplay.author);
    });

    it('should keep favoriteKeys empty and refuse writes in read-only mode', () => {
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('access denied');
      });

      const service = new FavorisService();

      expect(service.isReadOnly).toBe(true);
      expect(service.favoriteKeys().size).toBe(0);
      expect(() => service.toggleTrack(khassidaRecording, khassidaDisplay)).toThrow(
        StoredTrackStorageError,
      );
      expect(service.favoriteKeys().size).toBe(0);
    });

    it('should retry and merge a concurrent external write for a generic track', () => {
      const service = new FavorisService();
      const originalSetItem = Storage.prototype.setItem;
      let injected = false;

      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
        this: Storage,
        key: string,
        value: string,
      ) {
        originalSetItem.call(this, key, value);

        if (key === KEY && !injected) {
          injected = true;
          originalSetItem.call(this, KEY, JSON.stringify(collectionOf(precheB)));
        }
      });

      service.toggleTrack(khassidaRecording, khassidaDisplay);

      expect(injected).toBe(true);
      expect(readCollection()).toEqual({
        version: 2,
        items: [
          toStoredTrackFromPreche(precheB),
          { track: khassidaRecording, display: khassidaDisplay },
        ],
      });
      expect(service.isTrackFavorite(khassidaRecording)).toBe(true);
      expect(service.isFavoris(precheB)).toBe(true);
    });
  });
});
