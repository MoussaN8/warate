import { Preche } from '../model/preche.model';
import {
  isAudioTrack,
  isLegacyPreche,
  isLegacyPrecheList,
  isStoredTrack,
  isStoredTrackCollection,
  isStoredTrackDisplay,
  partitionLegacyPrecheList,
} from './stored-track.validators';

const blankStrings = ['', '   ', '\t\r\n'] as const;

const validTrack = {
  id: 'rec-1',
  library: 'khassidas',
  workId: 'work-1',
  audioUrl: 'https://example.com/audio-1.mp3',
  titre: 'Une œuvre',
  interprete: 'Recitant A',
  imageUrl: 'https://example.com/image-1.jpg',
};

const validDisplay = {
  author: 'Cheikh Ahmadou Bamba',
  duration: '12:30',
  category: 'Wolof',
  recordingLabel: 'Version A',
};

const validStoredTrack = {
  track: validTrack,
  display: validDisplay,
  addedAt: 1_700_000_000_000,
};

const validCollection = {
  version: 2,
  items: [validStoredTrack],
};

const validPreche: Preche = {
  id: 'preche-1',
  audioUrl: 'https://example.com/audio-1.mp3',
  duree: '42:00',
  imageUrl: 'https://example.com/image-1.jpg',
  oustaz: 'Oustaz Ahmadou',
  theme: 'Tafsir',
  titre: 'Le preche du matin',
};

const arbitraryValues: unknown[] = [
  undefined,
  null,
  true,
  false,
  0,
  1,
  -1,
  Number.NaN,
  Number.POSITIVE_INFINITY,
  '',
  'text',
  [],
  [1],
  {},
  { id: 'x' },
  () => true,
  Symbol('symbol'),
  1n,
  new Date(0),
  new Map(),
  new Set(),
  Object.create(null),
];

function withoutKey(record: Record<string, unknown>, key: string): Record<string, unknown> {
  const copy = { ...record };
  delete copy[key];
  return copy;
}

function asRecord(value: object): Record<string, unknown> {
  return { ...value } as Record<string, unknown>;
}

describe('isAudioTrack', () => {
  it('should accept a valid track', () => {
    expect(isAudioTrack(validTrack)).toBe(true);
  });

  it('should accept a track without optional fields', () => {
    expect(
      isAudioTrack({
        id: 'rec-2',
        library: 'taissir',
        audioUrl: 'https://example.com/audio-2.mp3',
        titre: 'Une autre œuvre',
      }),
    ).toBe(true);
  });

  it('should accept explicit undefined optional fields', () => {
    expect(
      isAudioTrack({
        ...validTrack,
        workId: undefined,
        interprete: undefined,
        imageUrl: undefined,
      }),
    ).toBe(true);
  });

  it('should reject an unknown library', () => {
    for (const library of ['podcasts', '', 'PRECHES', null, 42, {}]) {
      expect(isAudioTrack({ ...validTrack, library })).toBe(false);
    }
  });

  it('should reject a missing, blank or mistyped required field', () => {
    for (const field of ['id', 'audioUrl', 'titre'] as const) {
      expect(isAudioTrack(withoutKey(asRecord(validTrack), field))).toBe(false);

      for (const blank of blankStrings) {
        expect(isAudioTrack({ ...validTrack, [field]: blank })).toBe(false);
      }

      expect(isAudioTrack({ ...validTrack, [field]: null })).toBe(false);
      expect(isAudioTrack({ ...validTrack, [field]: 42 })).toBe(false);
    }
  });

  it('should reject an invalid workId', () => {
    for (const workId of [null, '', '   ', 42, {}, []]) {
      expect(isAudioTrack({ ...validTrack, workId })).toBe(false);
    }
  });

  it('should reject null or blank optional fields', () => {
    for (const field of ['interprete', 'imageUrl'] as const) {
      expect(isAudioTrack({ ...validTrack, [field]: null })).toBe(false);

      for (const blank of blankStrings) {
        expect(isAudioTrack({ ...validTrack, [field]: blank })).toBe(false);
      }
    }
  });

  it('should reject non-object values', () => {
    for (const value of [null, undefined, [], 'track', 42, true]) {
      expect(isAudioTrack(value)).toBe(false);
    }
  });

  it('should never throw on arbitrary values', () => {
    for (const value of arbitraryValues) {
      expect(() => isAudioTrack(value)).not.toThrow();
    }
  });
});

describe('isStoredTrackDisplay', () => {
  it('should accept a complete display snapshot', () => {
    expect(isStoredTrackDisplay(validDisplay)).toBe(true);
  });

  it('should accept a display snapshot with every optional field absent', () => {
    expect(isStoredTrackDisplay({})).toBe(true);
  });

  it('should accept explicit undefined optional fields', () => {
    expect(
      isStoredTrackDisplay({
        author: undefined,
        duration: undefined,
        category: undefined,
        recordingLabel: undefined,
      }),
    ).toBe(true);
  });

  it('should reject null and array values', () => {
    expect(isStoredTrackDisplay(null)).toBe(false);
    expect(isStoredTrackDisplay([])).toBe(false);
    expect(isStoredTrackDisplay([validDisplay])).toBe(false);
  });

  it('should reject null, blank or mistyped fields', () => {
    for (const field of ['author', 'duration', 'category', 'recordingLabel'] as const) {
      expect(isStoredTrackDisplay({ ...validDisplay, [field]: null })).toBe(false);
      expect(isStoredTrackDisplay({ ...validDisplay, [field]: 42 })).toBe(false);

      for (const blank of blankStrings) {
        expect(isStoredTrackDisplay({ ...validDisplay, [field]: blank })).toBe(false);
      }
    }
  });

  it('should never throw on arbitrary values', () => {
    for (const value of arbitraryValues) {
      expect(() => isStoredTrackDisplay(value)).not.toThrow();
    }
  });
});

describe('isStoredTrack', () => {
  it('should accept a complete stored track', () => {
    expect(isStoredTrack(validStoredTrack)).toBe(true);
  });

  it('should accept a stored track without display nor addedAt', () => {
    expect(isStoredTrack({ track: validTrack })).toBe(true);
  });

  it('should accept explicit undefined optional fields', () => {
    expect(
      isStoredTrack({
        track: validTrack,
        display: undefined,
        addedAt: undefined,
      }),
    ).toBe(true);
  });

  it('should accept a zero addedAt', () => {
    expect(isStoredTrack({ track: validTrack, addedAt: 0 })).toBe(true);
  });

  it('should reject a missing or invalid track', () => {
    expect(isStoredTrack({})).toBe(false);
    expect(isStoredTrack({ track: null })).toBe(false);
    expect(isStoredTrack({ track: [] })).toBe(false);
    expect(isStoredTrack({ track: 'track' })).toBe(false);
    expect(isStoredTrack({ track: { ...validTrack, library: 'unknown' } })).toBe(false);
    expect(isStoredTrack({ track: { ...validTrack, id: '' } })).toBe(false);
  });

  it('should reject a null or malformed display', () => {
    expect(isStoredTrack({ track: validTrack, display: null })).toBe(false);
    expect(isStoredTrack({ track: validTrack, display: [] })).toBe(false);
    expect(isStoredTrack({ track: validTrack, display: 'display' })).toBe(false);
    expect(isStoredTrack({ track: validTrack, display: { author: null } })).toBe(false);
    expect(isStoredTrack({ track: validTrack, display: { author: '' } })).toBe(false);
  });

  it('should reject an invalid addedAt', () => {
    for (const addedAt of [null, 'now', Number.NaN, Number.POSITIVE_INFINITY, {}, []]) {
      expect(isStoredTrack({ track: validTrack, addedAt })).toBe(false);
    }
  });

  it('should reject non-object values', () => {
    for (const value of [null, undefined, [], 'track', 42, true]) {
      expect(isStoredTrack(value)).toBe(false);
    }
  });

  it('should never throw on arbitrary values', () => {
    for (const value of arbitraryValues) {
      expect(() => isStoredTrack(value)).not.toThrow();
    }
  });
});

describe('isStoredTrackCollection', () => {
  it('should accept a valid version 2 collection', () => {
    expect(isStoredTrackCollection(validCollection)).toBe(true);
  });

  it('should accept an empty version 2 collection', () => {
    expect(isStoredTrackCollection({ version: 2, items: [] })).toBe(true);
  });

  it('should accept a collection without display nor addedAt', () => {
    expect(
      isStoredTrackCollection({
        version: 2,
        items: [{ track: { ...validTrack, workId: undefined } }],
      }),
    ).toBe(true);
  });

  it('should reject a missing or incorrect version', () => {
    for (const version of [undefined, null, 1, 3, '2', true, {}]) {
      expect(isStoredTrackCollection({ items: [], version })).toBe(false);
    }

    expect(isStoredTrackCollection({ items: [] })).toBe(false);
  });

  it('should reject missing or malformed items', () => {
    for (const items of [undefined, null, {}, 'items', 42]) {
      expect(isStoredTrackCollection({ version: 2, items })).toBe(false);
    }
  });

  it('should reject invalid entries in items', () => {
    for (const item of [
      null,
      undefined,
      'track',
      42,
      [],
      {},
      { track: null },
      { track: { ...validTrack, library: 'unknown' } },
    ]) {
      expect(isStoredTrackCollection({ version: 2, items: [item] })).toBe(false);
    }
  });

  it('should reject an item with a null or malformed display', () => {
    expect(
      isStoredTrackCollection({
        version: 2,
        items: [{ track: validTrack, display: null }],
      }),
    ).toBe(false);
    expect(
      isStoredTrackCollection({
        version: 2,
        items: [{ track: validTrack, display: [] }],
      }),
    ).toBe(false);
  });

  it('should reject sparse item arrays', () => {
    expect(isStoredTrackCollection({ version: 2, items: new Array(2) })).toBe(false);

    const sparseItems: unknown[] = new Array(2);
    sparseItems[0] = validStoredTrack;
    expect(isStoredTrackCollection({ version: 2, items: sparseItems })).toBe(false);
  });

  it('should reject non-object values', () => {
    for (const value of [null, undefined, [], 'collection', 42, true]) {
      expect(isStoredTrackCollection(value)).toBe(false);
    }
  });

  it('should never throw on arbitrary values', () => {
    for (const value of arbitraryValues) {
      expect(() => isStoredTrackCollection(value)).not.toThrow();
    }
  });
});

describe('isLegacyPreche', () => {
  it('should accept a legacy preche', () => {
    expect(isLegacyPreche(validPreche)).toBe(true);
  });

  it('should accept a legacy preche with a boolean isHero', () => {
    expect(isLegacyPreche({ ...validPreche, isHero: true })).toBe(true);
    expect(isLegacyPreche({ ...validPreche, isHero: false })).toBe(true);
  });

  it('should accept an explicit undefined isHero', () => {
    expect(isLegacyPreche({ ...validPreche, isHero: undefined })).toBe(true);
  });

  it('should reject a null isHero', () => {
    expect(isLegacyPreche({ ...validPreche, isHero: null })).toBe(false);
  });

  it('should reject a missing, blank, null or mistyped required field', () => {
    for (const field of [
      'id',
      'audioUrl',
      'duree',
      'imageUrl',
      'oustaz',
      'theme',
      'titre',
    ] as const) {
      expect(isLegacyPreche(withoutKey(asRecord(validPreche), field))).toBe(false);
      expect(isLegacyPreche({ ...validPreche, [field]: null })).toBe(false);
      expect(isLegacyPreche({ ...validPreche, [field]: 42 })).toBe(false);

      for (const blank of blankStrings) {
        expect(isLegacyPreche({ ...validPreche, [field]: blank })).toBe(false);
      }
    }
  });

  it('should reject a mistyped isHero', () => {
    for (const isHero of ['true', 1, {}, []]) {
      expect(isLegacyPreche({ ...validPreche, isHero })).toBe(false);
    }
  });

  it('should reject non-object values', () => {
    for (const value of [null, undefined, [], 'preche', 42, true]) {
      expect(isLegacyPreche(value)).toBe(false);
    }
  });

  it('should never throw on arbitrary values', () => {
    for (const value of arbitraryValues) {
      expect(() => isLegacyPreche(value)).not.toThrow();
    }
  });
});

describe('isLegacyPrecheList', () => {
  it('should accept a valid list of legacy preches', () => {
    expect(isLegacyPrecheList([validPreche])).toBe(true);
    expect(isLegacyPrecheList([])).toBe(true);
  });

  it('should reject a list containing an invalid preche', () => {
    expect(isLegacyPrecheList([validPreche, { id: 'broken' }])).toBe(false);
    expect(isLegacyPrecheList([validPreche, { ...validPreche, isHero: null }])).toBe(false);
  });

  it('should reject sparse lists', () => {
    expect(isLegacyPrecheList(new Array(2))).toBe(false);

    const sparseList: unknown[] = new Array(2);
    sparseList[0] = validPreche;
    expect(isLegacyPrecheList(sparseList)).toBe(false);
  });

  it('should reject a value that is not an array', () => {
    expect(isLegacyPrecheList(validPreche)).toBe(false);
    expect(isLegacyPrecheList(null)).toBe(false);
  });

  it('should never throw on arbitrary values', () => {
    for (const value of arbitraryValues) {
      expect(() => isLegacyPrecheList(value)).not.toThrow();
    }
  });
});

describe('partitionLegacyPrecheList', () => {
  it('should recover the valid entries and isolate the invalid ones', () => {
    const invalidObject = { id: 'broken' };
    const result = partitionLegacyPrecheList([
      validPreche,
      null,
      invalidObject,
      { ...validPreche, id: '' },
    ]);

    expect(result?.valid).toEqual([validPreche]);
    expect(result?.rejected).toHaveLength(3);
    expect(result?.rejected).toContain(null);
    expect(result?.rejected).toContain(invalidObject);
  });

  it('should migrate blank, missing or null display fields', () => {
    const blank = { ...validPreche, duree: '', imageUrl: '', oustaz: '', theme: '' };
    const { duree, imageUrl, oustaz, theme, ...missing } = validPreche;
    const nullable = { ...validPreche, duree: null, imageUrl: null, oustaz: null, theme: null };
    const normalized = { ...validPreche, duree: '', imageUrl: '', oustaz: '', theme: '' };

    const result = partitionLegacyPrecheList([blank, missing, nullable]);

    expect(result?.valid).toEqual([normalized, normalized, normalized]);
    expect(result?.rejected).toEqual([]);
  });

  it('should reject entries without a valid identity or title', () => {
    for (const field of ['id', 'audioUrl', 'titre'] as const) {
      for (const invalid of [undefined, null, 42, '']) {
        const entry = { ...validPreche, [field]: invalid };
        const result = partitionLegacyPrecheList([entry]);

        expect(result?.valid).toEqual([]);
        expect(result?.rejected).toEqual([entry]);
      }
    }
  });

  it('should reject abnormal display field types', () => {
    for (const field of ['duree', 'imageUrl', 'oustaz', 'theme'] as const) {
      for (const invalid of [42, {}, [], true]) {
        const entry = { ...validPreche, [field]: invalid };
        const result = partitionLegacyPrecheList([entry]);

        expect(result?.valid).toEqual([]);
        expect(result?.rejected).toEqual([entry]);
      }
    }
  });

  it('should ignore isHero regardless of its type', () => {
    for (const isHero of [null, 'true', 1, {}, [], true, false]) {
      const entry = { ...validPreche, isHero };
      const result = partitionLegacyPrecheList([entry]);

      expect(result?.valid).toEqual([validPreche]);
      expect(result?.rejected).toEqual([]);
    }
  });

  it('should reject sparse holes without losing valid entries', () => {
    const sparseList: unknown[] = new Array(2);
    sparseList[0] = validPreche;

    expect(partitionLegacyPrecheList(sparseList)).toEqual({
      valid: [validPreche],
      rejected: [undefined],
    });
    expect(partitionLegacyPrecheList(new Array(2))).toEqual({
      valid: [],
      rejected: [undefined, undefined],
    });
  });

  it('should not normalize an invalid entry into a valid one', () => {
    const invalid = { ...validPreche, duree: 42 };
    const result = partitionLegacyPrecheList([invalid]);

    expect(result?.valid).toEqual([]);
    expect(result?.rejected).toEqual([invalid]);
  });

  it('should return null when the value is not an array', () => {
    for (const value of [null, undefined, validPreche, 'list', 42, {}]) {
      expect(partitionLegacyPrecheList(value)).toBeNull();
    }
  });

  it('should never throw on arbitrary values', () => {
    for (const value of arbitraryValues) {
      expect(() => partitionLegacyPrecheList(value)).not.toThrow();
    }
  });
});
