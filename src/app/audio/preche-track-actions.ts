import { inject, Injectable } from '@angular/core';
import { AudioTrack, audioTrackKey } from '../model/audio-track.model';
import { DownloadService } from '../services/download-service';
import { FavorisService } from '../services/favoris';
import { PrecheTrackCatalog } from './preche-track-catalog';
import type { TrackActions } from './track-actions';

/**
 * Actions des pistes de la bibliothèque Prêches.
 *
 * Chaque opération retrouve le `Preche` original dans le catalogue puis
 * délègue au service métier existant, sans le modifier. Aucune reconstruction
 * d'un `Preche` partiel n'est faite : si le catalogue ne connaît pas la piste,
 * l'action est ignorée proprement (aucune écriture, aucune exception).
 */
@Injectable({
  providedIn: 'root',
})
export class PrecheTrackActions implements TrackActions {
  private readonly catalog = inject(PrecheTrackCatalog);
  private readonly favoris = inject(FavorisService);
  private readonly downloads = inject(DownloadService);

  isFavorite(track: AudioTrack): boolean {
    const preche = this.catalog.get(track);
    return preche ? this.favoris.isFavoris(preche) : false;
  }

  toggleFavorite(track: AudioTrack): void {
    const preche = this.catalog.get(track);

    if (!preche) {
      this.warnMissingTrack(track);
      return;
    }

    this.favoris.toggleFavoris(preche);
  }

  isDownloaded(track: AudioTrack): boolean {
    const preche = this.catalog.get(track);
    return preche ? this.downloads.isDownloaded(preche) : false;
  }

  download(track: AudioTrack): Promise<void> {
    const preche = this.catalog.get(track);

    if (!preche) {
      this.warnMissingTrack(track);
      return Promise.resolve();
    }

    return this.downloads.downloadPreche(preche);
  }

  /**
   * Les lectures (`isFavorite`, `isDownloaded`) sont appelées à chaque cycle
   * de rendu du mini-player : elles restent silencieuses. Seules les actions
   * mutantes signalent une piste absente du catalogue.
   */
  private warnMissingTrack(track: AudioTrack): void {
    console.warn(`Aucune donnée métier pour la piste ${audioTrackKey(track)} : action ignorée.`);
  }
}
