import { TestBed } from '@angular/core/testing';

import { AudioRecording } from '../model/audio-recording.model';
import { Recitant } from '../model/recitant.model';
import { Work } from '../model/work.model';
import {
  KHASSIDA_AUTHOR_BAMBA,
  KHASSIDA_RECORDINGS,
  KHASSIDA_WORK_MATIN_ID,
  KHASSIDA_WORK_SANS_RECITATION_ID,
  KHASSIDA_WORKS,
} from './fixtures/khassidas.fixtures';
import {
  DEMO_RECITANTS,
  RECITANT_AHMADOU_ID,
  RECITANT_GROUPE_DAHIRA_ID,
} from './fixtures/recitants.fixtures';
import {
  TAISSIR_WORK_FATIHA_ID,
  TAISSIR_WORK_SANS_RECITATION_ID,
  TAISSIR_WORKS,
} from './fixtures/taissir.fixtures';
import { LibraryDataSource } from './library-data-source';
import { LIBRARY_DATA_SOURCE } from './library-data-source.token';
import { LocalLibraryDataSource } from './local-library-data-source';

describe('LocalLibraryDataSource', () => {
  let source: LocalLibraryDataSource;

  beforeEach(() => {
    source = new LocalLibraryDataSource();
  });

  it('should satisfy the LibraryDataSource contract', () => {
    const contract: LibraryDataSource = source;

    expect(contract).toBeInstanceOf(LocalLibraryDataSource);
  });

  describe('getWorks', () => {
    it('should return all works of the requested library', async () => {
      const khassidas = await source.getWorks('khassidas');
      const taissir = await source.getWorks('taissir');

      expect(khassidas.map((work) => work.id)).toEqual(KHASSIDA_WORKS.map((work) => work.id));
      expect(khassidas.every((work) => work.library === 'khassidas')).toBe(true);
      expect(taissir.map((work) => work.id)).toEqual(TAISSIR_WORKS.map((work) => work.id));
      expect(taissir.every((work) => work.library === 'taissir')).toBe(true);
    });

    it('should never mix Khassidas and Taissir', async () => {
      const khassidas = await source.getWorks('khassidas');
      const taissir = await source.getWorks('taissir');
      const khassidaIds = new Set(khassidas.map((work) => work.id));

      expect(taissir.some((work) => khassidaIds.has(work.id))).toBe(false);
      expect(khassidas.some((work) => work.library !== 'khassidas')).toBe(false);
      expect(taissir.some((work) => work.library !== 'taissir')).toBe(false);
    });
  });

  describe('getRecordings', () => {
    it('should return every recording of the work', async () => {
      const recordings = await source.getRecordings('khassidas', KHASSIDA_WORK_MATIN_ID);

      expect(recordings).toHaveLength(2);
      expect(recordings.every((recording) => recording.workId === KHASSIDA_WORK_MATIN_ID)).toBe(
        true,
      );
      expect(recordings.every((recording) => recording.library === 'khassidas')).toBe(true);
    });

    it('should return an empty list for a work without recording', async () => {
      expect(await source.getRecordings('khassidas', KHASSIDA_WORK_SANS_RECITATION_ID)).toEqual([]);
      expect(await source.getRecordings('taissir', TAISSIR_WORK_SANS_RECITATION_ID)).toEqual([]);
    });

    it('should not return recordings from another library', async () => {
      expect(await source.getRecordings('taissir', KHASSIDA_WORK_MATIN_ID)).toEqual([]);
      expect(await source.getRecordings('khassidas', TAISSIR_WORK_FATIHA_ID)).toEqual([]);
    });
  });

  describe('getWorksByAuthor', () => {
    it('should group several works by the same author', async () => {
      const works = await source.getWorksByAuthor('khassidas', KHASSIDA_AUTHOR_BAMBA);

      expect(works).toHaveLength(2);
      expect(
        works.every(
          (work) => work.auteur === KHASSIDA_AUTHOR_BAMBA && work.library === 'khassidas',
        ),
      ).toBe(true);
    });

    it('should return an empty list for an unknown author', async () => {
      expect(await source.getWorksByAuthor('khassidas', 'Auteur inconnu')).toEqual([]);
    });

    it('should not cross libraries', async () => {
      expect(await source.getWorksByAuthor('taissir', KHASSIDA_AUTHOR_BAMBA)).toEqual([]);
    });
  });

  describe('getRecordingsByRecitant', () => {
    it('should group recordings by an individual reciter', async () => {
      const recordings = await source.getRecordingsByRecitant('khassidas', RECITANT_AHMADOU_ID);

      expect(recordings.length).toBeGreaterThanOrEqual(2);
      expect(
        recordings.every(
          (recording) =>
            recording.recitantId === RECITANT_AHMADOU_ID && recording.library === 'khassidas',
        ),
      ).toBe(true);
    });

    it('should group recordings by a group reciter in each library', async () => {
      const khassidas = await source.getRecordingsByRecitant(
        'khassidas',
        RECITANT_GROUPE_DAHIRA_ID,
      );
      const taissir = await source.getRecordingsByRecitant('taissir', RECITANT_GROUPE_DAHIRA_ID);

      expect(khassidas.length).toBeGreaterThanOrEqual(1);
      expect(taissir.length).toBeGreaterThanOrEqual(1);
    });

    it('should keep results scoped to the requested library', async () => {
      expect(await source.getRecordingsByRecitant('taissir', RECITANT_AHMADOU_ID)).toEqual([]);
    });
  });

  describe('getRecitants', () => {
    it('should return stable, unique reciters with both types', async () => {
      const recitants = await source.getRecitants();
      const ids = new Set(recitants.map((recitant) => recitant.id));

      expect(ids.size).toBe(recitants.length);
      expect(recitants.some((recitant) => recitant.type === 'individual')).toBe(true);
      expect(recitants.some((recitant) => recitant.type === 'group')).toBe(true);
      expect(recitants.some((recitant) => recitant.imageUrl === undefined)).toBe(true);
    });
  });

  describe('getWorkById', () => {
    it('should return the work of the requested library', async () => {
      const work = await source.getWorkById('khassidas', KHASSIDA_WORK_MATIN_ID);

      expect(work?.id).toBe(KHASSIDA_WORK_MATIN_ID);
      expect(work?.library).toBe('khassidas');
    });

    it('should return null for an unknown work or another library', async () => {
      expect(await source.getWorkById('khassidas', 'unknown')).toBeNull();
      expect(await source.getWorkById('taissir', KHASSIDA_WORK_MATIN_ID)).toBeNull();
    });
  });

  describe('defensive copies', () => {
    it('should return a fresh array and fresh objects on every call', async () => {
      const first = await source.getWorks('khassidas');
      const second = await source.getWorks('khassidas');

      expect(first).not.toBe(second);
      expect(first[0]).not.toBe(second[0]);
    });

    it('should let consumers mutate their copy without altering the source', async () => {
      const works = (await source.getWorks('khassidas')) as Work[];
      const recordings = (await source.getRecordings(
        'khassidas',
        KHASSIDA_WORK_MATIN_ID,
      )) as AudioRecording[];
      const recitants = (await source.getRecitants()) as Recitant[];

      works[0].titre = 'Titre modifié';
      works.push({ ...KHASSIDA_WORKS[0], id: 'temporary-work' });
      recordings[0].libelle = 'Libellé modifié';
      recordings.push({ ...recordings[0], id: 'temporary-recording' });
      recitants[0].nom = 'Nom modifié';
      recitants.push({ ...recitants[0], id: 'temporary-reciter' });

      const reloadedWorks = await source.getWorks('khassidas');
      const reloadedRecordings = await source.getRecordings('khassidas', KHASSIDA_WORK_MATIN_ID);
      const reloadedRecitants = await source.getRecitants();

      expect(reloadedWorks).toHaveLength(KHASSIDA_WORKS.length);
      expect(reloadedWorks[0].titre).toBe(KHASSIDA_WORKS[0].titre);
      expect(reloadedRecordings).toHaveLength(2);
      expect(reloadedRecordings[0].libelle).toBe(KHASSIDA_RECORDINGS[0].libelle);
      expect(reloadedRecitants).toHaveLength(DEMO_RECITANTS.length);
      expect(reloadedRecitants[0].nom).toBe(DEMO_RECITANTS[0].nom);
    });
  });

  it('should be provided through the LIBRARY_DATA_SOURCE token', async () => {
    await TestBed.configureTestingModule({}).compileComponents();

    expect(TestBed.inject(LIBRARY_DATA_SOURCE)).toBeInstanceOf(LocalLibraryDataSource);
  });
});
