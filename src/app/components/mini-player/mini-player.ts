import { AsyncPipe } from '@angular/common';
import { Component, inject } from '@angular/core';

import { TrackActions, TrackActionsRegistry } from '../../audio/track-actions';
import { AudioTrack, audioTrackKey } from '../../model/audio-track.model';
import { AudioService } from '../../services/audio';

@Component({
  selector: 'app-mini-player',
  imports: [AsyncPipe],
  templateUrl: './mini-player.html',
  styleUrl: './mini-player.css',
})
export class MiniPlayerComponent {
  public audioService = inject(AudioService);
  private readonly trackActions = inject(TrackActionsRegistry);

  /** Actions disponibles pour la bibliothèque, ou `null` si elle n'en fournit pas. */
  actionsFor(library: AudioTrack['library']): TrackActions | null {
    return this.trackActions.for(library);
  }

  /** Identité composite de la piste, pour rattacher une erreur à la bonne piste. */
  trackKey(track: AudioTrack): string {
    return audioTrackKey(track);
  }

  /** Lance un téléchargement sans laisser de rejet non géré. */
  download(actions: TrackActions, track: AudioTrack): void {
    try {
      void actions.download(track).catch((error) => {
        console.error('Erreur de téléchargement :', error);
      });
    } catch (error) {
      console.error('Erreur de téléchargement :', error);
    }
  }

  //on formate le temps
  formatTime(seconds: number): string {
    if (!seconds || isNaN(seconds)) return '0:00';
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  }
}
