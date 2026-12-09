import {
  KHASSIDA_AUTHOR_BAMBA,
  KHASSIDA_RECORDINGS,
  KHASSIDA_WORK_FOI_ID,
  KHASSIDA_WORK_MATIN_ID,
  KHASSIDA_WORK_SOIR_ID,
  KHASSIDA_WORKS,
} from '../../library/fixtures/khassidas.fixtures';
import {
  DEMO_RECITANTS,
  RECITANT_AHMADOU_ID,
  RECITANT_FATOU_ID,
  RECITANT_GROUPE_DAHIRA_ID,
  RECITANT_GROUPE_KHASSIDA_ID,
} from '../../library/fixtures/recitants.fixtures';
import {
  TAISSIR_AUTHOR_SY,
  TAISSIR_RECORDINGS,
  TAISSIR_WORK_BAQARA_ID,
  TAISSIR_WORK_FATIHA_ID,
  TAISSIR_WORKS,
} from '../../library/fixtures/taissir.fixtures';
import { AudioRecording } from '../../model/audio-recording.model';
import { audioTrackKey } from '../../model/audio-track.model';
import { Preche } from '../../model/preche.model';
import { Recitant } from '../../model/recitant.model';
import { Work } from '../../model/work.model';
import { toStoredTrackFromPreche } from '../../storage/stored-track.mapper';
import { isStoredTrack } from '../../storage/stored-track.validators';
import {
  buildLibraryTrack,
  LibraryTrackProjection,
  LibraryTrackResult,
  resolveLibraryTrack,
  toStoredTrack,
} from './library.adapter';
import { toAudioTrack as toPrecheAudioTrack } from './preche.adapter';

const KHASSIDA_MATIN_STUDIO = 'khassida-rec-matin-studio';
const KHASSIDA_MATIN_CHORALE = 'khassida-rec-matin-chorale';
const KHASSIDA_FOI = 'khassida-rec-foi';
const TAISSIR_FATIHA_1 = 'taissir-rec-fatiha-1';
const TAISSIR_BAQARA = 'taissir-rec-baqara';

function recordingOf(recordings: readonly AudioRecording[], id: string): AudioRecording {
  const recording = recordings.find((candidate) => candidate.id === id);
  if (recording === undefined) throw new Error(`Récitation introuvable : ${id}`);
  return recording;
}

function workOf(works: readonly Work[], id: string): Work {
  const work = works.find((candidate) => candidate.id === id);
  if (work === undefined) throw new Error(`Œuvre introuvable : ${id}`);
  return work;
}

function recitantOf(id: string): Recitant {
  const recitant = DEMO_RECITANTS.find((candidate) => candidate.id === id);
  if (recitant === undefined) throw new Error(`Récitant introuvable : ${id}`);
  return recitant;
}

function projectionOf(result: LibraryTrackResult): LibraryTrackProjection {
  if (result.status === 'rejected') throw new Error(`Adaptation rejetée : ${result.reason}`);
  return result.projection;
}

describe('buildLibraryTrack', () => {
  it('should convert a Khassida recording into a complete AudioTrack', () => {
    const recording = recordingOf(KHASSIDA_RECORDINGS, KHASSIDA_MATIN_STUDIO);
    const work = workOf(KHASSIDA_WORKS, KHASSIDA_WORK_MATIN_ID);
    const recitant = recitantOf(RECITANT_AHMADOU_ID);

    const { track, display } = projectionOf(buildLibraryTrack(recording, work, recitant));

    expect(track.id).toBe(recording.id);
    expect(track.library).toBe('khassidas');
    expect(track.workId).toBe(work.id);
    expect(track.audioUrl).toBe(recording.audioUrl);
    expect(track.titre).toBe(work.titre);
    expect(track.interprete).toBe(recitant.nom);
    expect(track.imageUrl).toBe(recording.imageUrl);

    expect(display).toEqual({
      author: work.auteur,
      duration: recording.duree,
      category: work.categorie,
      recordingLabel: recording.libelle,
    });
  });

  it('should convert a Taissir recording into a complete AudioTrack', () => {
    const recording = recordingOf(TAISSIR_RECORDINGS, TAISSIR_FATIHA_1);
    const work = workOf(TAISSIR_WORKS, TAISSIR_WORK_FATIHA_ID);
    const recitant = recitantOf(RECITANT_FATOU_ID);

    const { track, display } = projectionOf(buildLibraryTrack(recording, work, recitant));

    expect(track.library).toBe('taissir');
    expect(track.titre).toBe(work.titre);
    expect(track.interprete).toBe(recitant.nom);
    expect(display.author).toBe(TAISSIR_AUTHOR_SY);
    expect(display.category).toBe('Tafsir');
  });

  it('should never use the work author as the performer', () => {
    const recording = recordingOf(KHASSIDA_RECORDINGS, KHASSIDA_MATIN_STUDIO);
    const work = workOf(KHASSIDA_WORKS, KHASSIDA_WORK_MATIN_ID);
    const recitant = recitantOf(RECITANT_AHMADOU_ID);

    const { track, display } = projectionOf(buildLibraryTrack(recording, work, recitant));

    expect(track.interprete).toBe(recitant.nom);
    expect(track.interprete).not.toBe(work.auteur);
    expect(display.author).toBe(work.auteur);
    expect(track.interprete).not.toBe(display.author);
  });

  it('should map an individual reciter', () => {
    const recording = recordingOf(KHASSIDA_RECORDINGS, KHASSIDA_MATIN_STUDIO);
    const work = workOf(KHASSIDA_WORKS, KHASSIDA_WORK_MATIN_ID);
    const recitant = recitantOf(RECITANT_AHMADOU_ID);

    expect(recitant.type).toBe('individual');
    expect(projectionOf(buildLibraryTrack(recording, work, recitant)).track.interprete).toBe(
      'Ahmadou Ndiaye',
    );
  });

  it('should map a group reciter', () => {
    const recording = recordingOf(KHASSIDA_RECORDINGS, KHASSIDA_MATIN_CHORALE);
    const work = workOf(KHASSIDA_WORKS, KHASSIDA_WORK_MATIN_ID);
    const recitant = recitantOf(RECITANT_GROUPE_DAHIRA_ID);

    const { track, display } = projectionOf(buildLibraryTrack(recording, work, recitant));

    expect(recitant.type).toBe('group');
    expect(track.interprete).toBe('Dahira des étudiants');
    expect(display.recordingLabel).toBe('Version chorale');
  });

  it('should prefer the recording image over the work image', () => {
    const recording = recordingOf(KHASSIDA_RECORDINGS, KHASSIDA_MATIN_STUDIO);
    const work = workOf(KHASSIDA_WORKS, KHASSIDA_WORK_MATIN_ID);
    const recitant = recitantOf(RECITANT_AHMADOU_ID);

    expect(recording.imageUrl).toBeDefined();
    expect(work.imageUrl).toBeDefined();
    expect(recording.imageUrl).not.toBe(work.imageUrl);

    const { track } = projectionOf(buildLibraryTrack(recording, work, recitant));

    expect(track.imageUrl).toBe(recording.imageUrl);
    expect(track.imageUrl).not.toBe(work.imageUrl);
  });

  it('should fall back to the work image when the recording has none', () => {
    const recording = recordingOf(KHASSIDA_RECORDINGS, KHASSIDA_MATIN_CHORALE);
    const work = workOf(KHASSIDA_WORKS, KHASSIDA_WORK_MATIN_ID);
    const recitant = recitantOf(RECITANT_GROUPE_DAHIRA_ID);

    expect(recording.imageUrl).toBeUndefined();
    expect(work.imageUrl).toBeDefined();

    const { track } = projectionOf(buildLibraryTrack(recording, work, recitant));

    expect(track.imageUrl).toBe(work.imageUrl);
  });

  it('should leave the optional image absent when neither image exists', () => {
    const khassidaRecording = recordingOf(KHASSIDA_RECORDINGS, KHASSIDA_FOI);
    const khassidaWork = workOf(KHASSIDA_WORKS, KHASSIDA_WORK_FOI_ID);
    const khassidaTrack = projectionOf(
      buildLibraryTrack(khassidaRecording, khassidaWork, recitantOf(RECITANT_GROUPE_KHASSIDA_ID)),
    ).track;

    const taissirRecording = recordingOf(TAISSIR_RECORDINGS, TAISSIR_BAQARA);
    const taissirWork = workOf(TAISSIR_WORKS, TAISSIR_WORK_BAQARA_ID);
    const taissirTrack = projectionOf(
      buildLibraryTrack(taissirRecording, taissirWork, recitantOf(RECITANT_GROUPE_DAHIRA_ID)),
    ).track;

    expect(khassidaTrack.imageUrl).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(khassidaTrack, 'imageUrl')).toBe(false);
    expect(taissirTrack.imageUrl).toBeUndefined();
  });

  it('should reject a library mismatch between the work and the recording', () => {
    const recording = recordingOf(KHASSIDA_RECORDINGS, KHASSIDA_MATIN_STUDIO);
    const work = workOf(KHASSIDA_WORKS, KHASSIDA_WORK_MATIN_ID);
    const recitant = recitantOf(RECITANT_AHMADOU_ID);

    const result = buildLibraryTrack({ ...recording, library: 'taissir' }, work, recitant);

    expect(result).toEqual({ status: 'rejected', reason: 'library-mismatch' });
  });

  it('should reject a recording that does not reference the given work', () => {
    const recording = recordingOf(KHASSIDA_RECORDINGS, KHASSIDA_MATIN_STUDIO);
    const work = workOf(KHASSIDA_WORKS, KHASSIDA_WORK_MATIN_ID);
    const recitant = recitantOf(RECITANT_AHMADOU_ID);

    const result = buildLibraryTrack(
      { ...recording, workId: KHASSIDA_WORK_SOIR_ID },
      work,
      recitant,
    );

    expect(result).toEqual({ status: 'rejected', reason: 'work-id-mismatch' });
  });

  it('should reject a recording that does not reference the given reciter', () => {
    const recording = recordingOf(KHASSIDA_RECORDINGS, KHASSIDA_MATIN_STUDIO);
    const work = workOf(KHASSIDA_WORKS, KHASSIDA_WORK_MATIN_ID);
    const recitant = recitantOf(RECITANT_FATOU_ID);

    const result = buildLibraryTrack(recording, work, recitant);

    expect(result).toEqual({ status: 'rejected', reason: 'recitant-mismatch' });
  });

  it('should not mutate its inputs', () => {
    const recording = recordingOf(KHASSIDA_RECORDINGS, KHASSIDA_MATIN_STUDIO);
    const work = workOf(KHASSIDA_WORKS, KHASSIDA_WORK_MATIN_ID);
    const recitant = recitantOf(RECITANT_AHMADOU_ID);

    const recordingSnapshot = { ...recording };
    const workSnapshot = { ...work };
    const recitantSnapshot = { ...recitant };

    const { track } = projectionOf(buildLibraryTrack(recording, work, recitant));

    expect(recording).toEqual(recordingSnapshot);
    expect(work).toEqual(workSnapshot);
    expect(recitant).toEqual(recitantSnapshot);
    expect(track).not.toBe(recording);
  });
});

describe('resolveLibraryTrack', () => {
  it('should resolve the work and the reciter from their collections', () => {
    const recording = recordingOf(TAISSIR_RECORDINGS, TAISSIR_FATIHA_1);

    const { track } = projectionOf(resolveLibraryTrack(recording, TAISSIR_WORKS, DEMO_RECITANTS));

    expect(track.titre).toBe(workOf(TAISSIR_WORKS, TAISSIR_WORK_FATIHA_ID).titre);
    expect(track.interprete).toBe(recitantOf(RECITANT_FATOU_ID).nom);
  });

  it('should reject a recording whose work is not found', () => {
    const recording = recordingOf(KHASSIDA_RECORDINGS, KHASSIDA_MATIN_STUDIO);

    expect(resolveLibraryTrack(recording, [], DEMO_RECITANTS)).toEqual({
      status: 'rejected',
      reason: 'work-not-found',
    });
    expect(
      resolveLibraryTrack({ ...recording, workId: 'unknown-work' }, KHASSIDA_WORKS, DEMO_RECITANTS),
    ).toEqual({ status: 'rejected', reason: 'work-not-found' });
  });

  it('should reject a recording whose reciter is not found', () => {
    const recording = recordingOf(KHASSIDA_RECORDINGS, KHASSIDA_MATIN_STUDIO);

    expect(resolveLibraryTrack(recording, KHASSIDA_WORKS, [])).toEqual({
      status: 'rejected',
      reason: 'recitant-not-found',
    });
  });

  it('should reject a cross-library resolution even with an existing id', () => {
    const recording = recordingOf(KHASSIDA_RECORDINGS, KHASSIDA_MATIN_STUDIO);

    expect(
      resolveLibraryTrack({ ...recording, library: 'taissir' }, KHASSIDA_WORKS, DEMO_RECITANTS),
    ).toEqual({ status: 'rejected', reason: 'library-mismatch' });
  });
});

describe('toStoredTrack', () => {
  it('should produce a StoredTrack compatible with the storage validators', () => {
    const recording = recordingOf(KHASSIDA_RECORDINGS, KHASSIDA_MATIN_STUDIO);
    const work = workOf(KHASSIDA_WORKS, KHASSIDA_WORK_MATIN_ID);
    const recitant = recitantOf(RECITANT_AHMADOU_ID);

    const projection = projectionOf(buildLibraryTrack(recording, work, recitant));
    const stored = toStoredTrack(projection);

    expect(isStoredTrack(stored)).toBe(true);
    expect(stored.track).toBe(projection.track);
    expect(stored.display).toBe(projection.display);
    expect(stored.addedAt).toBeUndefined();
  });

  it('should keep audioTrackKey based on the library and the recording id', () => {
    const recording = recordingOf(KHASSIDA_RECORDINGS, KHASSIDA_MATIN_STUDIO);
    const work = workOf(KHASSIDA_WORKS, KHASSIDA_WORK_MATIN_ID);
    const recitant = recitantOf(RECITANT_AHMADOU_ID);

    const stored = toStoredTrack(projectionOf(buildLibraryTrack(recording, work, recitant)));

    expect(audioTrackKey(stored.track)).toBe(`khassidas:${KHASSIDA_MATIN_STUDIO}`);
  });

  it('should keep two recordings of the same work distinct', () => {
    const work = workOf(KHASSIDA_WORKS, KHASSIDA_WORK_MATIN_ID);

    const studio = projectionOf(
      buildLibraryTrack(
        recordingOf(KHASSIDA_RECORDINGS, KHASSIDA_MATIN_STUDIO),
        work,
        recitantOf(RECITANT_AHMADOU_ID),
      ),
    );
    const chorale = projectionOf(
      buildLibraryTrack(
        recordingOf(KHASSIDA_RECORDINGS, KHASSIDA_MATIN_CHORALE),
        work,
        recitantOf(RECITANT_GROUPE_DAHIRA_ID),
      ),
    );

    expect(studio.track.workId).toBe(chorale.track.workId);
    expect(audioTrackKey(studio.track)).not.toBe(audioTrackKey(chorale.track));
  });

  it('should keep the same recording id distinct across libraries', () => {
    const recording = recordingOf(KHASSIDA_RECORDINGS, KHASSIDA_MATIN_STUDIO);
    const khassidaWork = workOf(KHASSIDA_WORKS, KHASSIDA_WORK_MATIN_ID);
    const recitant = recitantOf(RECITANT_AHMADOU_ID);

    const khassida = projectionOf(
      buildLibraryTrack({ ...recording, id: 'shared-id' }, khassidaWork, recitant),
    );
    const taissir = projectionOf(
      buildLibraryTrack(
        { ...recording, id: 'shared-id', library: 'taissir' },
        { ...khassidaWork, library: 'taissir' },
        recitant,
      ),
    );

    expect(audioTrackKey(khassida.track)).toBe('khassidas:shared-id');
    expect(audioTrackKey(taissir.track)).toBe('taissir:shared-id');
    expect(audioTrackKey(khassida.track)).not.toBe(audioTrackKey(taissir.track));
  });
});

describe('Prêches regression', () => {
  const preche: Preche = {
    id: 'preche-1',
    audioUrl: 'https://example.com/preche-1.mp3',
    duree: '42:00',
    imageUrl: 'https://example.com/preche-1.jpg',
    oustaz: 'Oustaz A',
    theme: 'Tafsir',
    titre: 'Le prêche du matin',
  };

  it('should keep the existing Prêches projection unchanged', () => {
    const track = toPrecheAudioTrack(preche);

    expect(track).toEqual({
      id: 'preche-1',
      library: 'preches',
      audioUrl: 'https://example.com/preche-1.mp3',
      titre: 'Le prêche du matin',
      interprete: 'Oustaz A',
      imageUrl: 'https://example.com/preche-1.jpg',
    });
    expect(track.workId).toBeUndefined();
  });

  it('should keep the existing Prêches StoredTrack mapping unchanged', () => {
    const stored = toStoredTrackFromPreche(preche);

    expect(stored.track.library).toBe('preches');
    expect(stored.track.workId).toBeUndefined();
    expect(stored.display).toEqual({
      author: 'Oustaz A',
      duration: '42:00',
      category: 'Tafsir',
    });
    expect(audioTrackKey(stored.track)).toBe('preches:preche-1');
    expect(KHASSIDA_AUTHOR_BAMBA).not.toBe(preche.oustaz);
  });
});
