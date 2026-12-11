import { inject, Injectable } from '@angular/core';
import { AudioLibrary } from '../model/audio-track.model';
import { PrecheOfflineSource } from './adapters/preche-offline.source';
import { AudioOfflineSource } from './audio-offline-source';
import { KHASSIDAS_OFFLINE_SOURCE, TAISSIR_OFFLINE_SOURCE } from './library-offline.source';

/**
 * Dispatch fermé des sources hors ligne par bibliothèque.
 *
 * Aucun `register()`, aucune `Map` mutable, aucun enregistrement dans
 * `app.config.ts` : `AudioLibrary` est une union fermée, donc un `switch`
 * exhaustif suffit. Ajouter une bibliothèque sans la câbler ici fait échouer
 * la compilation (`noImplicitReturns`), ce qu'un registre dynamique ne
 * garantirait pas.
 *
 * Khassidas et Taissir partagent une seule implémentation
 * (`LibraryOfflineSource`), instanciée par bibliothèque pour que `library` et
 * `supports()` restent exacts.
 *
 * `null` signifie « aucune lecture hors ligne pour cette bibliothèque » : le
 * lecteur lit alors directement l'URL distante, sans purger de métadonnées.
 */
@Injectable({
  providedIn: 'root',
})
export class AudioOfflineSources {
  private readonly preches = inject(PrecheOfflineSource);
  private readonly khassidas = inject(KHASSIDAS_OFFLINE_SOURCE);
  private readonly taissir = inject(TAISSIR_OFFLINE_SOURCE);

  for(library: AudioLibrary): AudioOfflineSource | null {
    switch (library) {
      case 'preches':
        return this.preches;
      case 'khassidas':
        return this.khassidas;
      case 'taissir':
        return this.taissir;
      default:
        // Défense d'exécution : une valeur non typée (donnée externe) ne doit
        // jamais produire de source ni d'exception.
        return null;
    }
  }
}
