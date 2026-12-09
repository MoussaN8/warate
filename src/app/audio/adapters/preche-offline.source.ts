import { inject, Injectable } from '@angular/core';
import { AudioLibrary, AudioTrack } from '../../model/audio-track.model';
import { Preche } from '../../model/preche.model';
import { CachedAudioLookup, DownloadService } from '../../services/download-service';
import { AudioOfflineLookup, AudioOfflineSource } from '../audio-offline-source';

/**
 * Source hors ligne des prêches.
 *
 * Cette implémentation est un simple adaptateur : elle traduit un `AudioTrack`
 * en appels à `DownloadService` et convertit le résultat. Elle ne duplique pas
 * Cache API et ne modifie jamais le format du stockage existant
 * (`audio-preches-cache` / `warate_downloads`).
 *
 * Pistes d'autres bibliothèques : `supports()` renvoie `false`, `isDownloaded()`
 * renvoie `false` et `getCachedAudio()` répond `unavailable` **sans consulter
 * le cache des prêches**. Le statut `unavailable` est choisi plutôt que
 * `missing` car `missing` déclenche, côté lecteur, la purge des métadonnées de
 * téléchargement : une khassida ne doit jamais pouvoir purger un prêche qui
 * partagerait le même `id`. `removeStaleDownload()` ne fait rien pour ces
 * pistes.
 */
@Injectable({
  providedIn: 'root',
})
export class PrecheOfflineSource implements AudioOfflineSource {
  readonly library: AudioLibrary = 'preches';

  private readonly downloadService = inject(DownloadService);

  supports(track: Pick<AudioTrack, 'library'>): boolean {
    return track.library === this.library;
  }

  isDownloaded(track: AudioTrack): boolean {
    if (!this.supports(track)) {
      return false;
    }

    return this.downloadService.isDownloaded(this.toLookupKey(track));
  }

  async getCachedAudio(track: AudioTrack): Promise<AudioOfflineLookup> {
    if (!this.supports(track)) {
      return { status: 'unavailable' };
    }

    try {
      const lookup = await this.downloadService.getCachedAudio(this.toLookupKey(track));
      return this.toOfflineLookup(lookup);
    } catch (error) {
      // Le contrat interdit tout rejet : une erreur inattendue du cache est
      // traitée comme un cache inaccessible.
      console.error('Erreur de résolution de la source locale du prêche :', error);
      return { status: 'unavailable' };
    }
  }

  /**
   * Supprime les métadonnées obsolètes d'un prêche dont le fichier a disparu
   * du cache. La délégation est fidèle : une erreur éventuelle remonte au
   * lecteur, qui ne doit pas bloquer la lecture distante pour autant.
   */
  removeStaleDownload(track: AudioTrack): Promise<void> {
    if (!this.supports(track)) {
      return Promise.resolve();
    }

    return this.downloadService.removeDownload(this.toLookupKey(track));
  }

  /**
   * `DownloadService` projette ce `Preche` de passage vers la bibliothèque
   * `preches` et n'utilise que son identité (`preches:id`) et son `audioUrl`
   * pour les lectures et suppressions. Ce `Preche` n'est jamais persisté : les
   * champs métier absents d'`AudioTrack` (`duree`, `theme`) restent vides.
   */
  private toLookupKey(track: AudioTrack): Preche {
    return {
      id: track.id,
      audioUrl: track.audioUrl,
      duree: '',
      imageUrl: track.imageUrl ?? '',
      oustaz: track.interprete ?? '',
      theme: '',
      titre: track.titre,
    };
  }

  /** Conversion fidèle de `CachedAudioLookup` vers le contrat générique. */
  private toOfflineLookup(lookup: CachedAudioLookup): AudioOfflineLookup {
    if (lookup.status === 'found') {
      return { status: 'found', blob: lookup.blob };
    }

    if (lookup.status === 'missing') {
      return { status: 'missing' };
    }

    if (lookup.status === 'invalid') {
      return { status: 'invalid' };
    }

    return { status: 'unavailable' };
  }
}
