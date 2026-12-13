import { Component, computed, inject, signal } from '@angular/core';
import { AsyncPipe, NgClass } from '@angular/common';
import { AudioService } from '../services/audio';
import { AudioLibrary, audioTrackKey } from '../model/audio-track.model';
import { Preche } from '../model/preche.model';
import { StoredTrack } from '../model/stored-track.model';
import { DownloadService } from '../services/download-service';
import { BottomNavComponent } from '../components/bottom-nav/bottom-nav';
import { ContactSection } from '../contact/contact-section';
import { MediaArtwork } from '../components/media-artwork/media-artwork';
import { PrechePlayer } from '../audio/preche-player';
import { LibraryTrackCatalog } from '../audio/library-track-catalog';
import { LibraryPlayer } from '../audio/library-player';

@Component({
  selector: 'app-hors-ligne',
  imports: [AsyncPipe, NgClass, BottomNavComponent, MediaArtwork, ContactSection],
  templateUrl: './hors-ligne.html',
  styleUrl: './hors-ligne.css',
})
export class HorsLigne {
  downloadService = inject(DownloadService);
  audioService = inject(AudioService);
  private prechePlayer = inject(PrechePlayer);
  private readonly libraryCatalog = inject(LibraryTrackCatalog);
  private readonly libraryPlayer = inject(LibraryPlayer);

  /** Relance la résolution de la liste après un rechargement demandé. */
  private readonly reloadToken = signal(0);

  /** Téléchargements des bibliothèques Prêches, Khassidas et Taissir. */
  readonly downloads = computed<StoredTrack[]>(() => {
    // Lecture inconditionnelle des signaux : le computed doit dépendre de
    // `downloadedKeys` même quand la liste est vide, sinon aucune dépendance
    // réactive n'est enregistrée et la liste resterait figée.
    const keys = this.downloadService.downloadedKeys();
    const unavailable = this.downloadService.storageStatus.availability === 'unavailable';

    // Le token relance la relecture de la liste lors d'un rechargement demandé.
    this.reloadToken();

    if (unavailable) {
      return [];
    }

    return this.downloadService
      .listDownloaded()
      .filter((download) => keys.has(audioTrackKey(download.track)));
  });

  play(stored: StoredTrack): void {
    const track = stored.track;

    if (track.library === 'preches') {
      this.prechePlayer.play(this.toPreche(stored));
      return;
    }

    // La projection en mémoire n'existe qu'après une lecture dans la session
    // courante. Après un rechargement (notamment hors connexion), on la
    // reconstruit depuis les métadonnées persistées du téléchargement :
    // titre, récitant, couverture et durée restent ainsi disponibles.
    const projection = this.libraryCatalog.get(track) ?? {
      track,
      display: stored.display ?? {},
    };

    this.libraryPlayer.play(projection);
  }

  /**
   * Demarrage de la lecture via clavier (Entrée/Espace) sur une carte.
   * Les evenements issus d'un controle imbrique sont ignores.
   */
  onCardKeydown(event: KeyboardEvent, stored: StoredTrack): void {
    if (event.target !== event.currentTarget) {
      return;
    }

    if (event.key !== 'Enter' && event.key !== ' ') {
      return;
    }

    if (event.key === ' ') {
      // Espace : preventDefault evite le scroll de page.
      event.preventDefault();
    }

    this.play(stored);
  }

  isCurrentPlaying(stored: StoredTrack): boolean {
    return this.audioService.isCurrentTrack(stored.track);
  }

  async removeDownload(event: Event, stored: StoredTrack): Promise<void> {
    event.stopPropagation();
    await this.downloadService.removeTrack(stored.track);
  }

  /** Relance la résolution de la liste des téléchargements. */
  retryDownloads(): void {
    this.reloadToken.update((token) => token + 1);
  }

  /**
   * Indique si le stockage des téléchargements est indisponible.
   *
   * En cas de panne du stockage, le flux ne peut plus être alimenté : sans ce
   * garde-fou, la zone de liste n'est pas rendue du tout. On distingue donc
   * l'indisponibilité de la liste vide réelle.
   */
  get isStorageUnavailable(): boolean {
    return this.downloadService.storageStatus.availability === 'unavailable';
  }

  /** Libellé lisible de la bibliothèque d'origine d'une piste. */
  libraryLabel(library: AudioLibrary): string {
    if (library === 'preches') {
      return 'Prêches';
    }
    if (library === 'khassidas') {
      return 'Khassidas';
    }
    if (library === 'taissir') {
      return 'Taissir';
    }
    return library;
  }

  /** Reconstruit un `Preche` historique à partir d'une entrée générique stockée. */
  private toPreche(stored: StoredTrack): Preche {
    const track = stored.track;

    return {
      id: track.id,
      audioUrl: track.audioUrl,
      titre: track.titre,
      imageUrl: track.imageUrl ?? '',
      oustaz: stored.display?.author ?? track.interprete ?? '',
      theme: stored.display?.category ?? '',
      duree: stored.display?.duration ?? '',
    };
  }
}
