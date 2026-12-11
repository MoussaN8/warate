import { Injectable, signal, Signal } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { AudioLibrary, AudioTrack, audioTrackKey } from '../model/audio-track.model';
import { Preche } from '../model/preche.model';
import {
  StoredTrack,
  StoredTrackCollection,
  StoredTrackDisplay,
} from '../model/stored-track.model';
import { toStoredTrackFromPreche } from '../storage/stored-track.mapper';
import {
  StoredTrackMigrationResult,
  StoredTrackReadResult,
  StoredTrackStorageError,
  StoredTrackStore,
} from '../storage/stored-track.store';

/** Clé localStorage historique des favoris. */
export const FAVORIS_STORAGE_KEY = 'warate_favoris';

/** Nombre maximal de tentatives de fusion avant de basculer en lecture seule. */
const MAX_WRITE_ATTEMPTS = 3;

/**
 * Service des favoris de toutes les bibliothèques.
 *
 * L'API historique reste centrée sur `Preche` afin de ne pas modifier les
 * composants existants ; elle est désormais un simple wrapper de l'API
 * générique `toggleTrack()` / `isTrackFavorite()`. Le stockage interne est
 * délégué à `StoredTrackStore`, qui prend en charge la version 2, la migration
 * des anciennes listes, la déduplication, la quarantaine et les backups.
 *
 * La collection complète est conservée en mémoire : les entrées appartenant à
 * d'autres bibliothèques ne sont jamais supprimées lors d'une modification.
 *
 * `toggleTrack()` (comme `toggleFavoris()`) relit la collection persistée avant
 * chaque écriture et ne modifie que la clé concernée : un ajout concurrent
 * dans un autre onglet ne peut donc pas être écrasé par une collection mémoire
 * périmée. Toute l'identité passe par `audioTrackKey()` (`library:id`), jamais
 * par le seul `id`.
 * `syncFromExternalStorage()` intègre passivement une écriture externe sans
 * jamais écrire ni migrer.
 */
@Injectable({
  providedIn: 'root',
})
export class FavorisService {
  private readonly store = new StoredTrackStore(FAVORIS_STORAGE_KEY);
  private collection: StoredTrackCollection = { version: 2, items: [] };
  private readOnly = false;

  /** Dernière valeur brute observée sous la clé principale. */
  private persistedRaw: string | null = null;

  private readonly favorisSubject: BehaviorSubject<Preche[]>;
  favorisWarate$: Observable<Preche[]>;

  /** Clés `library:id` des favoris persistés, sous forme de signal réactif. */
  private readonly favoriteKeysState = signal<ReadonlySet<string>>(new Set<string>());

  /**
   * Signal des clés favorites.
   *
   * Il est recalculé après chaque écriture vérifiée et après chaque
   * synchronisation externe, afin que les actions du mini-player réagissent
   * sans dépendre de la liste `Preche[]` ni d'un changement de piste.
   */
  readonly favoriteKeys: Signal<ReadonlySet<string>> = this.favoriteKeysState.asReadonly();

  constructor() {
    const migration = this.store.migrate();
    const read = this.store.load();
    // Une collection V2 vide reste valide : seul l'état décide de la source.
    // Après un échec de migration, la relecture réelle fait foi : une liste
    // legacy encore lisible est conservée en lecture seule, mais un état
    // invalide, corrompu ou indisponible ne réexpose pas l'ancienne conversion.
    const source =
      migration.outcome === 'failed' || read.state === 'current'
        ? read.collection
        : migration.collection;

    this.collection = { version: 2, items: [...source.items] };
    this.persistedRaw = read.raw;
    this.readOnly = !this.canWrite(migration, read);

    const initial = this.toPreches(this.collection);
    this.favorisSubject = new BehaviorSubject<Preche[]>(initial);
    this.favorisWarate$ = this.favorisSubject.asObservable();
    this.publishFavoriteKeys();
  }

  /**
   * Ajoute ou retire un prêche des favoris.
   *
   * Wrapper historique de l'écriture générique : aucune mécanique de stockage
   * n'est dupliquée ici.
   */
  toggleFavoris(preche: Preche): void {
    this.toggleStoredTrack(toStoredTrackFromPreche(preche));
  }

  /**
   * Ajoute ou retire une piste générique des favoris.
   *
   * `display` est conservé tel quel dans l'entrée stockée ; il ne participe
   * jamais à l'identité, portée exclusivement par `audioTrackKey(track)`.
   */
  toggleTrack(track: AudioTrack, display?: StoredTrackDisplay): void {
    const stored: StoredTrack = display === undefined ? { track } : { track, display };
    this.toggleStoredTrack(stored);
  }

  /**
   * Écriture commune aux deux API.
   *
   * La décision est calculée sur la collection réellement persistée, jamais
   * sur la seule collection mémoire : les favoris ajoutés ou retirés par un
   * autre onglet sont ainsi préservés. L'écriture est vérifiée par relecture
   * et retentée sur une collection fraîche en cas de divergence. L'état
   * interne et le `BehaviorSubject` ne sont mis à jour qu'après une écriture
   * réussie : en cas d'échec, aucune fausse confirmation n'est émise.
   */
  private toggleStoredTrack(stored: StoredTrack): void {
    if (this.readOnly) {
      throw new StoredTrackStorageError(
        'Favoris en lecture seule : les données existantes doivent être conservées.',
      );
    }

    const key = audioTrackKey(stored.track);
    let lastError: unknown;

    for (let attempt = 1; attempt <= MAX_WRITE_ATTEMPTS; attempt += 1) {
      const read = this.store.load();

      if (read.state === 'unavailable') {
        this.readOnly = true;
        throw new StoredTrackStorageError('Stockage des favoris indisponible.', read.error);
      }

      if (read.state !== 'missing' && read.state !== 'current') {
        this.readOnly = true;
        throw new StoredTrackStorageError(
          `Écriture refusée : la donnée persistée est dans l'état ${read.state}.`,
        );
      }

      if (read.duplicates.length > 0) {
        this.readOnly = true;
        throw new StoredTrackStorageError(
          'Écriture refusée : la collection persistée contient des doublons.',
        );
      }

      const persisted = read.collection.items;
      const exists = persisted.some((item) => audioTrackKey(item.track) === key);
      const items = exists
        ? persisted.filter((item) => audioTrackKey(item.track) !== key)
        : [...persisted, stored];

      // Réduit la fenêtre entre la relecture de fusion et l'écriture réelle.
      const guard = this.store.load();

      if (guard.state !== read.state || guard.raw !== read.raw) {
        continue;
      }

      try {
        const saved = this.store.save({ version: 2, items });
        const after = this.store.load();

        if (after.state === 'current' && after.raw === JSON.stringify(saved)) {
          this.commit(saved, after.raw);
          return;
        }
      } catch (error) {
        lastError = error;
      }
    }

    this.readOnly = true;
    throw new StoredTrackStorageError(
      'Écriture concurrente persistante : la collection relue ne correspond pas à la collection écrite.',
      lastError,
    );
  }

  /**
   * Indique si la clé principale diffère de la dernière valeur connue.
   *
   * Un stockage inaccessible est signalé comme une modification externe, car
   * l'état courant ne peut plus être garanti.
   */
  hasExternalChanges(): boolean {
    const read = this.store.load();

    if (read.state === 'unavailable') {
      return true;
    }

    return read.raw !== this.persistedRaw;
  }

  /**
   * Intègre passivement une écriture réalisée par un autre onglet.
   *
   * Aucune migration, quarantaine, restauration ou écriture n'est effectuée :
   * la collection mémoire et le flux public sont simplement actualisés à
   * partir d'une clé principale saine. Un stockage inaccessible, un état
   * dégradé, un backup présent ou des doublons conservent le dernier état
   * connu de l'onglet.
   *
   * Le mode lecture seule n'est jamais modifié ici : comme pour les
   * téléchargements, seule la migration initiale ou un échec d'écriture réel
   * fait autorité sur la possibilité d'écrire.
   *
   * @returns `true` lorsque la collection persistée a réellement changé.
   */
  syncFromExternalStorage(): boolean {
    const read = this.store.load();

    if (read.state === 'unavailable') {
      return false;
    }

    const presence = this.store.readBackupPresence();

    if (
      (read.state !== 'current' && read.state !== 'missing') ||
      read.duplicates.length > 0 ||
      !presence.known ||
      presence.present
    ) {
      return false;
    }

    const changed = read.raw !== this.persistedRaw;

    this.collection = { version: 2, items: [...read.collection.items] };
    this.persistedRaw = read.raw;
    this.publishFavoriteKeys();

    if (changed) {
      this.favorisSubject.next(this.toPreches(this.collection));
    }

    return changed;
  }

  /** Indique si le prêche correspond à un favori enregistré. */
  isFavoris(preche: Preche): boolean {
    return this.isTrackFavorite(toStoredTrackFromPreche(preche).track);
  }

  /**
   * Indique si la piste correspond à un favori enregistré.
   *
   * L'identité est `library:id` : un prêche et une khassida partageant le même
   * `id` restent deux favoris distincts.
   */
  isTrackFavorite(track: Pick<AudioTrack, 'library' | 'id'>): boolean {
    return this.favoriteKeysState().has(audioTrackKey(track));
  }

  /**
   * Liste les favoris persistés, éventuellement filtrés par bibliothèque.
   *
   * Prépare la consultation multi-bibliothèques (phase E) sans encore modifier
   * la page Favoris. Les entrées retournées sont des copies superficielles :
   * un appelant ne peut pas muter la collection interne.
   */
  listFavoriteTracks(library?: AudioLibrary): StoredTrack[] {
    const items =
      library === undefined
        ? this.collection.items
        : this.collection.items.filter((item) => item.track.library === library);

    return items.map((item) => ({
      ...item,
      track: { ...item.track },
      ...(item.display === undefined ? {} : { display: { ...item.display } }),
    }));
  }

  /**
   * Indique si le stockage des favoris est en lecture seule.
   *
   * Accesseur en lecture seule uniquement : la logique métier (migration,
   * écriture, fusion, backup) n'est pas modifiée. Il permet à l'interface de
   * distinguer une liste vide réelle d'un état indisponible ou dégradé.
   */
  get isReadOnly(): boolean {
    return this.readOnly;
  }

  /** Liste publique des favoris Prêches. */
  getFavoris(): Preche[] {
    return this.favorisSubject.value;
  }

  /** Fige une écriture vérifiée et publie la nouvelle projection. */
  private commit(collection: StoredTrackCollection, raw: string | null): void {
    this.collection = { version: 2, items: [...collection.items] };
    this.persistedRaw = raw;
    this.readOnly = false;
    this.publishFavoriteKeys();
    this.favorisSubject.next(this.toPreches(this.collection));
  }

  /** Recalcule le signal des clés favorites à partir de la collection courante. */
  private publishFavoriteKeys(): void {
    this.favoriteKeysState.set(
      new Set(this.collection.items.map((item) => audioTrackKey(item.track))),
    );
  }

  /**
   * Détermine si une écriture est sûre après la migration initiale.
   *
   * Le seul `outcome` ne suffit pas : un backup encore présent, une quarantaine
   * incomplète, une restauration échouée ou une erreur doivent également
   * bloquer les modifications.
   */
  private canWrite(migration: StoredTrackMigrationResult, read: StoredTrackReadResult): boolean {
    return (
      (read.state === 'missing' || read.state === 'current') &&
      read.duplicates.length === 0 &&
      !migration.backup.present &&
      migration.quarantine.satisfied &&
      migration.outcome !== 'failed' &&
      migration.error === undefined &&
      (migration.restore === undefined || migration.restore.succeeded)
    );
  }

  /** Convertit la collection interne en liste publique de prêches. */
  private toPreches(collection: StoredTrackCollection): Preche[] {
    return collection.items
      .filter((item) => item.track.library === 'preches')
      .map((item) => this.toPreche(item));
  }

  /**
   * Reconstruit un `Preche` à partir d'une entrée stockée.
   *
   * Les champs d'affichage absents sont remplacés par une chaîne vide afin de
   * conserver un contrat `Preche` complet pour les composants existants.
   */
  private toPreche(item: StoredTrack): Preche {
    return {
      id: item.track.id,
      audioUrl: item.track.audioUrl,
      titre: item.track.titre,
      imageUrl: item.track.imageUrl ?? '',
      oustaz: item.display?.author ?? item.track.interprete ?? '',
      theme: item.display?.category ?? '',
      duree: item.display?.duration ?? '',
    };
  }
}
