import { inject, Injectable } from '@angular/core';

import { LibraryTrackProjection, buildLibraryTrack } from '../audio/adapters/library.adapter';
import { WorkLibrary } from '../model/audio-track.model';
import { LibraryAudioRecord } from '../model/library-audio.model';
import { Recitant } from '../model/recitant.model';
import { Work } from '../model/work.model';
import { LIBRARY_DATA_SOURCE } from '../library/library-data-source.token';
import { recitantIdFor, workIdFor } from '../library/library-slug';

export interface LibraryWorkTrack extends LibraryTrackProjection {
  recitant: Recitant;
  record: LibraryAudioRecord;
}

export interface LibraryTracks {
  tracks: readonly LibraryWorkTrack[];
  rejected: readonly LibraryAudioRecord[];
}

export type RejectedLibraryRecording = LibraryAudioRecord;

export type LibraryWorkDetails =
  | {
      status: 'found';
      work: Work;
      tracks: readonly LibraryWorkTrack[];
      rejected: readonly LibraryAudioRecord[];
    }
  | { status: 'not-found' };

@Injectable({
  providedIn: 'root',
})
export class LibraryCatalogService {
  private readonly dataSource = inject(LIBRARY_DATA_SOURCE);

  async getWorks(library: WorkLibrary): Promise<readonly Work[]> {
    const records = await this.dataSource.getRecordings(library);
    const map = new Map<string, Work>();
    for (const record of records) {
      const id = workIdFor(library, record.titre);
      if (!map.has(id)) {
        map.set(id, {
          id,
          library,
          titre: record.titre,
          categorie: record.category === 'khassida' ? 'Khassida' : 'Taissir',
          imageUrl: record.cover,
        });
      }
    }
    return [...map.values()];
  }

  async getRecitants(library: WorkLibrary): Promise<readonly Recitant[]> {
    const records = await this.dataSource.getRecordings(library);
    const map = new Map<string, Recitant>();
    for (const record of records) {
      const id = recitantIdFor(record.recitant);
      if (!map.has(id)) {
        map.set(id, { id, nom: record.recitant });
      }
    }
    return [...map.values()];
  }

  async getWorkDetails(library: WorkLibrary, workId: string): Promise<LibraryWorkDetails> {
    const records = await this.dataSource.getRecordings(library);
    const workRecords = records.filter((r) => workIdFor(library, r.titre) === workId);
    if (workRecords.length === 0) {
      return { status: 'not-found' };
    }
    const first = workRecords[0];
    const work: Work = {
      id: workId,
      library,
      titre: first.titre,
      categorie: first.category === 'khassida' ? 'Khassida' : 'Taissir',
      imageUrl: first.cover,
    };
    const { tracks, rejected } = this.adaptRecords(workRecords);
    return { status: 'found', work, tracks, rejected };
  }

  async getRecordingsByRecitant(library: WorkLibrary, recitantId: string): Promise<LibraryTracks> {
    const records = await this.dataSource.getRecordings(library);
    const matching = records.filter((r) => recitantIdFor(r.recitant) === recitantId);
    return this.adaptRecords(matching);
  }

  /** Tous les enregistrements d'une bibliothèque, adaptés en pistes. */
  async getAllTracks(library: WorkLibrary): Promise<LibraryTracks> {
    const records = await this.dataSource.getRecordings(library);
    return this.adaptRecords(records);
  }

  private adaptRecords(records: readonly LibraryAudioRecord[]): LibraryTracks {
    const tracks: LibraryWorkTrack[] = [];
    const rejected: LibraryAudioRecord[] = [];

    for (const record of records) {
      const result = buildLibraryTrack(record);
      if (result.status !== 'adapted') {
        rejected.push(record);
        continue;
      }
      tracks.push({
        ...result.projection,
        record,
        recitant: { id: recitantIdFor(record.recitant), nom: record.recitant },
      });
    }

    return { tracks, rejected };
  }
}
