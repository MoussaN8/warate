import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { Preche } from '../model/preche.model';

export type CachedAudioLookup =
  | { status: 'found'; blob: Blob }
  | { status: 'missing' }
  | { status: 'unavailable' };

@Injectable({
  providedIn: 'root',
})
export class DownloadService {
  //on définit le cache l'espace où sera stocké les téléchargements
  private readonly CACHE_NAME = 'audio-preches-cache';
  private readonly STORAGE_KEY = 'warate_downloads';

  private downloadedBehavioSubject = new BehaviorSubject<Preche[]>(this.listPrecheDownloaded());
  downloadedPreche$ = this.downloadedBehavioSubject.asObservable();

  // Charger la liste des prêches téléchargés sauvegardée dans localStorage
  listPrecheDownloaded(): Preche[] {
    try {
      const list = localStorage.getItem(this.STORAGE_KEY);
      const parsed: unknown = list ? JSON.parse(list) : [];
      return Array.isArray(parsed) ? (parsed as Preche[]) : [];
    } catch (error) {
      console.error('Erreur de lecture des téléchargements :', error);
      return [];
    }
  }

  //enregistrer l'audio au niveau du cache; permettre le telechargement
  async downloadPreche(preche: Preche): Promise<void> {
    if (!this.isCacheSupported()) {
      alert('Votre navigateur ne prend pas en charge le stockage hors-ligne.');
      return;
    }

    try {
      const cache = await caches.open(this.CACHE_NAME);
      // Ne pas refetcher un fichier déjà présent dans le cache.
      const existing = await cache.match(preche.audioUrl);
      if (!existing) {
        await cache.add(preche.audioUrl);
      }

      // Les métadonnées ne sont annoncées qu'après leur persistance réussie.
      if (!this.addToLocalState(preche)) {
        console.error(
          "Impossible d'enregistrer les métadonnées du téléchargement dans le stockage local.",
        );
        // Le fichier est dans le cache mais l'état local n'a pas pu être établi :
        // on annule l'entrée de cache pour rester cohérent.
        await this.safeDeleteCachedAudio(cache, preche);
      }
    } catch (error) {
      console.error('Erreur lors du téléchargement :', error);
      // Le nettoyage ne doit jamais faire rejeter downloadPreche().
      this.safeRemoveFromLocalState(preche);
    }
  }

  // Supprimer du cache et du localStorage
  async removeDownload(preche: Preche): Promise<void> {
    if (this.isCacheSupported()) {
      try {
        const cache = await caches.open(this.CACHE_NAME);
        await cache.delete(preche.audioUrl);
      } catch (error) {
        console.error('Erreur lors de la suppression du cache :', error);
      }
    }

    // L'entrée locale est retirée même si le cache est indisponible.
    this.removeFromLocalState(preche);
  }

  isDownloaded(preche: Preche): boolean {
    return this.downloadedBehavioSubject.value.some((p) => p.id === preche.id);
  }

  /**
   * Vérifie la présence réelle du fichier dans Cache API et retourne son Blob.
   *
   * - `found` : le fichier existe et peut être lu ;
   * - `missing` : le fichier est absent du cache (métadonnées obsolètes) ;
   * - `unavailable` : le cache ou la réponse ne peut pas être lu.
   */
  async getCachedAudio(preche: Preche): Promise<CachedAudioLookup> {
    if (!this.isCacheSupported()) {
      return { status: 'unavailable' };
    }

    try {
      const cache = await caches.open(this.CACHE_NAME);
      const response = await cache.match(preche.audioUrl);

      if (!response) {
        return { status: 'missing' };
      }

      const blob = await response.blob();
      return { status: 'found', blob };
    } catch (error) {
      console.error('Erreur de lecture du cache audio :', error);
      return { status: 'unavailable' };
    }
  }

  private isCacheSupported(): boolean {
    return typeof caches !== 'undefined' && typeof caches.open === 'function';
  }

  private addToLocalState(preche: Preche): boolean {
    const current = this.downloadedBehavioSubject.value;

    if (current.some((p) => p.id === preche.id)) {
      return true;
    }

    const updated = [...current, preche];

    // Ne jamais annoncer un téléchargement dont les métadonnées n'ont pas
    // pu être persistées.
    if (!this.persistLocalState(updated)) {
      return false;
    }

    this.downloadedBehavioSubject.next(updated);
    return true;
  }

  private removeFromLocalState(preche: Preche): boolean {
    const current = this.downloadedBehavioSubject.value;
    const updated = current.filter((p) => p.id !== preche.id);

    if (updated.length === current.length) {
      return true;
    }

    // La suppression est toujours reflétée en mémoire : le fichier ne doit
    // plus être annoncé comme disponible, même si la persistance échoue.
    const persisted = this.persistLocalState(updated);
    this.downloadedBehavioSubject.next(updated);
    return persisted;
  }

  private persistLocalState(list: Preche[]): boolean {
    try {
      localStorage.setItem(this.STORAGE_KEY, JSON.stringify(list));
      return true;
    } catch (error) {
      console.error('Erreur d’écriture des téléchargements :', error);
      return false;
    }
  }

  /**
   * Nettoyage sûr après un échec de téléchargement : ne doit jamais lever.
   */
  private safeRemoveFromLocalState(preche: Preche): void {
    try {
      this.removeFromLocalState(preche);
    } catch (error) {
      console.error('Erreur lors du nettoyage des téléchargements :', error);
    }
  }

  /**
   * Annule l'entrée de cache lorsqu'elle n'a pas pu être associée à un état
   * local valide. Ne doit jamais lever.
   */
  private async safeDeleteCachedAudio(cache: Cache, preche: Preche): Promise<void> {
    try {
      await cache.delete(preche.audioUrl);
    } catch (error) {
      console.error("Erreur lors de l'annulation du téléchargement en cache :", error);
    }
  }
}
