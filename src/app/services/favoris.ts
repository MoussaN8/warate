import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { audioTrackKey } from '../model/audio-track.model';
import { Preche } from '../model/preche.model';
import { StoredTrack, StoredTrackCollection } from '../model/stored-track.model';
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
 * Service des favoris de la bibliothèque Prêches.
 *
 * L'API publique reste centrée sur `Preche` afin de ne pas modifier les
 * composants existants. Le stockage interne est délégué à `StoredTrackStore`,
 * qui prend en charge la version 2, la migration des anciennes listes, la
 * déduplication, la quarantaine et les backups.
 *
 * La collection complète est conservée en mémoire : les entrées appartenant à
 * d'autres bibliothèques ne sont jamais supprimées lors d'une modification des
 * favoris Prêches.
 *
 * `toggleFavoris()` relit la collection persistée avant chaque écriture et ne
 * modifie que la clé concernée : un ajout concurrent dans un autre onglet ne
 * peut donc pas être écrasé par une collection mémoire périmée.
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
  }

  /**
   * Ajoute ou retire un prêche des favoris.
   *
   * La décision est calculée sur la collection réellement persistée, jamais
   * sur la seule collection mémoire : les favoris ajoutés ou retirés par un
   * autre onglet sont ainsi préservés. L'écriture est vérifiée par relecture
   * et retentée sur une collection fraîche en cas de divergence. L'état
   * interne et le `BehaviorSubject` ne sont mis à jour qu'après une écriture
   * réussie : en cas d'échec, aucune fausse confirmation n'est émise.
   */
  toggleFavoris(preche: Preche): void {
    if (this.readOnly) {
      throw new StoredTrackStorageError(
        'Favoris en lecture seule : les données existantes doivent être conservées.',
      );
    }

    const stored = toStoredTrackFromPreche(preche);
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

    if (changed) {
      this.favorisSubject.next(this.toPreches(this.collection));
    }

    return changed;
  }

  /** Indique si le prêche correspond à un favori enregistré. */
  isFavoris(preche: Preche): boolean {
    const key = audioTrackKey(toStoredTrackFromPreche(preche).track);

    return this.collection.items.some((item) => audioTrackKey(item.track) === key);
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
    this.favorisSubject.next(this.toPreches(this.collection));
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
