import { inject, Injectable } from '@angular/core';

import {
  LibraryTrackProjection,
  LibraryTrackRejectionReason,
  resolveLibraryTrack,
} from '../audio/adapters/library.adapter';
import { AudioRecording } from '../model/audio-recording.model';
import { WorkLibrary } from '../model/audio-track.model';
import { Recitant } from '../model/recitant.model';
import { Work } from '../model/work.model';
import { LIBRARY_DATA_SOURCE } from '../library/library-data-source.token';

/**
 * Récitation écartée par l'adaptateur, conservée pour diagnostic.
 *
 * La raison provient directement de `library.adapter.ts` : le service ne
 * réinterprète ni ne simplifie les rejets.
 */
export interface RejectedLibraryRecording {
  /** Récitation telle que fournie par la source. */
  recording: AudioRecording;

  /** Raison explicite du rejet. */
  reason: LibraryTrackRejectionReason;
}

/**
 * Piste convertie accompagnée du récitant qui l'interprète.
 *
 * La projection suffit à la lecture ; le récitant résolu apporte les
 * informations d'affichage propres à l'interprète (type, image) sans jamais
 * confondre l'auteur de l'œuvre avec son récitant.
 */
export interface LibraryWorkTrack extends LibraryTrackProjection {
  /** Récitant résolu de cette récitation. */
  recitant: Recitant;
}

/**
 * Pistes converties d'une consultation, accompagnées des rejets éventuels.
 *
 * Une récitation rejetée ne fait jamais échouer la consultation : les pistes
 * valides restent disponibles et les rejets sont exposés séparément.
 */
export interface LibraryTracks {
  /** Pistes prêtes pour l'affichage et la lecture, avec leur récitant. */
  tracks: readonly LibraryWorkTrack[];

  /** Récitations non converties, avec leur motif de rejet. */
  rejected: readonly RejectedLibraryRecording[];
}

/**
 * Détails d'une œuvre.
 *
 * `not-found` est distinct de `found` avec une liste `tracks` vide : une œuvre
 * inexistante et une œuvre sans récitation ne sont jamais confondues.
 */
export type LibraryWorkDetails =
  | {
      status: 'found';
      work: Work;
      tracks: readonly LibraryWorkTrack[];
      rejected: readonly RejectedLibraryRecording[];
    }
  | { status: 'not-found' };

/**
 * Service de consultation des bibliothèques Khassidas et Taissir.
 *
 * Il centralise la récupération via `LibraryDataSource` et la conversion via
 * les adaptateurs audio, afin que les futurs composants n'aient à manipuler ni
 * les récitations brutes ni les règles de correspondance.
 *
 * Aucun cache ni état interne : chaque appel interroge la source. Aucun accès
 * Firestore, Cloudflare ou au moteur audio. Les erreurs techniques de la
 * source sont propagées telles quelles, jamais transformées en liste vide.
 */
@Injectable({
  providedIn: 'root',
})
export class LibraryCatalogService {
  private readonly dataSource = inject(LIBRARY_DATA_SOURCE);

  /** Œuvres d'une bibliothèque, sans mélange entre Khassidas et Taissir. */
  getWorks(library: WorkLibrary): Promise<readonly Work[]> {
    return this.dataSource.getWorks(library);
  }

  /**
   * Récitants et groupes réellement associés à une bibliothèque.
   *
   * Le filtrage s'appuie sur les `AudioRecording` de la bibliothèque et sur
   * leur `recitantId` : aucun champ `library` n'est ajouté au modèle
   * `Recitant`, et l'ordre de la source est conservé. Un récitant partagé par
   * les deux bibliothèques n'est renvoyé que s'il y possède une récitation.
   *
   * Délègue à la source de données : les composants ne doivent jamais injecter
   * `LocalLibraryDataSource` ni importer les fixtures directement.
   */
  async getRecitants(library: WorkLibrary): Promise<readonly Recitant[]> {
    const [works, recitants] = await Promise.all([
      this.dataSource.getWorks(library),
      this.dataSource.getRecitants(),
    ]);

    const recordingsByWork = await Promise.all(
      works.map((work) => this.dataSource.getRecordings(library, work.id)),
    );
    const usedRecitantIds = new Set(
      recordingsByWork.flat().map((recording) => recording.recitantId),
    );

    return recitants.filter((recitant) => usedRecitantIds.has(recitant.id));
  }

  /**
   * Détails d'une œuvre : l'œuvre, ses récitations converties et les rejets
   * éventuels.
   *
   * Une œuvre sans récitation renvoie `status: 'found'` avec `tracks` vide.
   * Une œuvre inexistante renvoie `status: 'not-found'`.
   */
  async getWorkDetails(library: WorkLibrary, workId: string): Promise<LibraryWorkDetails> {
    const work = await this.dataSource.getWorkById(library, workId);
    if (work === null) return { status: 'not-found' };

    const [recordings, recitants] = await Promise.all([
      this.dataSource.getRecordings(library, workId),
      this.dataSource.getRecitants(),
    ]);

    const { tracks, rejected } = this.adaptRecordings(recordings, [work], recitants);

    return { status: 'found', work, tracks, rejected };
  }

  /**
   * Œuvres d'un auteur dans une bibliothèque.
   *
   * Délègue le filtrage à la source : aucune règle de recherche n'est
   * dupliquée dans le service.
   */
  getWorksByAuthor(library: WorkLibrary, auteur: string): Promise<readonly Work[]> {
    return this.dataSource.getWorksByAuthor(library, auteur);
  }

  /**
   * Récitations d'un récitant converties en pistes audio.
   *
   * Fonctionne pour un récitant individuel comme pour un groupe. Les
   * récitations dont l'œuvre ou le récitant est introuvable sont rejetées
   * sans masquer les autres.
   */
  async getRecordingsByRecitant(library: WorkLibrary, recitantId: string): Promise<LibraryTracks> {
    const [recordings, works, recitants] = await Promise.all([
      this.dataSource.getRecordingsByRecitant(library, recitantId),
      this.dataSource.getWorks(library),
      this.dataSource.getRecitants(),
    ]);

    return this.adaptRecordings(recordings, works, recitants);
  }

  /**
   * Convertit chaque récitation indépendamment, en résolvant son récitant.
   *
   * Les entrées ne sont ni triées ni dédupliquées : l'ordre de la source est
   * conservé. Une récitation rejetée rejoint `rejected` et n'empêche pas les
   * suivantes d'être converties. Une récitation convertie sans récitant
   * résoluble serait un incohérence interne : elle est rejetée plutôt que
   * complétée par une valeur inventée.
   */
  private adaptRecordings(
    recordings: readonly AudioRecording[],
    works: readonly Work[],
    recitants: readonly Recitant[],
  ): LibraryTracks {
    const tracks: LibraryWorkTrack[] = [];
    const rejected: RejectedLibraryRecording[] = [];
    const recitantById = new Map(recitants.map((recitant) => [recitant.id, recitant]));

    for (const recording of recordings) {
      const result = resolveLibraryTrack(recording, works, recitants);

      if (result.status !== 'adapted') {
        rejected.push({ recording, reason: result.reason });
        continue;
      }

      const recitant = recitantById.get(recording.recitantId);

      if (recitant === undefined) {
        rejected.push({ recording, reason: 'recitant-not-found' });
        continue;
      }

      tracks.push({ ...result.projection, recitant });
    }

    return { tracks, rejected };
  }
}
