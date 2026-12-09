import { Injectable } from '@angular/core';

import { AudioRecording } from '../model/audio-recording.model';
import { WorkLibrary } from '../model/audio-track.model';
import { Recitant } from '../model/recitant.model';
import { Work } from '../model/work.model';
import { KHASSIDA_RECORDINGS, KHASSIDA_WORKS } from './fixtures/khassidas.fixtures';
import { DEMO_RECITANTS } from './fixtures/recitants.fixtures';
import { TAISSIR_RECORDINGS, TAISSIR_WORKS } from './fixtures/taissir.fixtures';
import type { LibraryDataSource } from './library-data-source';

/** Copie défensive : le consommateur ne peut pas altérer la fixture d'origine. */
function copyWork(work: Work): Work {
  return { ...work };
}

/** Copie défensive d'une récitation. */
function copyRecording(recording: AudioRecording): AudioRecording {
  return { ...recording };
}

/** Copie défensive d'un récitant. */
function copyRecitant(recitant: Recitant): Recitant {
  return { ...recitant };
}

/**
 * Implémentation locale fictive de `LibraryDataSource`.
 *
 * Aucune dépendance à Firebase ou Cloudflare : les données proviennent
 * uniquement des fixtures de démonstration. Chaque lecture renvoie des copies
 * fraîches, afin qu'un consommateur ne puisse jamais modifier les données
 * d'origine ni impacter une lecture ultérieure.
 *
 * Le filtrage est fait à la lecture sur les mêmes tableaux : aucune donnée
 * n'est dupliquée pour les besoins des regroupements.
 */
@Injectable({
  providedIn: 'root',
})
export class LocalLibraryDataSource implements LibraryDataSource {
  async getWorks(library: WorkLibrary): Promise<readonly Work[]> {
    return this.worksOf(library).map((work) => copyWork(work));
  }

  async getRecordings(library: WorkLibrary, workId: string): Promise<readonly AudioRecording[]> {
    return this.recordingsOf(library)
      .filter((recording) => recording.workId === workId)
      .map((recording) => copyRecording(recording));
  }

  async getWorksByAuthor(library: WorkLibrary, auteur: string): Promise<readonly Work[]> {
    return this.worksOf(library)
      .filter((work) => work.auteur === auteur)
      .map((work) => copyWork(work));
  }

  async getRecordingsByRecitant(
    library: WorkLibrary,
    recitantId: string,
  ): Promise<readonly AudioRecording[]> {
    return this.recordingsOf(library)
      .filter((recording) => recording.recitantId === recitantId)
      .map((recording) => copyRecording(recording));
  }

  async getRecitants(): Promise<readonly Recitant[]> {
    return DEMO_RECITANTS.map((recitant) => copyRecitant(recitant));
  }

  async getWorkById(library: WorkLibrary, workId: string): Promise<Work | null> {
    const work = this.worksOf(library).find((candidate) => candidate.id === workId);
    return work ? copyWork(work) : null;
  }

  /** Œuvres de la bibliothèque, sans copie : usage interne uniquement. */
  private worksOf(library: WorkLibrary): readonly Work[] {
    switch (library) {
      case 'khassidas':
        return KHASSIDA_WORKS;
      case 'taissir':
        return TAISSIR_WORKS;
    }
  }

  /** Récitations de la bibliothèque, sans copie : usage interne uniquement. */
  private recordingsOf(library: WorkLibrary): readonly AudioRecording[] {
    switch (library) {
      case 'khassidas':
        return KHASSIDA_RECORDINGS;
      case 'taissir':
        return TAISSIR_RECORDINGS;
    }
  }
}
