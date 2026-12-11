import { computed, inject, Injectable, Signal } from '@angular/core';

import { AudioTrack, audioTrackKey } from '../model/audio-track.model';
import { createDownloadFailure, DownloadOutcome } from '../model/download-outcome.model';
import { DownloadService } from '../services/download-service';
import { FavorisService } from '../services/favoris';
import { LibraryTrackCatalog } from './library-track-catalog';
import type { TrackActions } from './track-actions';

/**
 * Actions des pistes des bibliothèques à œuvres (Khassidas et Taissir).
 *
 * Une seule implémentation sert les deux bibliothèques : la bibliothèque est
 * portée par `AudioTrack.library`, jamais par une branche métier. Chaque
 * opération retrouve la projection active dans `LibraryTrackCatalog`, puis
 * délègue aux services existants (`FavorisService`, `DownloadService`) sans
 * les modifier.
 *
 * L'identité est toujours `audioTrackKey()` (`library:id`). Une piste absente
 * du catalogue est traitée sans exception : les lectures d'état retournent
 * `false`, les mutations sont ignorées avec un avertissement, et le
 * téléchargement retourne une défaillance typée `missing-track`.
 */
@Injectable({
  providedIn: 'root',
})
export class LibraryTrackActions implements TrackActions {
  private readonly catalog = inject(LibraryTrackCatalog);
  private readonly favoris = inject(FavorisService);
  private readonly downloads = inject(DownloadService);

  isFavorite(track: AudioTrack): boolean {
    const projection = this.catalog.get(track);
    return projection ? this.favoris.isTrackFavorite(projection.track) : false;
  }

  /**
   * Projection réactive de l'état « favori ».
   *
   * Le signal des clés favorites est la seule dépendance : un ajout ou un
   * retrait revalue le signal même sans changement de piste. La présence au
   * catalogue conserve la politique « piste inconnue → false ».
   */
  isFavoriteSignal(track: AudioTrack): Signal<boolean> {
    const key = audioTrackKey(track);

    return computed(() => this.catalog.get(track) !== null && this.favoris.favoriteKeys().has(key));
  }

  toggleFavorite(track: AudioTrack): void {
    const projection = this.catalog.get(track);

    if (!projection) {
      this.warnMissingTrack(track);
      return;
    }

    this.favoris.toggleTrack(projection.track, projection.display);
  }

  isDownloaded(track: AudioTrack): boolean {
    return this.catalog.get(track) !== null && this.downloads.isTrackDownloaded(track);
  }

  /**
   * Projection réactive de l'état « téléchargé ».
   *
   * La dépendance est le signal de métadonnées de `DownloadService`, actualisé
   * après une écriture ou une suppression vérifiée, jamais sur un simple
   * changement de phase du moteur.
   */
  isDownloadedSignal(track: AudioTrack): Signal<boolean> {
    const key = audioTrackKey(track);

    return computed(
      () => this.catalog.get(track) !== null && this.downloads.downloadedKeys().has(key),
    );
  }

  download(track: AudioTrack): Promise<DownloadOutcome> {
    const projection = this.catalog.get(track);

    if (!projection) {
      this.warnMissingTrack(track);
      return Promise.resolve(
        createDownloadFailure('missing-track', audioTrackKey(track), track.audioUrl),
      );
    }

    return this.downloads.downloadTrack(projection.track, projection.display);
  }

  /**
   * Les lectures d'état sont appelées à chaque cycle de rendu du mini-player :
   * elles restent silencieuses. Seules les actions mutantes signalent une piste
   * absente du catalogue.
   */
  private warnMissingTrack(track: AudioTrack): void {
    console.warn(`Aucune donnée métier pour la piste ${audioTrackKey(track)} : action ignorée.`);
  }
}
