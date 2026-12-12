import { Injectable } from '@angular/core';

import { WorkLibrary } from '../model/audio-track.model';
import { LibraryAudioRecord } from '../model/library-audio.model';
import type { LibraryDataSource } from './library-data-source';
import { KHASSIDA_RECORDINGS, KHASSIDA_WORKS } from './fixtures/khassidas.fixtures';
import { TAISSIR_RECORDINGS, TAISSIR_WORKS } from './fixtures/taissir.fixtures';
import { DEMO_RECITANTS } from './fixtures/recitants.fixtures';

function toCategory(library: WorkLibrary): 'khassida' | 'taissir' {
  return library === 'khassidas' ? 'khassida' : 'taissir';
}

function buildRecords(
  library: WorkLibrary,
  works: readonly { id: string; titre: string; imageUrl?: string }[],
  recordings: readonly {
    id: string;
    workId: string;
    audioUrl: string;
    recitantId: string;
    duree?: string;
    imageUrl?: string;
  }[],
): LibraryAudioRecord[] {
  const workById = new Map(works.map((w) => [w.id, w]));
  const recitantById = new Map(DEMO_RECITANTS.map((r) => [r.id, r]));
  const category = toCategory(library);

  return recordings.flatMap((rec) => {
    const work = workById.get(rec.workId);
    const recitant = recitantById.get(rec.recitantId);
    if (!work || !recitant) return [];
    return [
      {
        id: rec.id, // identifiant explicite et déterministe (fixture)
        audioUrl: rec.audioUrl,
        category,
        cover: rec.imageUrl ?? work.imageUrl ?? 'https://placehold.co/400x400?text=Audio',
        duree: rec.duree ?? '00:00',
        recitant: recitant.nom,
        titre: work.titre,
      },
    ];
  });
}

@Injectable({
  providedIn: 'root',
})
export class LocalLibraryDataSource implements LibraryDataSource {
  async getRecordings(library: WorkLibrary): Promise<readonly LibraryAudioRecord[]> {
    if (library === 'khassidas') {
      return buildRecords('khassidas', KHASSIDA_WORKS, KHASSIDA_RECORDINGS);
    }
    return buildRecords('taissir', TAISSIR_WORKS, TAISSIR_RECORDINGS);
  }
}
