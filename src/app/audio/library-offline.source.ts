import { inject, InjectionToken } from '@angular/core';

import { AudioTrack } from '../model/audio-track.model';
import { DownloadService } from '../services/download-service';
import { AudioOfflineLookup, AudioOfflineSource } from './audio-offline-source';

/** Bibliothèques à œuvres servies par la source générique. */
export const LIBRARY_OFFLINE_LIBRARIES = ['khassidas', 'taissir'] as const;

/** Bibliothèque prise en charge par une instance de la source générique. */
export type LibraryOfflineLibrary = (typeof LIBRARY_OFFLINE_LIBRARIES)[number];

/**
 * Source hors ligne des bibliothèques Khassidas et Taissir.
 *
 * Une seule implémentation sert les deux bibliothèques : chaque instance est
 * liée à une bibliothèque précise (`KHASSIDAS_OFFLINE_SOURCE`,
 * `TAISSIR_OFFLINE_SOURCE`) afin que `supports()` et `library` restent exacts,
 * sans branche métier dupliquée.
 *
 * Comme `PrecheOfflineSource`, cette classe est un simple adaptateur : elle
 * délègue à `DownloadService` (`isTrackDownloaded`, `getCachedAudio`,
 * `removeTrack`) et ne lit jamais Cache API directement. Les fichiers restent
 * indexés par leur URL distante dans le cache existant ; l'identité composite
 * `library:id` (`audioTrackKey()`) ne concerne que les métadonnées, ce qui
 * garantit l'isolation entre Khassidas et Taissir.
 *
 * Règles du contrat :
 * - une piste d'une autre bibliothèque n'est jamais cherchée dans le cache :
 *   `getCachedAudio()` répond `unavailable` (jamais `missing`, qui
 *   déclencherait une purge de métadonnées d'une piste homonyme) ;
 * - une absence de cache (`missing`) reste distincte d'une erreur technique
 *   (`unavailable`) ;
 * - une entrée invalide (`invalid`) est transmise telle quelle : aucune
 *   suppression n'est déclenchée sur cette seule base ;
 * - aucune lecture ne déclenche de téléchargement ni de modification.
 */
export class LibraryOfflineSource implements AudioOfflineSource {
  /** Bibliothèque exacte servie par cette instance. */
  readonly library: LibraryOfflineLibrary;

  private readonly downloads: DownloadService;

  constructor(library: LibraryOfflineLibrary, downloads: DownloadService) {
    this.library = library;
    this.downloads = downloads;
  }

  /** Indique si la piste appartient à la bibliothèque servie. */
  supports(track: Pick<AudioTrack, 'library'>): boolean {
    return track.library === this.library;
  }

  /**
   * État « téléchargé » issu des métadonnées persistées.
   *
   * La clé interne est `library:id` : une piste Khassida et une piste Taissir
   * partageant le même `id` restent deux téléchargements distincts.
   */
  isDownloaded(track: AudioTrack): boolean {
    if (!this.supports(track)) {
      return false;
    }

    return this.downloads.isTrackDownloaded(track);
  }

  /**
   * Lit le média local de la piste. Ne rejette jamais : toute erreur
   * inattendue du cache devient `unavailable`.
   */
  async getCachedAudio(track: AudioTrack): Promise<AudioOfflineLookup> {
    if (!this.supports(track)) {
      return { status: 'unavailable' };
    }

    try {
      return await this.downloads.getCachedAudio(track);
    } catch (error) {
      // Le contrat interdit tout rejet : une erreur inattendue du cache est
      // traitée comme un cache inaccessible, sans purger les métadonnées.
      console.error('Erreur de résolution de la source locale de la bibliothèque :', error);
      return { status: 'unavailable' };
    }
  }

  /**
   * Retire les métadonnées d'un téléchargement dont le fichier a disparu du
   * cache. La délégation est fidèle : une erreur éventuelle remonte au
   * lecteur, qui poursuit alors avec l'URL distante.
   */
  removeStaleDownload(track: AudioTrack): Promise<void> {
    if (!this.supports(track)) {
      return Promise.resolve();
    }

    return this.downloads.removeTrack(track);
  }
}

/**
 * Source hors ligne Khassidas.
 *
 * Le jeton porte l'instance liée à la bibliothèque, ce qui évite d'exposer une
 * source « multi-bibliothèques » dont la propriété `library` serait ambiguë.
 */
export const KHASSIDAS_OFFLINE_SOURCE = new InjectionToken<AudioOfflineSource>(
  'KHASSIDAS_OFFLINE_SOURCE',
  {
    providedIn: 'root',
    factory: () => new LibraryOfflineSource('khassidas', inject(DownloadService)),
  },
);

/** Source hors ligne Taissir, même implémentation que Khassidas. */
export const TAISSIR_OFFLINE_SOURCE = new InjectionToken<AudioOfflineSource>(
  'TAISSIR_OFFLINE_SOURCE',
  {
    providedIn: 'root',
    factory: () => new LibraryOfflineSource('taissir', inject(DownloadService)),
  },
);
