import { inject, Injectable } from '@angular/core';
import { Preche } from '../model/preche.model';
import { AudioService } from '../services/audio';
import { toAudioTrack } from './adapters/preche.adapter';
import { PrecheTrackCatalog } from './preche-track-catalog';

/**
 * Point d'entrée de lecture de la bibliothèque Prêches.
 *
 * Le reste de l'application ne remet plus un `Preche` directement au lecteur :
 * il passe par ce service, qui conserve l'objet métier original pour les
 * actions du mini-player (favoris, téléchargement) puis projette la piste vers
 * le contrat générique `AudioTrack`.
 *
 * Le catalogue est volontairement limité à la piste active : `remember()`
 * remplace l'entrée précédente, donc aucune accumulation. Il n'est pas vidé à
 * l'arrêt du lecteur, afin que les actions restent disponibles tant que le
 * mini-player affiche la piste courante.
 */
@Injectable({
  providedIn: 'root',
})
export class PrechePlayer {
  private readonly catalog = inject(PrecheTrackCatalog);
  private readonly audio = inject(AudioService);

  /** Mémorise le prêche original puis lance sa piste générique. */
  play(preche: Preche): void {
    this.catalog.remember(preche);
    this.audio.playTrack(toAudioTrack(preche));
  }
}
