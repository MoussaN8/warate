import { Injectable } from '@angular/core';

import { AudioTrack, audioTrackKey } from '../model/audio-track.model';
import { LibraryTrackProjection } from './adapters/library.adapter';

/**
 * Catalogue de la piste active des bibliothèques à œuvres.
 *
 * Khassidas et Taissir partagent le même socle : la projection mémorisée
 * contient le `AudioTrack` à lire et le `StoredTrackDisplay` nécessaire aux
 * futures actions (favoris, téléchargements). Le mini-player n'agit que sur la
 * piste en cours : un seul emplacement suffit et borne naturellement la
 * mémoire.
 *
 * La clé est `audioTrackKey()` (`library:id`), jamais `id` seul : une
 * récitation Khassida ne peut donc jamais être confondue avec une piste
 * Taissir ou un prêche qui partagerait le même identifiant.
 */
@Injectable({
  providedIn: 'root',
})
export class LibraryTrackCatalog {
  private active: { key: string; projection: LibraryTrackProjection } | null = null;

  /** Enregistre la projection de la piste qui vient d'être lancée. */
  remember(projection: LibraryTrackProjection): void {
    this.active = { key: audioTrackKey(projection.track), projection };
  }

  /** Retourne la projection active si la piste correspond, sinon `null`. */
  get(track: Pick<AudioTrack, 'library' | 'id'>): LibraryTrackProjection | null {
    if (!this.active) return null;
    return this.active.key === audioTrackKey(track) ? this.active.projection : null;
  }

  /** Vide le catalogue (arrêt du lecteur, changement de contexte). */
  clear(): void {
    this.active = null;
  }
}
