import { ActivatedRoute } from '@angular/router';

import { WorkLibrary } from '../model/audio-track.model';

/**
 * Lit la bibliothèque déclarée par la configuration de route (`data.library`).
 *
 * Les pages Khassidas et Taissir partagent les mêmes composants : la valeur de
 * route est l'unique source de configuration. Une valeur absente ou inconnue
 * lève une erreur explicite plutôt que de deviner une bibliothèque par défaut.
 */
export function readLibraryFromRoute(route: ActivatedRoute): WorkLibrary {
  const configured: unknown = route.snapshot.data['library'];

  if (configured !== 'khassidas' && configured !== 'taissir') {
    throw new Error(`Bibliothèque inconnue : ${String(configured)}`);
  }

  return configured;
}
