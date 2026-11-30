import { inject, Injectable } from '@angular/core';
import { AudioLibrary, AudioTrack } from '../../model/audio-track.model';
import { Preche } from '../../model/preche.model';
import { CachedAudioLookup, DownloadService } from '../../services/download-service';
import { AudioOfflineLookup, AudioOfflineSource } from '../audio-offline-source';

/**
 * Source hors ligne des prêches.
 *
 * Cette implémentation est un simple adaptateur : elle traduit un `AudioTrack`
 * en appel à `DownloadService.getCachedAudio()` et convertit le résultat.
 * Elle ne duplique pas Cache API et ne modifie jamais le stockage existant
 * (`audio-preches-cache` / `warate_downloads`).
 *
 * Pistes d'autres bibliothèques : `supports()` renvoie `false` et
 * `getCachedAudio()` répond `unavailable` **sans consulter le cache des
 * prêches**. Le statut `unavailable` est choisi plutôt que `missing` car
 * `missing` déclenche, côté lecteur, la purge des métadonnées de
 * téléchargement : une khassida ne doit jamais pouvoir purger un prêche qui
 * partagerait le même `id`.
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
   * `DownloadService.getCachedAudio()` n'utilise que `audioUrl` pour interroger
   * Cache API. Ce `Preche` de passage n'est jamais persisté : les champs
   * métier absents d'`AudioTrack` (`duree`, `theme`) restent vides.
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

    return { status: 'unavailable' };
  }
}
