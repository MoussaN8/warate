import { AudioRecording } from './audio-recording.model';
import { Recitant } from './recitant.model';
import {
  isAudioRecording,
  isRecitant,
  isRecitantType,
  isRecordingOfRecitant,
  isRecordingOfWork,
  isWork,
  isWorkLibrary,
} from './library-content.validators';
import { Work } from './work.model';

const khassidaWork: Work = {
  id: 'work-k',
  library: 'khassidas',
  titre: 'Le poème du matin',
  auteur: 'Cheikh Ahmadou Bamba',
  categorie: 'Wolof',
};

const taissirWork: Work = {
  id: 'work-t',
  library: 'taissir',
  titre: 'Récitation commentée',
  auteur: 'Un auteur',
  categorie: 'Tafsir',
  imageUrl: 'https://example.com/work-t.jpg',
};

const individual: Recitant = {
  id: 'recitant-1',
  nom: 'Récitant Individuel',
  type: 'individual',
};

const group: Recitant = {
  id: 'recitant-group-1',
  nom: 'Groupe X',
  type: 'group',
  imageUrl: 'https://example.com/groupe-x.jpg',
};

const recording: AudioRecording = {
  id: 'rec-1',
  library: 'khassidas',
  workId: khassidaWork.id,
  audioUrl: 'https://example.com/rec-1.mp3',
  recitantId: individual.id,
  duree: '10:00',
};

const blankStrings = ['', '   ', '\t\r\n'] as const;

const arbitraryValues: unknown[] = [
  undefined,
  null,
  true,
  false,
  0,
  1,
  Number.NaN,
  '',
  'text',
  [],
  {},
  { id: 'x' },
  () => true,
  Symbol('symbol'),
  1n,
  new Date(0),
  new Map(),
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

describe('isWorkLibrary', () => {
  it('should accept Khassidas and Taissir', () => {
    expect(isWorkLibrary('khassidas')).toBe(true);
    expect(isWorkLibrary('taissir')).toBe(true);
  });

  it('should reject the Prêches library and any other value', () => {
    for (const value of ['preches', '', 'KHASSIDAS', null, 42, {}, []]) {
      expect(isWorkLibrary(value)).toBe(false);
    }
  });
});

describe('isWork', () => {
  it('should accept a valid Khassida work', () => {
    expect(isWork(khassidaWork)).toBe(true);
  });

  it('should accept a valid Taissir work', () => {
    expect(isWork(taissirWork)).toBe(true);
  });

  it('should accept a work without an image', () => {
    expect(isWork({ ...khassidaWork, imageUrl: undefined })).toBe(true);
  });

  it('should reject the Prêches library', () => {
    expect(isWork({ ...khassidaWork, library: 'preches' })).toBe(false);
  });

  it('should reject a missing, blank or mistyped required field', () => {
    for (const field of ['id', 'titre', 'auteur', 'categorie'] as const) {
      expect(isWork(withoutKey(asRecord(khassidaWork), field))).toBe(false);
      expect(isWork({ ...khassidaWork, [field]: null })).toBe(false);
      expect(isWork({ ...khassidaWork, [field]: 42 })).toBe(false);

      for (const blank of blankStrings) {
        expect(isWork({ ...khassidaWork, [field]: blank })).toBe(false);
      }
    }
  });

  it('should reject null or blank optional image URLs', () => {
    expect(isWork({ ...khassidaWork, imageUrl: null })).toBe(false);

    for (const blank of blankStrings) {
      expect(isWork({ ...khassidaWork, imageUrl: blank })).toBe(false);
    }
  });

  it('should never throw on arbitrary values', () => {
    for (const value of arbitraryValues) {
      expect(() => isWork(value)).not.toThrow();
    }
  });
});

describe('isRecitantType', () => {
  it('should accept individual and group', () => {
    expect(isRecitantType('individual')).toBe(true);
    expect(isRecitantType('group')).toBe(true);
  });

  it('should reject any other type', () => {
    for (const value of ['INDIVIDUAL', 'duo', '', null, 42, {}, []]) {
      expect(isRecitantType(value)).toBe(false);
    }
  });
});

describe('isRecitant', () => {
  it('should accept an individual reciter', () => {
    expect(isRecitant(individual)).toBe(true);
  });

  it('should accept a group reciter with an image', () => {
    expect(isRecitant(group)).toBe(true);
  });

  it('should reject an unknown reciter type', () => {
    expect(isRecitant({ ...individual, type: 'unknown' })).toBe(false);
  });

  it('should reject a missing, blank or mistyped required field', () => {
    for (const field of ['id', 'nom'] as const) {
      expect(isRecitant(withoutKey(asRecord(individual), field))).toBe(false);
      expect(isRecitant({ ...individual, [field]: null })).toBe(false);
      expect(isRecitant({ ...individual, [field]: 42 })).toBe(false);

      for (const blank of blankStrings) {
        expect(isRecitant({ ...individual, [field]: blank })).toBe(false);
      }
    }
  });

  it('should never throw on arbitrary values', () => {
    for (const value of arbitraryValues) {
      expect(() => isRecitant(value)).not.toThrow();
    }
  });
});

describe('isAudioRecording', () => {
  it('should accept a valid recording', () => {
    expect(isAudioRecording(recording)).toBe(true);
  });

  it('should accept a minimal recording without optional fields', () => {
    expect(
      isAudioRecording({
        id: 'rec-2',
        library: 'taissir',
        workId: 'work-t',
        audioUrl: 'https://example.com/rec-2.mp3',
        recitantId: group.id,
      }),
    ).toBe(true);
  });

  it('should reject the Prêches library', () => {
    expect(isAudioRecording({ ...recording, library: 'preches' })).toBe(false);
  });

  it('should reject a missing or blank work reference', () => {
    expect(isAudioRecording(withoutKey(asRecord(recording), 'workId'))).toBe(false);

    for (const workId of [null, '', '   ', 42, {}, []]) {
      expect(isAudioRecording({ ...recording, workId })).toBe(false);
    }
  });

  it('should reject a missing or blank reciter reference', () => {
    expect(isAudioRecording(withoutKey(asRecord(recording), 'recitantId'))).toBe(false);

    for (const recitantId of [null, '', '   ', 42, {}, []]) {
      expect(isAudioRecording({ ...recording, recitantId })).toBe(false);
    }
  });

  it('should reject a missing, blank or mistyped required field', () => {
    for (const field of ['id', 'audioUrl'] as const) {
      expect(isAudioRecording(withoutKey(asRecord(recording), field))).toBe(false);
      expect(isAudioRecording({ ...recording, [field]: null })).toBe(false);
      expect(isAudioRecording({ ...recording, [field]: 42 })).toBe(false);

      for (const blank of blankStrings) {
        expect(isAudioRecording({ ...recording, [field]: blank })).toBe(false);
      }
    }
  });

  it('should never throw on arbitrary values', () => {
    for (const value of arbitraryValues) {
      expect(() => isAudioRecording(value)).not.toThrow();
    }
  });
});

describe('isRecordingOfWork', () => {
  it('should accept a recording that references the work', () => {
    expect(isRecordingOfWork(recording, khassidaWork)).toBe(true);
  });

  it('should reject a work id mismatch', () => {
    expect(isRecordingOfWork({ ...recording, workId: 'other-work' }, khassidaWork)).toBe(false);
  });

  it('should reject a cross-library reference even with the same work id', () => {
    expect(isRecordingOfWork({ ...recording, library: 'taissir' }, khassidaWork)).toBe(false);
    expect(
      isRecordingOfWork(
        { ...recording, workId: taissirWork.id, library: 'khassidas' },
        taissirWork,
      ),
    ).toBe(false);
  });
});

describe('isRecordingOfRecitant', () => {
  it('should accept a recording that references the reciter', () => {
    expect(isRecordingOfRecitant(recording, individual)).toBe(true);
  });

  it('should reject a reciter mismatch', () => {
    expect(isRecordingOfRecitant(recording, group)).toBe(false);
    expect(isRecordingOfRecitant({ ...recording, recitantId: 'unknown' }, individual)).toBe(false);
  });
});
