import { Inject, Injectable, InjectionToken, signal, Signal } from '@angular/core';

import { AudioTrack, audioTrackKey } from '../model/audio-track.model';
import {
  StoredTrack,
  StoredTrackCollection,
  StoredTrackDisplay,
} from '../model/stored-track.model';
import {
  StoredTrackMigrationOutcome,
  StoredTrackMigrationResult,
  StoredTrackReadResult,
  StoredTrackStorageError,
  StoredTrackStorageState,
  StoredTrackStore,
} from './stored-track.store';
import { isAudioTrack, isStoredTrack, isStoredTrackDisplay } from './stored-track.validators';

/** Clé historique et unique des métadonnées de téléchargement. */
export const DOWNLOADS_STORAGE_KEY = 'warate_downloads';

/**
 * Stockage optionnel injecté dans la façade.
 *
 * La valeur par défaut est `null`, ce qui laisse `StoredTrackStore` résoudre
 * `localStorage` à l'usage. L'injection permet aux tests de fournir un
 * stockage déterministe sans remplacer l'API globale du navigateur.
 */
export const DOWNLOADS_STORAGE = new InjectionToken<Storage | null>('DOWNLOADS_STORAGE', {
  providedIn: 'root',
  factory: () => null,
});

/**
 * Disponibilité de la façade.
 *
 * - `ready` : lecture et écriture autorisées ;
 * - `read-only` : les données sont lisibles mais toute mutation est refusée,
 *   car le stockage existant doit être préservé (migration incomplète,
 *   quarantaine impossible, backup non réconcilié, donnée inconnue, ou échec
 *   d'écriture non encore vérifié) ;
 * - `unavailable` : `localStorage` est inaccessible.
 */
export type DownloadedTrackStoreAvailability = 'ready' | 'read-only' | 'unavailable';

/**
 * Présence du backup après l'initialisation.
 *
 * `unknown` est utilisé lorsque le stockage est inaccessible : l'absence de
 * backup ne peut alors pas être affirmée.
 */
export type DownloadedTrackBackupState = 'present' | 'absent' | 'unknown';

/** Diagnostic exposé par la façade après l'initialisation ou un rafraîchissement. */
export interface DownloadedTrackStoreStatus {
  /** Niveau de disponibilité globale. */
  availability: DownloadedTrackStoreAvailability;

  /** Nature réelle de la donnée trouvée sous `warate_downloads`. */
  storageState: StoredTrackStorageState;

  /** Résultat de la dernière migration exécutée. */
  migrationOutcome: StoredTrackMigrationOutcome;

  /**
   * Indique si les mutations sont interdites.
   *
   * C'est le seul drapeau qui fait autorité. `migrationOutcome` et
   * `backupState` sont des diagnostics : `preserved` peut coexister avec
   * `ready` lorsqu'une quarantaine a été écrite sans laisser de backup.
   */
  readOnly: boolean;

  /** Présence réelle du backup, ou `unknown` si elle ne peut pas être vérifiée. */
  backupState: DownloadedTrackBackupState;

  /** Toutes les entrées à préserver ont bien été copiées en quarantaine. */
  quarantineSatisfied: boolean;

  /** Erreur principale de migration, de lecture ou d'écriture, si elle existe. */
  error?: unknown;
}

/** Résultat d'une synchronisation passive avec une écriture externe. */
export interface DownloadedTrackSyncResult {
  /**
   * La collection persistée a changé et a été intégrée en mémoire.
   *
   * `false` couvre l'absence de changement, un état dégradé et un stockage
   * inaccessible : la collection connue est alors conservée telle quelle.
   */
  changed: boolean;

  /** Diagnostic résultant de la lecture, sans migration ni écriture. */
  status: DownloadedTrackStoreStatus;
}

/** Nombre maximal de tentatives de fusion avant de basculer en lecture seule. */
const MAX_WRITE_ATTEMPTS = 3;

/** Résultat d'une mutation calculée sur la collection réellement persistée. */
interface MutationPlan<T> {
  /** Collection à écrire, ou collection relue lorsqu'aucune écriture n'est nécessaire. */
  items: StoredTrack[];

  /** Valeur retournée à l'appelant, calculée sur la collection persistée. */
  result: T;

  /** Indique si une écriture est nécessaire. */
  changed: boolean;
}

/**
 * Façade métier du stockage des téléchargements terminés.
 *
 * Elle ne réimplémente aucun mécanisme de `StoredTrackStore` : validation,
 * migration, déduplication, quarantaine, backup et vérification restent
 * centralisés dans le store bas niveau. Cette classe se limite à :
 *
 * - initialiser et migrer `warate_downloads` ;
 * - exposer une collection unique pour les trois bibliothèques ;
 * - identifier chaque piste par `audioTrackKey()`, jamais par `id` seul ;
 * - relire la collection persistée avant chaque mutation, puis fusionner ;
 * - ajouter, remplacer et supprimer une piste sans toucher aux autres ;
 * - signaler un stockage dégradé ou en lecture seule.
 *
 * Les états temporaires d'un téléchargement (`pending`, `downloading`,
 * `cancelled`, `error`) ne sont volontairement pas gérés ici : ils resteront
 * en mémoire dans le futur moteur. Seuls les téléchargements terminés sont
 * enregistrés.
 *
 * Limites de concurrence : `localStorage` ne fournit ni transaction
 * multi-clés ni compare-and-swap. La façade réduit les écrasements en relisant
 * la collection persistée avant chaque mutation, en fusionnant par
 * `audioTrackKey()` et en vérifiant la valeur écrite par relecture. Une
 * écriture concurrente qui se glisse entre la relecture et `setItem()` reste
 * théoriquement possible ; elle est bornée à une fenêtre très courte et ne
 * peut pas être totalement éliminée sans verrou inter-onglets. Aucun
 * abonnement `storage` n'est installé ici : `refresh()` migre et répare,
 * `syncFromExternalStorage()` intègre passivement une écriture externe sans
 * jamais écrire, et `hasExternalChanges()` sert de test rapide.
 */
@Injectable({
  providedIn: 'root',
})
export class DownloadedTrackStore {
  private readonly store: StoredTrackStore;
  private collection: StoredTrackCollection = { version: 2, items: [] };
  private currentStatus: DownloadedTrackStoreStatus;

  /** Dernière valeur brute observée sous la clé principale. */
  private persistedRaw: string | null = null;

  /** Clés `library:id` des téléchargements persistés, mises à jour sur mutation. */
  private readonly downloadedKeysSignal = signal<ReadonlySet<string>>(new Set<string>());

  /**
   * Signal en lecture seule des téléchargements connus du stockage.
   *
   * Il est resynchronisé après chaque initialisation, migration ou mutation
   * vérifiée. C'est la seule projection réactive de la source de vérité : il
   * ne reflète jamais un état transitoire du moteur de téléchargement.
   *
   * Une clé peut provenir d'une collection legacy encore lisible lorsque la
   * migration v2 a échoué : sa présence ne garantit donc pas que la migration
   * a réussi, seulement que la piste est encore présente dans le stockage.
   */
  readonly downloadedKeys: Signal<ReadonlySet<string>> = this.downloadedKeysSignal.asReadonly();

  constructor(@Inject(DOWNLOADS_STORAGE) storage: Storage | null = null) {
    this.store = new StoredTrackStore(DOWNLOADS_STORAGE_KEY, storage ?? undefined);
    this.currentStatus = this.initialize();
  }

  /** Clé principale du stockage. */
  get storageKey(): string {
    return this.store.key;
  }

  /** Clé de quarantaine déterministe. */
  get quarantineKey(): string {
    return this.store.quarantineKey;
  }

  /** Clé de sauvegarde temporaire. */
  get backupKey(): string {
    return this.store.backupKey;
  }

  /**
   * Diagnostic courant, retourné sous forme de copie gelée.
   *
   * La copie est superficielle : `error` reste l'objet d'origine, ce qui
   * permet de conserver sa pile et sa cause.
   */
  get status(): DownloadedTrackStoreStatus {
    return Object.freeze({ ...this.currentStatus });
  }

  /** Indique si les mutations sont interdites. */
  get readOnly(): boolean {
    return this.currentStatus.readOnly;
  }

  /** Liste des téléchargements terminés, dans leur ordre d'insertion. */
  getDownloads(): StoredTrack[] {
    return this.collection.items.map(cloneStoredTrack);
  }

  /** Retourne l'entrée correspondant à la piste, ou `null`. */
  getDownload(track: Pick<AudioTrack, 'library' | 'id'>): StoredTrack | null {
    const stored = this.find(track);
    return stored ? cloneStoredTrack(stored) : null;
  }

  /**
   * Indique si la piste est enregistrée comme téléchargée.
   *
   * L'identité est exclusivement `audioTrackKey()` : deux bibliothèques
   * peuvent donc partager le même `id` sans collision.
   */
  isDownloaded(track: Pick<AudioTrack, 'library' | 'id'>): boolean {
    return this.find(track) !== null;
  }

  /**
   * Ajoute une piste terminée.
   *
   * L'opération est idempotente : si la piste est déjà présente dans la
   * collection persistée, l'entrée existante est retournée sans réécriture.
   * Un ajout ne modifie jamais les autres bibliothèques ni l'ordre d'insertion.
   *
   * L'entrée est validée avant le contrôle d'idempotence : un appel invalide
   * ne peut pas réussir sous prétexte que la clé existe déjà.
   *
   * @param track Piste générique à enregistrer.
   * @param display Snapshot d'affichage facultatif (auteur, durée, thème).
   * @param addedAt Horodatage d'ajout, par défaut l'instant courant.
   */
  add(track: AudioTrack, display?: StoredTrackDisplay, addedAt: number = Date.now()): StoredTrack {
    this.assertWritable();

    const candidate: StoredTrack = {
      track: { ...track },
      ...(display !== undefined ? { display: { ...display } } : {}),
      addedAt,
    };

    if (!isStoredTrack(candidate)) {
      throw new StoredTrackStorageError('Piste de téléchargement invalide.');
    }

    const key = audioTrackKey(track);

    return this.transact((persisted) => {
      const existing = persisted.find((item) => audioTrackKey(item.track) === key);

      if (existing) {
        return { items: persisted, result: cloneStoredTrack(existing), changed: false };
      }

      return {
        items: [...persisted, cloneStoredTrack(candidate)],
        result: cloneStoredTrack(candidate),
        changed: true,
      };
    });
  }

  /**
   * Remplace une piste existante ou l'ajoute si elle est absente.
   *
   * Contrairement à `add()`, cette méthode met à jour les informations de la
   * piste (URL audio, titre, interprète, image, `display`). L'identité reste
   * `audioTrackKey()` :
   *
   * - `addedAt` existant est conservé lorsque l'argument est omis ;
   * - `display` existant est conservé lorsque l'argument est omis ;
   * - les autres pistes et leur ordre ne sont pas modifiés.
   *
   * @param track Nouvelle projection de la piste.
   * @param display Nouveau snapshot d'affichage, ou `undefined` pour conserver l'ancien.
   * @param addedAt Nouvel horodatage, ou `undefined` pour conserver l'ancien.
   */
  upsert(track: AudioTrack, display?: StoredTrackDisplay, addedAt?: number): StoredTrack {
    this.assertWritable();

    if (!isAudioTrack(track)) {
      throw new StoredTrackStorageError('Piste de téléchargement invalide.');
    }

    if (display !== undefined && !isStoredTrackDisplay(display)) {
      throw new StoredTrackStorageError("Snapshot d'affichage invalide.");
    }

    if (addedAt !== undefined && !(typeof addedAt === 'number' && Number.isFinite(addedAt))) {
      throw new StoredTrackStorageError("Horodatage d'ajout invalide.");
    }

    const key = audioTrackKey(track);

    return this.transact((persisted) => {
      const existing = persisted.find((item) => audioTrackKey(item.track) === key);
      const entry: StoredTrack = {
        track: { ...track },
        ...(display !== undefined
          ? { display: { ...display } }
          : existing?.display !== undefined
            ? { display: { ...existing.display } }
            : {}),
        ...(addedAt !== undefined
          ? { addedAt }
          : existing?.addedAt !== undefined
            ? { addedAt: existing.addedAt }
            : {}),
      };

      if (!isStoredTrack(entry)) {
        throw new StoredTrackStorageError('Piste de téléchargement invalide.');
      }

      const items = existing
        ? persisted.map((item) =>
            audioTrackKey(item.track) === key ? cloneStoredTrack(entry) : item,
          )
        : [...persisted, cloneStoredTrack(entry)];

      return { items, result: cloneStoredTrack(entry), changed: true };
    });
  }

  /**
   * Supprime uniquement la piste demandée.
   *
   * Les autres bibliothèques et les autres enregistrements de la même
   * bibliothèque restent intacts. Retourne `false` si la piste n'était pas
   * présente dans la collection persistée, sans écrire dans le stockage.
   */
  remove(track: Pick<AudioTrack, 'library' | 'id'>): boolean {
    this.assertWritable();

    const key = audioTrackKey(track);

    return this.transact((persisted) => {
      const items = persisted.filter((item) => audioTrackKey(item.track) !== key);

      if (items.length === persisted.length) {
        return { items: persisted, result: false, changed: false };
      }

      return { items, result: true, changed: true };
    });
  }

  /**
   * Détecte une modification externe de la clé principale.
   *
   * La comparaison porte sur la valeur brute observée lors de la dernière
   * lecture ou écriture réussie. Un stockage inaccessible est signalé comme
   * une modification externe, car l'état courant ne peut plus être garanti.
   */
  hasExternalChanges(): boolean {
    const read = this.store.load();

    if (read.state === 'unavailable') {
      return true;
    }

    return read.raw !== this.persistedRaw;
  }

  /**
   * Relance la migration, relit le stockage et recalcule le diagnostic.
   *
   * C'est le seul chemin qui peut rétablir l'écriture après un échec : la
   * façade ne réactive jamais les mutations sur la seule foi d'un succès
   * ultérieur partiel. L'état doit redevenir explicitement sûr.
   */
  refresh(): DownloadedTrackStoreStatus {
    this.currentStatus = this.initialize();
    return this.status;
  }

  /**
   * Intègre passivement une écriture réalisée par un autre onglet.
   *
   * Cette méthode ne migre jamais, ne met rien en quarantaine, ne restaure
   * aucun backup et n'écrit jamais : elle se contente de relire la clé
   * principale et d'actualiser la collection mémoire, `downloadedKeys` et le
   * diagnostic. C'est ce qui la rend sûre à appeler depuis un écouteur
   * `storage` sans provoquer de boucle d'écriture ni de réparation
   * concurrente.
   *
   * Politique par état :
   *
   * - `current` ou `missing`, sans backup ni doublon : la collection relue
   *   remplace la collection connue ;
   * - `unavailable` : la dernière collection connue est conservée et le
   *   diagnostic passe à `unavailable` ;
   * - tout autre état, un backup présent ou une lecture du backup impossible :
   *   rien n'est intégré et rien n'est réparé.
   *
   * Le passage en lecture seule n'est jamais annulé ici : seul `refresh()`
   * rétablit l'écriture après un échec, conformément à la politique de la
   * façade.
   */
  syncFromExternalStorage(): DownloadedTrackSyncResult {
    const read = this.store.load();

    if (read.state === 'unavailable') {
      this.currentStatus = {
        ...this.currentStatus,
        availability: 'unavailable',
        storageState: 'unavailable',
        backupState: 'unknown',
        error: read.error ?? this.currentStatus.error,
      };

      return { changed: false, status: this.status };
    }

    const presence = this.store.readBackupPresence();
    const backupState: DownloadedTrackBackupState = !presence.known
      ? 'unknown'
      : presence.present
        ? 'present'
        : 'absent';

    if (read.state !== 'current' && read.state !== 'missing') {
      this.currentStatus = { ...this.currentStatus, storageState: read.state, backupState };
      return { changed: false, status: this.status };
    }

    if (read.duplicates.length > 0 || backupState !== 'absent') {
      this.currentStatus = { ...this.currentStatus, storageState: read.state, backupState };
      return { changed: false, status: this.status };
    }

    const changed = read.raw !== this.persistedRaw;
    const readOnly = this.currentStatus.readOnly;
    const status: DownloadedTrackStoreStatus = {
      ...this.currentStatus,
      availability: readOnly ? 'read-only' : 'ready',
      storageState: read.state,
      backupState: 'absent',
    };

    if (!readOnly) {
      delete status.error;
    }

    this.collection = { version: 2, items: read.collection.items.map(cloneStoredTrack) };
    this.persistedRaw = read.raw;
    this.currentStatus = status;
    this.syncDownloadedKeys();

    return { changed, status: this.status };
  }

  /** Exécute la migration initiale et construit l'état mémoire. */
  private initialize(): DownloadedTrackStoreStatus {
    const migration = this.store.migrate();
    const read = this.store.load();
    // Même politique que FavorisService : une collection V2 valide reste
    // prioritaire, car elle peut avoir été écrite par un autre onglet entre la
    // migration et la relecture. En cas d'échec de migration, seule la
    // relecture réelle fait foi : une liste legacy encore lisible reste
    // exposée en lecture seule, mais un état invalide, corrompu ou
    // indisponible ne doit jamais réexposer l'ancienne conversion. Le backup et
    // la quarantaine conservent les données d'origine.
    const source =
      migration.outcome === 'failed' || read.state === 'current'
        ? read.collection
        : migration.collection;

    this.collection = { version: 2, items: source.items.map(cloneStoredTrack) };
    this.persistedRaw = read.raw;
    this.syncDownloadedKeys();

    return buildStatus(migration, read, this.store);
  }

  /**
   * Applique une mutation sur la collection réellement persistée.
   *
   * Pour chaque tentative :
   *
   * 1. relire le stockage ;
   * 2. refuser tout état non écrivable sans l'écraser ;
   * 3. fusionner avec la collection relue ;
   * 4. vérifier que la valeur brute écrite est bien celle relue.
   *
   * Une divergence (écriture concurrente) déclenche une nouvelle tentative à
   * partir de la collection fraîchement relue. Après `MAX_WRITE_ATTEMPTS`, la
   * façade passe en lecture seule et conserve l'erreur.
   */
  private transact<T>(planner: (persisted: StoredTrack[]) => MutationPlan<T>): T {
    for (let attempt = 1; attempt <= MAX_WRITE_ATTEMPTS; attempt += 1) {
      const read = this.store.load();

      if (read.state === 'unavailable') {
        this.failWrite(
          new StoredTrackStorageError('Stockage des téléchargements indisponible.', read.error),
          read.state,
        );
      }

      if (read.state !== 'missing' && read.state !== 'current') {
        this.failWrite(
          new StoredTrackStorageError(
            `Écriture refusée : la donnée persistée est dans l'état ${read.state}.`,
          ),
          read.state,
        );
      }

      if (read.duplicates.length > 0) {
        this.failWrite(
          new StoredTrackStorageError(
            'Écriture refusée : la collection persistée contient des doublons.',
          ),
          read.state,
        );
      }

      const persisted = read.collection.items.map(cloneStoredTrack);
      const plan = planner(persisted);

      if (!plan.changed) {
        this.commitReadSnapshot(read.state, read.raw, persisted);
        return plan.result;
      }

      // Réduit la fenêtre entre la relecture de fusion et l'écriture réelle.
      const guard = this.store.load();

      if (guard.state !== read.state || guard.raw !== read.raw) {
        continue;
      }

      try {
        const saved = this.store.save({ version: 2, items: plan.items });
        const after = this.store.load();

        if (after.state === 'current' && after.raw === JSON.stringify(saved)) {
          this.commitWrittenSnapshot('current', after.raw, saved.items);
          return plan.result;
        }
      } catch (error) {
        this.failWrite(error);
      }
    }

    this.failWrite(
      new StoredTrackStorageError(
        'Écriture concurrente persistante : la collection relue ne correspond pas à la collection écrite.',
      ),
    );
  }

  /**
   * Fige une lecture vérifiée sans réactiver l'écriture.
   *
   * Une opération idempotente (`plan.changed === false`) n'a écrit aucune
   * donnée : elle prouve seulement que la clé est lisible. La disponibilité
   * reste donc inchangée et une erreur `unavailable` transitoire n'est pas
   * effacée, car la capacité d'écriture n'a pas été vérifiée.
   */
  private commitReadSnapshot(
    state: 'missing' | 'current',
    raw: string | null,
    items: readonly StoredTrack[],
  ): void {
    this.applySnapshot(state, raw, items);
    this.syncDownloadedKeys();
  }

  /**
   * Fige une écriture vérifiée et recompose le diagnostic de stockage.
   *
   * Une écriture relue avec succès prouve que le stockage est de nouveau
   * lisible et écrivable : un `unavailable` transitoire ne doit donc pas
   * rester bloqué après la récupération. Le drapeau `readOnly` reste toutefois
   * la seule autorité : si la façade exige une intervention explicite
   * (migration incomplète, état dégradé, échec non résolu), la disponibilité
   * reste `read-only` et l'erreur est conservée.
   */
  private commitWrittenSnapshot(
    state: 'missing' | 'current',
    raw: string | null,
    items: readonly StoredTrack[],
  ): void {
    this.applySnapshot(state, raw, items);

    const readOnly = this.currentStatus.readOnly;
    const status: DownloadedTrackStoreStatus = {
      ...this.currentStatus,
      availability: readOnly ? 'read-only' : 'ready',
    };

    if (!readOnly) {
      delete status.error;
    }

    this.currentStatus = status;
    this.syncDownloadedKeys();
  }

  /** Fige la collection relue et l'état de stockage, sans toucher la disponibilité. */
  private applySnapshot(
    state: 'missing' | 'current',
    raw: string | null,
    items: readonly StoredTrack[],
  ): void {
    this.collection = { version: 2, items: items.map(cloneStoredTrack) };
    this.persistedRaw = raw;
    this.currentStatus = { ...this.currentStatus, storageState: state };
  }

  /**
   * Recopie les clés `library:id` de la collection vers le signal réactif.
   *
   * Une nouvelle `Set` n'est publiée que si le contenu change, afin de ne pas
   * réveiller les consommateurs lors d'une écriture idempotente.
   */
  private syncDownloadedKeys(): void {
    const keys = new Set(this.collection.items.map((item) => audioTrackKey(item.track)));
    const current = this.downloadedKeysSignal();

    if (keys.size === current.size && [...keys].every((key) => current.has(key))) {
      return;
    }

    this.downloadedKeysSignal.set(keys);
  }

  /** Recherche interne par identité composite. */
  private find(track: Pick<AudioTrack, 'library' | 'id'>): StoredTrack | null {
    const key = audioTrackKey(track);

    return this.collection.items.find((item) => audioTrackKey(item.track) === key) ?? null;
  }

  /** Refuse toute mutation lorsque le stockage doit être préservé. */
  private assertWritable(): void {
    if (this.currentStatus.readOnly) {
      throw new StoredTrackStorageError(
        'Téléchargements en lecture seule : les données existantes doivent être conservées.',
      );
    }
  }

  /**
   * Signale un échec d'écriture, bascule en lecture seule et interrompt l'appel.
   *
   * `observed` transmet l'état réellement constaté lorsqu'il est connu, afin
   * que le diagnostic ne continue pas d'annoncer un stockage sain après un
   * échec. Un stockage inaccessible devient `unavailable` ; toute autre
   * anomalie (état non écrivable, doublons, divergence persistante) reste
   * `read-only`. La collection mémoire n'est jamais modifiée ici.
   *
   * Une erreur de validation appelée avant `transact()` ne passe pas ici : elle
   * ne traduit pas un stockage dégradé et ne doit donc pas bloquer les
   * mutations suivantes.
   */
  private failWrite(error: unknown, observed?: StoredTrackStorageState): never {
    const failure =
      error instanceof StoredTrackStorageError
        ? error
        : new StoredTrackStorageError('Écriture des téléchargements impossible.', error);

    const storageState = observed ?? this.currentStatus.storageState;
    const availability: DownloadedTrackStoreAvailability =
      storageState === 'unavailable' ? 'unavailable' : 'read-only';

    this.currentStatus = {
      ...this.currentStatus,
      availability,
      storageState,
      ...(storageState === 'unavailable' ? { backupState: 'unknown' as const } : {}),
      readOnly: true,
      error: failure,
    };

    throw failure;
  }
}

/**
 * Détermine si une écriture est sûre après la migration initiale.
 *
 * Le seul `outcome` ne suffit pas : un backup encore présent, une quarantaine
 * incomplète, une restauration échouée ou une erreur doivent également
 * bloquer les modifications.
 */
function canWrite(
  migration: StoredTrackMigrationResult,
  read: StoredTrackReadResult,
  backupState: DownloadedTrackBackupState,
): boolean {
  return (
    (read.state === 'missing' || read.state === 'current') &&
    read.duplicates.length === 0 &&
    backupState === 'absent' &&
    migration.quarantine.satisfied &&
    migration.outcome !== 'failed' &&
    migration.error === undefined &&
    (migration.restore === undefined || migration.restore.succeeded)
  );
}

/** Résout la présence réelle du backup sans se fier au seul résultat de migration. */
function resolveBackupState(
  read: StoredTrackReadResult,
  store: StoredTrackStore,
): DownloadedTrackBackupState {
  if (read.state === 'unavailable') {
    return 'unknown';
  }

  const presence = store.readBackupPresence();

  if (!presence.known) {
    return 'unknown';
  }

  return presence.present ? 'present' : 'absent';
}

/** Construit le diagnostic exposé par la façade. */
function buildStatus(
  migration: StoredTrackMigrationResult,
  read: StoredTrackReadResult,
  store: StoredTrackStore,
): DownloadedTrackStoreStatus {
  const backupState = resolveBackupState(read, store);
  const readOnly = !canWrite(migration, read, backupState);
  const availability: DownloadedTrackStoreAvailability =
    read.state === 'unavailable' ? 'unavailable' : readOnly ? 'read-only' : 'ready';
  const error = migration.error ?? read.error;

  return {
    availability,
    storageState: read.state,
    migrationOutcome: migration.outcome,
    readOnly,
    backupState,
    quarantineSatisfied: migration.quarantine.satisfied,
    ...(error !== undefined ? { error } : {}),
  };
}

/** Copie une entrée pour ne jamais exposer la collection interne mutable. */
function cloneStoredTrack(item: StoredTrack): StoredTrack {
  return {
    track: { ...item.track },
    ...(item.display !== undefined ? { display: { ...item.display } } : {}),
    ...(item.addedAt !== undefined ? { addedAt: item.addedAt } : {}),
  };
}
