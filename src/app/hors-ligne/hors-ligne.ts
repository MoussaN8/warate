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

  isCurrentPlaying(preche: Preche): boolean {
    return this.audioService.isCurrentTrack(toAudioTrack(preche));
  }

  async removeDownload(event: Event, preche: Preche): Promise<void> {
    event.stopPropagation();
    await this.downloadService.removeDownload(preche);
  }
}
