import { inject, Injectable } from '@angular/core';

import { AudioService } from '../services/audio';
import { LibraryTrackProjection } from './adapters/library.adapter';
import { LibraryTrackCatalog } from './library-track-catalog';

/**
 * Point d'entrée de lecture des bibliothèques Khassidas et Taissir.
 *
 * Le même service sert les deux bibliothèques : aucune branche métier n'est
 * nécessaire, la bibliothèque est portée par `projection.track.library`.
 *
 * La projection (piste + informations d'affichage) est mémorisée avant la
 * lecture, afin que les futures actions du mini-player retrouvent l'auteur,
 * la catégorie et la durée de la récitation active sans reconstruire l'œuvre.
 */
@Injectable({
  providedIn: 'root',
})
export class LibraryPlayer {
  private readonly catalog = inject(LibraryTrackCatalog);
  private readonly audio = inject(AudioService);

  /** Mémorise la projection puis lance sa piste générique. */
  play(projection: LibraryTrackProjection): void {
    this.catalog.remember(projection);
    this.audio.playTrack(projection.track);
  }
}
