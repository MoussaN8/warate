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
const STORAGE_KEY = 'warate_favoris';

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
 */
@Injectable({
  providedIn: 'root',
})
export class FavorisService {
  private readonly store = new StoredTrackStore(STORAGE_KEY);
  private collection: StoredTrackCollection = { version: 2, items: [] };
  private readOnly = false;
  private readonly favorisSubject: BehaviorSubject<Preche[]>;
  favorisWarate$: Observable<Preche[]>;

  constructor() {
    const migration = this.store.migrate();
    const read = this.store.load();
    // Une collection V2 vide reste valide : seul l'état décide de la source.
    const source = read.state === 'current' ? read.collection : migration.collection;

    this.collection = { version: 2, items: [...source.items] };
    this.readOnly = !this.canWrite(migration, read);

    const initial = this.toPreches(this.collection);
    this.favorisSubject = new BehaviorSubject<Preche[]>(initial);
    this.favorisWarate$ = this.favorisSubject.asObservable();
  }

  /**
   * Ajoute ou retire un prêche des favoris.
   *
   * L'état interne et le `BehaviorSubject` ne sont mis à jour qu'après une
   * écriture réussie. En cas d'échec, aucune fausse confirmation n'est émise.
   */
  toggleFavoris(preche: Preche): void {
    if (this.readOnly) {
      throw new StoredTrackStorageError(
        'Favoris en lecture seule : les données existantes doivent être conservées.',
      );
    }

    const stored = toStoredTrackFromPreche(preche);
    const key = audioTrackKey(stored.track);
    const exists = this.collection.items.some((item) => audioTrackKey(item.track) === key);
    const items = exists
      ? this.collection.items.filter((item) => audioTrackKey(item.track) !== key)
      : [...this.collection.items, stored];

    const saved = this.store.save({ version: 2, items });

    this.collection = saved;
    this.favorisSubject.next(this.toPreches(saved));
  }

  /** Indique si le prêche correspond à un favori enregistré. */
  isFavoris(preche: Preche): boolean {
    const key = audioTrackKey(toStoredTrackFromPreche(preche).track);

    return this.collection.items.some((item) => audioTrackKey(item.track) === key);
  }

  /** Liste publique des favoris Prêches. */
  getFavoris(): Preche[] {
    return this.favorisSubject.value;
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
