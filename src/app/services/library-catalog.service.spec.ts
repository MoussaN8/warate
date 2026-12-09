import { TestBed } from '@angular/core/testing';

import {
  KHASSIDA_AUTHOR_BAMBA,
  KHASSIDA_RECORDINGS,
  KHASSIDA_WORK_MATIN_ID,
  KHASSIDA_WORK_SANS_RECITATION_ID,
  KHASSIDA_WORKS,
} from '../library/fixtures/khassidas.fixtures';
import {
  DEMO_RECITANTS,
  RECITANT_AHMADOU_ID,
  RECITANT_FATOU_ID,
  RECITANT_GROUPE_DAHIRA_ID,
  RECITANT_GROUPE_KHASSIDA_ID,
  RECITANT_MOUSSA_ID,
} from '../library/fixtures/recitants.fixtures';
import {
  TAISSIR_RECORDINGS,
  TAISSIR_WORK_SANS_RECITATION_ID,
  TAISSIR_WORKS,
} from '../library/fixtures/taissir.fixtures';
import { LibraryDataSource } from '../library/library-data-source';
import { LIBRARY_DATA_SOURCE } from '../library/library-data-source.token';
import { LocalLibraryDataSource } from '../library/local-library-data-source';
import { AudioRecording } from '../model/audio-recording.model';
import { WorkLibrary } from '../model/audio-track.model';
import { LibraryCatalogService, LibraryWorkDetails } from './library-catalog.service';

const KHASSIDA_MATIN_STUDIO = 'khassida-rec-matin-studio';
const KHASSIDA_MATIN_CHORALE = 'khassida-rec-matin-chorale';
const KHASSIDA_MATIN_BROKEN = 'khassida-rec-matin-broken';

function recordingOf(recordings: readonly AudioRecording[], id: string): AudioRecording {
  const recording = recordings.find((candidate) => candidate.id === id);
  if (recording === undefined) throw new Error(`Récitation introuvable : ${id}`);
  return recording;
}

function found(details: LibraryWorkDetails): Extract<LibraryWorkDetails, { status: 'found' }> {
  if (details.status !== 'found') throw new Error('Œuvre introuvable');
  return details;
}

/** Source de test qui expose directement les fixtures, sans copie défensive. */
function fixtureSource(overrides: Partial<LibraryDataSource> = {}): LibraryDataSource {
  const worksOf = (library: WorkLibrary) =>
    library === 'khassidas' ? KHASSIDA_WORKS : TAISSIR_WORKS;
  const recordingsOf = (library: WorkLibrary) =>
    library === 'khassidas' ? KHASSIDA_RECORDINGS : TAISSIR_RECORDINGS;

  const base: LibraryDataSource = {
    getWorks: async (library) => worksOf(library),
    getRecordings: async (library, workId) =>
      recordingsOf(library).filter((recording) => recording.workId === workId),
    getWorksByAuthor: async (library, auteur) =>
      worksOf(library).filter((work) => work.auteur === auteur),
    getRecordingsByRecitant: async (library, recitantId) =>
      recordingsOf(library).filter((recording) => recording.recitantId === recitantId),
    getRecitants: async () => DEMO_RECITANTS,
    getWorkById: async (library, workId) =>
      worksOf(library).find((work) => work.id === workId) ?? null,
  };

  return { ...base, ...overrides };
}

/** Reconfigure le TestBed autour d'une source donnée. */
function serviceWith(source: LibraryDataSource): LibraryCatalogService {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [{ provide: LIBRARY_DATA_SOURCE, useValue: source }],
  });
  return TestBed.inject(LibraryCatalogService);
}

describe('LibraryCatalogService', () => {
  let service: LibraryCatalogService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(LibraryCatalogService);
  });

  it('should inject the local data source behind LIBRARY_DATA_SOURCE', () => {
    expect(TestBed.inject(LIBRARY_DATA_SOURCE)).toBeInstanceOf(LocalLibraryDataSource);
    expect(service).toBeInstanceOf(LibraryCatalogService);
  });

  it('should list Khassida works', async () => {
    const works = await service.getWorks('khassidas');

    expect(works.map((work) => work.id)).toEqual(KHASSIDA_WORKS.map((work) => work.id));
    expect(works.every((work) => work.library === 'khassidas')).toBe(true);
  });

  it('should list Taissir works', async () => {
    const works = await service.getWorks('taissir');

    expect(works.map((work) => work.id)).toEqual(TAISSIR_WORKS.map((work) => work.id));
    expect(works.every((work) => work.library === 'taissir')).toBe(true);
  });

  it('should never mix Khassidas and Taissir', async () => {
    const khassidas = await service.getWorks('khassidas');
    const taissir = await service.getWorks('taissir');
    const khassidaIds = new Set(khassidas.map((work) => work.id));

    expect(taissir.some((work) => khassidaIds.has(work.id))).toBe(false);
    expect(khassidas.some((work) => work.library !== 'khassidas')).toBe(false);
    expect(taissir.some((work) => work.library !== 'taissir')).toBe(false);
  });

  it('should list the recitants bound to the Khassidas library', async () => {
    const recitants = await service.getRecitants('khassidas');

    expect(recitants.map((recitant) => recitant.id)).toEqual([
      RECITANT_AHMADOU_ID,
      RECITANT_FATOU_ID,
      RECITANT_GROUPE_DAHIRA_ID,
      RECITANT_GROUPE_KHASSIDA_ID,
    ]);
    expect(recitants.some((recitant) => recitant.type === 'individual')).toBe(true);
    expect(recitants.some((recitant) => recitant.type === 'group')).toBe(true);
    expect(recitants.some((recitant) => recitant.id === RECITANT_MOUSSA_ID)).toBe(false);
  });

  it('should list the recitants bound to the Taissir library', async () => {
    const recitants = await service.getRecitants('taissir');

    expect(recitants.map((recitant) => recitant.id)).toEqual([
      RECITANT_FATOU_ID,
      RECITANT_MOUSSA_ID,
      RECITANT_GROUPE_DAHIRA_ID,
    ]);
    expect(recitants.some((recitant) => recitant.id === RECITANT_AHMADOU_ID)).toBe(false);
  });

  it('should propagate an error while listing the recitants of a library', async () => {
    const failing = serviceWith(
      fixtureSource({
        getRecitants: async () => {
          throw new Error('récitants indisponibles');
        },
      }),
    );

    await expect(failing.getRecitants('khassidas')).rejects.toThrow('récitants indisponibles');
  });

  it('should return every recording of a work with several recordings', async () => {
    const details = found(await service.getWorkDetails('khassidas', KHASSIDA_WORK_MATIN_ID));

    expect(details.work.id).toBe(KHASSIDA_WORK_MATIN_ID);
    expect(details.tracks).toHaveLength(2);
    expect(details.rejected).toEqual([]);
    expect(details.tracks.map((entry) => entry.track.id)).toEqual([
      KHASSIDA_MATIN_STUDIO,
      KHASSIDA_MATIN_CHORALE,
    ]);
    expect(details.tracks.every((entry) => entry.track.workId === KHASSIDA_WORK_MATIN_ID)).toBe(
      true,
    );
    expect(details.tracks[0]?.recitant.id).toBe(RECITANT_AHMADOU_ID);
    expect(details.tracks[0]?.recitant.type).toBe('individual');
  });

  it('should keep a work without recording consultable with an empty list', async () => {
    for (const [library, workId] of [
      ['khassidas', KHASSIDA_WORK_SANS_RECITATION_ID],
      ['taissir', TAISSIR_WORK_SANS_RECITATION_ID],
    ] as const) {
      const details = found(await service.getWorkDetails(library, workId));

      expect(details.work.id).toBe(workId);
      expect(details.tracks).toEqual([]);
      expect(details.rejected).toEqual([]);
    }
  });

  it('should report an unknown work explicitly', async () => {
    expect(await service.getWorkDetails('khassidas', 'unknown-work')).toEqual({
      status: 'not-found',
    });
    expect(await service.getWorkDetails('taissir', KHASSIDA_WORK_MATIN_ID)).toEqual({
      status: 'not-found',
    });
  });

  it('should convert a recording into a complete AudioTrack', async () => {
    const details = found(await service.getWorkDetails('khassidas', KHASSIDA_WORK_MATIN_ID));
    const recording = recordingOf(KHASSIDA_RECORDINGS, KHASSIDA_MATIN_STUDIO);
    const studio = details.tracks.find((entry) => entry.track.id === KHASSIDA_MATIN_STUDIO);

    expect(studio).toBeDefined();
    if (studio === undefined) throw new Error('Piste studio introuvable');

    expect(studio.track).toEqual({
      id: recording.id,
      library: 'khassidas',
      workId: KHASSIDA_WORK_MATIN_ID,
      audioUrl: recording.audioUrl,
      titre: details.work.titre,
      interprete: 'Ahmadou Ndiaye',
      imageUrl: recording.imageUrl,
    });
    expect(studio.display).toEqual({
      author: KHASSIDA_AUTHOR_BAMBA,
      duration: recording.duree,
      category: details.work.categorie,
      recordingLabel: recording.libelle,
    });
  });

  it('should keep the author and the performer distinct', async () => {
    const details = found(await service.getWorkDetails('khassidas', KHASSIDA_WORK_MATIN_ID));
    const studio = details.tracks.find((entry) => entry.track.id === KHASSIDA_MATIN_STUDIO);
    if (studio === undefined) throw new Error('Piste studio introuvable');

    expect(studio.track.interprete).toBe('Ahmadou Ndiaye');
    expect(studio.display.author).toBe(KHASSIDA_AUTHOR_BAMBA);
    expect(studio.track.interprete).not.toBe(studio.display.author);
  });

  it('should list works by author within the requested library', async () => {
    const works = await service.getWorksByAuthor('khassidas', KHASSIDA_AUTHOR_BAMBA);

    expect(works).toHaveLength(2);
    expect(
      works.every((work) => work.auteur === KHASSIDA_AUTHOR_BAMBA && work.library === 'khassidas'),
    ).toBe(true);
    expect(await service.getWorksByAuthor('taissir', KHASSIDA_AUTHOR_BAMBA)).toEqual([]);
  });

  it('should list recordings of an individual reciter', async () => {
    const result = await service.getRecordingsByRecitant('khassidas', RECITANT_AHMADOU_ID);

    expect(result.rejected).toEqual([]);
    expect(result.tracks.length).toBeGreaterThanOrEqual(2);
    expect(result.tracks.every((entry) => entry.track.interprete === 'Ahmadou Ndiaye')).toBe(true);
    expect(result.tracks.every((entry) => entry.track.library === 'khassidas')).toBe(true);
  });

  it('should list recordings of a group in each library', async () => {
    const khassidas = await service.getRecordingsByRecitant('khassidas', RECITANT_GROUPE_DAHIRA_ID);
    const taissir = await service.getRecordingsByRecitant('taissir', RECITANT_GROUPE_DAHIRA_ID);

    expect(khassidas.tracks.length).toBeGreaterThanOrEqual(1);
    expect(taissir.tracks.length).toBeGreaterThanOrEqual(1);
    expect(
      [...khassidas.tracks, ...taissir.tracks].every(
        (entry) => entry.track.interprete === 'Dahira des étudiants',
      ),
    ).toBe(true);
  });

  it('should reject an incoherent recording and keep the valid ones', async () => {
    const work = KHASSIDA_WORKS.find((candidate) => candidate.id === KHASSIDA_WORK_MATIN_ID);
    const studio = recordingOf(KHASSIDA_RECORDINGS, KHASSIDA_MATIN_STUDIO);
    const chorale = recordingOf(KHASSIDA_RECORDINGS, KHASSIDA_MATIN_CHORALE);
    if (work === undefined) throw new Error('Œuvre introuvable');

    const broken: AudioRecording = {
      ...studio,
      id: KHASSIDA_MATIN_BROKEN,
      recitantId: 'missing-recitant',
    };

    const customService = serviceWith(
      fixtureSource({
        getWorkById: async (library, workId) =>
          library === 'khassidas' && workId === work.id ? work : null,
        getRecordings: async () => [studio, broken, chorale],
      }),
    );

    const details = found(await customService.getWorkDetails('khassidas', KHASSIDA_WORK_MATIN_ID));

    expect(details.tracks.map((entry) => entry.track.id)).toEqual([
      KHASSIDA_MATIN_STUDIO,
      KHASSIDA_MATIN_CHORALE,
    ]);
    expect(details.rejected).toHaveLength(1);
    expect(details.rejected[0].recording.id).toBe(KHASSIDA_MATIN_BROKEN);
    expect(details.rejected[0].reason).toBe('recitant-not-found');
  });

  it('should propagate a technical error from the data source', async () => {
    const failing = serviceWith(
      fixtureSource({
        getWorks: async () => {
          throw new Error('source indisponible');
        },
      }),
    );

    await expect(failing.getWorks('khassidas')).rejects.toThrow('source indisponible');
  });

  it('should propagate a technical error while loading work details', async () => {
    const failing = serviceWith(
      fixtureSource({
        getRecordings: async () => {
          throw new Error('lecture impossible');
        },
      }),
    );

    await expect(failing.getWorkDetails('khassidas', KHASSIDA_WORK_MATIN_ID)).rejects.toThrow(
      'lecture impossible',
    );
  });

  it('should not mutate the source data', async () => {
    const snapshot = JSON.stringify({
      works: KHASSIDA_WORKS,
      recordings: KHASSIDA_RECORDINGS,
      recitants: DEMO_RECITANTS,
    });
    const customService = serviceWith(fixtureSource());

    const details = found(await customService.getWorkDetails('khassidas', KHASSIDA_WORK_MATIN_ID));
    await customService.getWorks('khassidas');
    await customService.getRecordingsByRecitant('khassidas', RECITANT_AHMADOU_ID);

    expect(
      JSON.stringify({
        works: KHASSIDA_WORKS,
        recordings: KHASSIDA_RECORDINGS,
        recitants: DEMO_RECITANTS,
      }),
    ).toBe(snapshot);

    details.tracks[0].track.titre = 'Titre altéré par le consommateur';

    expect(KHASSIDA_WORKS.some((work) => work.titre === 'Titre altéré par le consommateur')).toBe(
      false,
    );
  });
});
