import { InjectionToken } from '@angular/core';
import { Observable } from 'rxjs';

import { Preche } from '../model/preche.model';

/**
 * Source de prêches consommée par les pages.
 *
 * La page d'un oustaz dépend de ce contrat plutôt que du service Firestore :
 * elle reste testable sans initialiser Angular Fire, et une autre
 * implémentation (cache, API REST) pourrait la remplacer sans la modifier.
 */
export interface PrecheSource {
  getPreches(): Observable<Preche[]>;
}

export const PRECHE_SOURCE = new InjectionToken<PrecheSource>('PrecheSource');
