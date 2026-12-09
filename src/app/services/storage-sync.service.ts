import { inject, Injectable, InjectionToken, OnDestroy } from '@angular/core';

import { DOWNLOADS_STORAGE_KEY } from '../storage/downloaded-track.store';
import { DownloadService } from './download-service';
import { FAVORIS_STORAGE_KEY, FavorisService } from './favoris';

/**
 * Cibles d'événements utilisées pour détecter un changement inter-onglets.
 *
 * L'injection permet aux tests de fournir une cible déterministe sans dépendre
 * du `window` ou du `document` globaux.
 */
export interface StorageEventScope {
  /** Cible qui reçoit les événements `storage` (généralement `window`). */
  storageTarget: EventTarget | null;

  /** Cible qui reçoit `visibilitychange` (généralement `document`). */
  visibilityTarget: EventTarget | null;

  /** Indique si le document est visible. */
  isVisible: () => boolean;
}

/** Portée d'événements par défaut, résolue à l'usage. */
export const STORAGE_EVENT_SCOPE = new InjectionToken<StorageEventScope>('STORAGE_EVENT_SCOPE', {
  providedIn: 'root',
  factory: () => ({
    storageTarget: typeof window === 'undefined' ? null : window,
    visibilityTarget: typeof document === 'undefined' ? null : document,
    isVisible: () => typeof document === 'undefined' || document.visibilityState !== 'hidden',
  }),
});

/**
 * Clés dérivées dont la suppression doit réveiller la clé principale.
 *
 * Un backup disparaît une fois la migration d'un autre onglet terminée : la
 * synchronisation qui avait été différée peut alors reprendre. La création ou
 * la modification d'un backup reste ignorée, car elle signale une opération
 * en cours qui ne doit jamais être interrompue ni réparée automatiquement.
 */
const BACKUP_REMOVAL_TARGETS: Readonly<Record<string, string>> = {
  [`${DOWNLOADS_STORAGE_KEY}:backup`]: DOWNLOADS_STORAGE_KEY,
  [`${FAVORIS_STORAGE_KEY}:backup`]: FAVORIS_STORAGE_KEY,
};

/**
 * Synchronisation passive des métadonnées entre onglets.
 *
 * Un seul écouteur central observe `storage`, `focus`, `pageshow` et
 * `visibilitychange`. Il ne fait que demander aux services métier d'intégrer
 * une éventuelle écriture externe : aucune migration, aucune quarantaine,
 * aucun `save()` et aucune suppression ne sont déclenchés ici. Un événement
 * ne peut donc pas provoquer de boucle d'écriture ni écraser une donnée plus
 * récente produite par un autre onglet.
 *
 * Plusieurs événements reçus dans la même microtâche sont coalescés en une
 * seule synchronisation par clé surveillée. `focus` et le retour de
 * visibilité déclenchent une resynchronisation complète, afin de rattraper un
 * événement `storage` manqué.
 *
 * Les clés dérivées `:backup` et `:quarantine` ne déclenchent aucune
 * réparation automatique. Seule la suppression d'un backup (`newValue`
 * `null`) réveille la clé principale correspondante, sans migration ni
 * écriture : la synchronisation passive redevient alors possible.
 */
@Injectable({
  providedIn: 'root',
})
export class StorageSyncService implements OnDestroy {
  private readonly downloads = inject(DownloadService);
  private readonly favoris = inject(FavorisService);
  private readonly scope = inject(STORAGE_EVENT_SCOPE);

  private syncScheduled = false;
  private allPending = false;
  private destroyed = false;
  private readonly pendingKeys = new Set<string>();

  constructor() {
    this.scope.storageTarget?.addEventListener('storage', this.onStorage);
    this.scope.storageTarget?.addEventListener('focus', this.onFocus);
    this.scope.storageTarget?.addEventListener('pageshow', this.onFocus);
    this.scope.visibilityTarget?.addEventListener('visibilitychange', this.onVisibilityChange);
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.scope.storageTarget?.removeEventListener('storage', this.onStorage);
    this.scope.storageTarget?.removeEventListener('focus', this.onFocus);
    this.scope.storageTarget?.removeEventListener('pageshow', this.onFocus);
    this.scope.visibilityTarget?.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.pendingKeys.clear();
    this.allPending = false;
  }

  /** Traite un événement `storage` réel ou simulé. */
  private readonly onStorage = (event: Event): void => {
    const storageEvent = event as StorageEvent;
    const key = storageEvent.key;

    if (key === null) {
      this.requestAll();
      return;
    }

    if (key === DOWNLOADS_STORAGE_KEY || key === FAVORIS_STORAGE_KEY) {
      this.pendingKeys.add(key);
      this.schedule();
      return;
    }

    // Un backup supprimé peut débloquer une synchronisation différée. Sa
    // création ou sa modification, en revanche, ne doit rien déclencher :
    // elle correspond à une migration encore en cours.
    if (storageEvent.newValue === null) {
      const baseKey = BACKUP_REMOVAL_TARGETS[key];

      if (baseKey !== undefined) {
        this.pendingKeys.add(baseKey);
        this.schedule();
      }
    }
  };

  /** Resynchronise tout au retour du focus, y compris après un événement manqué. */
  private readonly onFocus = (): void => {
    this.requestAll();
  };

  /** Resynchronise tout lorsque l'onglet redevient visible. */
  private readonly onVisibilityChange = (): void => {
    if (this.scope.isVisible()) {
      this.requestAll();
    }
  };

  private requestAll(): void {
    this.allPending = true;
    this.schedule();
  }

  private schedule(): void {
    if (this.syncScheduled) {
      return;
    }

    this.syncScheduled = true;
    queueMicrotask(this.runPending);
  }

  private readonly runPending = (): void => {
    this.syncScheduled = false;

    if (this.destroyed) {
      return;
    }

    const all = this.allPending;
    const keys = new Set(this.pendingKeys);
    this.allPending = false;
    this.pendingKeys.clear();

    if (all || keys.has(DOWNLOADS_STORAGE_KEY)) {
      this.downloads.syncFromExternalStorage();
    }

    if (all || keys.has(FAVORIS_STORAGE_KEY)) {
      this.favoris.syncFromExternalStorage();
    }
  };
}
