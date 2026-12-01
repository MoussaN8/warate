import { inject, Injectable } from '@angular/core';
import { AudioLibrary } from '../model/audio-track.model';
import { PrecheOfflineSource } from './adapters/preche-offline.source';
import { AudioOfflineSource } from './audio-offline-source';

/**
 * Dispatch fermé des sources hors ligne par bibliothèque.
 *
 * Aucun `register()`, aucune `Map` mutable, aucun enregistrement dans
 * `app.config.ts` : `AudioLibrary` est une union fermée, donc un `switch`
 * exhaustif suffit. Ajouter une bibliothèque sans la câbler ici fait échouer
 * la compilation (`noImplicitReturns`), ce qu'un registre dynamique ne
 * garantirait pas.
 *
 * `null` signifie « aucune lecture hors ligne pour cette bibliothèque » : le
 * lecteur lit alors directement l'URL distante, sans purger de métadonnées.
 */
@Injectable({
  providedIn: 'root',
})
export class AudioOfflineSources {
  private readonly preches = inject(PrecheOfflineSource);

  for(library: AudioLibrary): AudioOfflineSource | null {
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
