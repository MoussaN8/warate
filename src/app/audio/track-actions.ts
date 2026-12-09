import { inject, Injectable, Signal } from '@angular/core';
import type { AudioLibrary, AudioTrack } from '../model/audio-track.model';
import type { DownloadOutcome } from '../model/download-outcome.model';
import { PrecheTrackActions } from './preche-track-actions';

/**
 * Actions applicatives disponibles pour une piste.
 *
 * Le mini-player ne connaît que ce contrat : il ignore `Preche`,
 * `FavorisService` et `DownloadService`. Une bibliothèque qui ne fournit pas
 * d'actions (khassidas, taissir pour l'instant) est simplement représentée
 * par `null` : les boutons correspondants ne sont pas affichés.
 */
export interface TrackActions {
  /** Indique si la piste est en favori. */
  isFavorite(track: AudioTrack): boolean;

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

  for(library: AudioLibrary): TrackActions | null {
    switch (library) {
      case 'preches':
        return this.preches;
      case 'khassidas':
        return null;
      case 'taissir':
        return null;
    }
  }
}
