import { Component, inject } from '@angular/core';
import { DownloadService } from '../services/download-service';
import { AsyncPipe, NgClass } from '@angular/common';
import { AudioService } from '../services/audio';
import { Preche } from '../model/preche.model';
import { BottomNavComponent } from '../components/bottom-nav/bottom-nav';
import { PrechePlayer } from '../audio/preche-player';
import { toAudioTrack } from '../audio/adapters/preche.adapter';

@Component({
  selector: 'app-hors-ligne',
  imports: [AsyncPipe, NgClass, BottomNavComponent],
  templateUrl: './hors-ligne.html',
  styleUrl: './hors-ligne.css',
})
export class HorsLigne {
  downloadService = inject(DownloadService);
  audioService = inject(AudioService);
  private prechePlayer = inject(PrechePlayer);

  play(preche: Preche): void {
    this.prechePlayer.play(preche);
  }

  /**
   * Demarrage de la lecture via clavier (Entrée/Espace) sur une carte.
   * Les evenements issus d'un controle imbrique sont ignores.
   */
  onCardKeydown(event: KeyboardEvent, preche: Preche): void {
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

    this.play(preche);
  }

  isCurrentPlaying(preche: Preche): boolean {
    return this.audioService.isCurrentTrack(toAudioTrack(preche));
  }

  async removeDownload(event: Event, preche: Preche): Promise<void> {
    event.stopPropagation();
    await this.downloadService.removeDownload(preche);
  }

  /**
   * Indique si le stockage des téléchargements est indisponible.
   *
   * En cas de panne du stockage, le flux `downloadedPreche$` ne peut plus être
   * alimenté : sans ce garde-fou, la zone de liste n'est pas rendue du tout.
   * On distingue donc l'indisponibilité de la liste vide réelle.
   */
  get isStorageUnavailable(): boolean {
    return this.downloadService.storageStatus.availability === 'unavailable';
  }
}
