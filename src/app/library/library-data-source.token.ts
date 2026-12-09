import { inject, InjectionToken } from '@angular/core';

import { LibraryDataSource } from './library-data-source';
import { LocalLibraryDataSource } from './local-library-data-source';

/**
 * Point d'injection du contrat de lecture des contenus.
 *
 * Les composants consommeront ce token, jamais une implémentation concrète.
 * Pour basculer plus tard vers Firestore, il suffira de fournir une autre
 * implémentation de `LibraryDataSource` derrière ce même token.
 */
export const LIBRARY_DATA_SOURCE = new InjectionToken<LibraryDataSource>('LIBRARY_DATA_SOURCE', {
  providedIn: 'root',
  factory: () => inject(LocalLibraryDataSource),
});
