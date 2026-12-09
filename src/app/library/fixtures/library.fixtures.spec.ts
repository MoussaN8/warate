import { AudioRecording } from '../../model/audio-recording.model';
import {
  isAudioRecording,
  isRecitant,
  isRecordingOfRecitant,
  isRecordingOfWork,
  isWork,
} from '../../model/library-content.validators';
import { Recitant } from '../../model/recitant.model';
import { Work } from '../../model/work.model';
import { KHASSIDA_RECORDINGS, KHASSIDA_WORKS } from './khassidas.fixtures';
import { DEMO_RECITANTS } from './recitants.fixtures';
import { TAISSIR_RECORDINGS, TAISSIR_WORKS } from './taissir.fixtures';

function findRecitant(id: string): Recitant | undefined {
  return DEMO_RECITANTS.find((recitant) => recitant.id === id);
}

/** Vérifie que chaque récitation référence une œuvre et un récitant réels. */
function expectCoherentRecordings(
  works: readonly Work[],
  recordings: readonly AudioRecording[],
): void {
  for (const recording of recordings) {
    const work = works.find((candidate) => candidate.id === recording.workId);

    expect(work).toBeDefined();
    expect(recording.library).toBe(work?.library);
    expect(isRecordingOfWork(recording, work as Work)).toBe(true);

    const recitant = findRecitant(recording.recitantId);
    expect(recitant).toBeDefined();
    expect(isRecordingOfRecitant(recording, recitant as Recitant)).toBe(true);
  }
}

function countRecordingsByWork(recordings: readonly AudioRecording[]): Map<string, number> {
  const counts = new Map<string, number>();

  for (const recording of recordings) {
    counts.set(recording.workId, (counts.get(recording.workId) ?? 0) + 1);
  }

  return counts;
}

describe('fixtures Khassidas', () => {
  it('should contain only valid Khassida works', () => {
    expect(KHASSIDA_WORKS.length).toBeGreaterThanOrEqual(2);

    for (const work of KHASSIDA_WORKS) {
      expect(isWork(work)).toBe(true);
      expect(work.library).toBe('khassidas');
    }
  });

  it('should contain at least two authors and several works by the same author', () => {
    const authors = new Set(KHASSIDA_WORKS.map((work) => work.auteur));

    expect(authors.size).toBeGreaterThanOrEqual(2);

    const hasProlificAuthor = [...authors].some(
      (author) => KHASSIDA_WORKS.filter((work) => work.auteur === author).length >= 2,
    );
    expect(hasProlificAuthor).toBe(true);
  });

  it('should contain a work with several recordings and a work without any', () => {
    const counts = countRecordingsByWork(KHASSIDA_RECORDINGS);
    const recordedWorkIds = new Set(KHASSIDA_RECORDINGS.map((recording) => recording.workId));

    expect([...counts.values()].some((count) => count >= 2)).toBe(true);
    expect(KHASSIDA_WORKS.some((work) => !recordedWorkIds.has(work.id))).toBe(true);
  });

  it('should contain a group recitation', () => {
    const hasGroupRecording = KHASSIDA_RECORDINGS.some(
      (recording) => findRecitant(recording.recitantId)?.type === 'group',
    );

    expect(hasGroupRecording).toBe(true);
  });

  it('should reference existing works and recitants coherently', () => {
    expectCoherentRecordings(KHASSIDA_WORKS, KHASSIDA_RECORDINGS);
  });
});

describe('fixtures Taissir', () => {
  it('should contain only valid Taissir works', () => {
    expect(TAISSIR_WORKS.length).toBeGreaterThanOrEqual(2);

    for (const work of TAISSIR_WORKS) {
      expect(isWork(work)).toBe(true);
      expect(work.library).toBe('taissir');
    }
  });

  it('should contain a work with several recordings and a work without any', () => {
    const counts = countRecordingsByWork(TAISSIR_RECORDINGS);
    const recordedWorkIds = new Set(TAISSIR_RECORDINGS.map((recording) => recording.workId));

    expect([...counts.values()].some((count) => count >= 2)).toBe(true);
    expect(TAISSIR_WORKS.some((work) => !recordedWorkIds.has(work.id))).toBe(true);
  });

  it('should contain several individual reciters and at least one group', () => {
    const types = TAISSIR_RECORDINGS.map((recording) => findRecitant(recording.recitantId)?.type);
    const individualIds = new Set(
      TAISSIR_RECORDINGS.filter(
        (recording) => findRecitant(recording.recitantId)?.type === 'individual',
      ).map((recording) => recording.recitantId),
    );

    expect(individualIds.size).toBeGreaterThanOrEqual(2);
    expect(types).toContain('group');
  });

  it('should reference existing works and recitants coherently', () => {
    expectCoherentRecordings(TAISSIR_WORKS, TAISSIR_RECORDINGS);
  });
});

describe('fixtures recitants', () => {
  it('should contain only valid recitants with unique ids', () => {
    expect(DEMO_RECITANTS.length).toBeGreaterThan(0);

    const ids = new Set<string>();

    for (const recitant of DEMO_RECITANTS) {
      expect(isRecitant(recitant)).toBe(true);
      expect(ids.has(recitant.id)).toBe(false);
      ids.add(recitant.id);
    }
  });

  it('should expose both individual and group reciters', () => {
    expect(DEMO_RECITANTS.some((recitant) => recitant.type === 'individual')).toBe(true);
    expect(DEMO_RECITANTS.some((recitant) => recitant.type === 'group')).toBe(true);
  });
});

describe('fixtures global consistency', () => {
  it('should keep Khassidas and Taissir identifiers separate', () => {
    const khassidaWorkIds = new Set(KHASSIDA_WORKS.map((work) => work.id));
    const taissirWorkIds = new Set(TAISSIR_WORKS.map((work) => work.id));
    const khassidaRecordingIds = new Set(KHASSIDA_RECORDINGS.map((recording) => recording.id));
    const taissirRecordingIds = new Set(TAISSIR_RECORDINGS.map((recording) => recording.id));

    expect([...khassidaWorkIds].some((id) => taissirWorkIds.has(id))).toBe(false);
    expect([...khassidaRecordingIds].some((id) => taissirRecordingIds.has(id))).toBe(false);
  });

  it('should contain only valid recordings with unique ids inside each library', () => {
    for (const recordings of [KHASSIDA_RECORDINGS, TAISSIR_RECORDINGS]) {
      const ids = new Set<string>();

      for (const recording of recordings) {
        expect(isAudioRecording(recording)).toBe(true);
        expect(ids.has(recording.id)).toBe(false);
        ids.add(recording.id);
      }
    }
  });
});
