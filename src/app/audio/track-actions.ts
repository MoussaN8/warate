import { inject, Injectable, Signal } from '@angular/core';
import type { AudioLibrary, AudioTrack } from '../model/audio-track.model';
import type { DownloadOutcome } from '../model/download-outcome.model';
import { LibraryTrackActions } from './library-track-actions';
import { PrecheTrackActions } from './preche-track-actions';

/**
 * Actions applicatives disponibles pour une piste.
 *
 * Le mini-player ne connaît que ce contrat : il ignore `Preche`,
 * `FavorisService` et `DownloadService`. Toutes les bibliothèques exposent
 * désormais des actions ; une bibliothèque inconnue reste représentée par
 * `null`.
 */
export interface TrackActions {
  /** Indique si la piste est en favori. */
  isFavorite(track: AudioTrack): boolean;

  /**
   * Signal réactif indiquant si la piste est en favori.
   *
   * La valeur dérive de la collection persistée via `library:id` : elle reste
   * correcte pour deux bibliothèques partageant un identifiant et peut être
   * lue dans un template zoneless.
   */
  isFavoriteSignal(track: AudioTrack): Signal<boolean>;

  /** Ajoute ou retire la piste des favoris. */
  toggleFavorite(track: AudioTrack): void;

  /** Indique si la piste est disponible hors ligne. */
  isDownloaded(track: AudioTrack): boolean;

  /**
   * Signal réactif indiquant si la piste est enregistrée comme téléchargée.
   *
   * La valeur dérive des métadonnées persistées, pas de l'état transitoire du
   * moteur : elle reste donc correcte après une suppression et peut être lue
   * dans un template zoneless pour déclencher le rendu.
   */
  isDownloadedSignal(track: AudioTrack): Signal<boolean>;

  /** Lance le téléchargement hors ligne de la piste et retourne son résultat. */
  download(track: AudioTrack): Promise<DownloadOutcome>;
}

/**
 * Dispatch fermé des actions par bibliothèque.
 *
 * Aucun `register()`, aucune `Map` mutable, aucun enregistrement dans
 * `app.config.ts` : `AudioLibrary` est une union fermée, donc un `switch`
 * exhaustif suffit. Ajouter une bibliothèque sans la câbler ici fait échouer
 * la compilation (`noImplicitReturns`), ce qu'un registre dynamique ne
 * garantirait pas.
 */
@Injectable({
  providedIn: 'root',
})
export class TrackActionsRegistry {
  private readonly preches = inject(PrecheTrackActions);
  private readonly libraries = inject(LibraryTrackActions);

  for(library: AudioLibrary): TrackActions | null {
    switch (library) {
      case 'preches':
        return this.preches;
      case 'khassidas':
        return this.libraries;
      case 'taissir':
        return this.libraries;
      default:
        // Défense d'exécution : une valeur non typée (donnée externe) ne doit
        // jamais produire d'action ni d'exception.
        return null;
    }
  }
}
