import { Injectable } from '@angular/core';
import { AudioTrack, audioTrackKey } from '../model/audio-track.model';
import { Preche } from '../model/preche.model';
import { toAudioTrack } from './adapters/preche.adapter';

/**
 * Catalogue de la piste active.
 *
 * Le mini-player n'agit que sur la piste en cours de lecture : conserver un
 * seul élément suffit, et borne naturellement la mémoire. Le catalogue garde
 * l'objet `Preche` **original** (métadonnées Firestore complètes) afin que
 * favoris et téléchargements ne stockent jamais un prêche incomplet.
 *
 * La clé est `audioTrackKey()` (`preches:<id>`), pas `id` seul : une piste
 * d'une autre bibliothèque ne peut donc jamais être confondue avec un prêche.
 */
@Injectable({
  providedIn: 'root',
})
export class PrecheTrackCatalog {
  private active: { key: string; preche: Preche } | null = null;

  /** Enregistre le prêche de la piste qui vient d'être lancée. */
  remember(preche: Preche): void {
    this.active = { key: audioTrackKey(toAudioTrack(preche)), preche };
  }

  /** Retourne le prêche original si la piste correspond à la piste active. */
  get(track: AudioTrack): Preche | null {
    if (!this.active) return null;
    return this.active.key === audioTrackKey(track) ? this.active.preche : null;
  }

  /** Vide le catalogue (arrêt du lecteur, changement de contexte). */
  clear(): void {
    this.active = null;
  }
}
