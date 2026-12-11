import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';

import { TrackActions, TrackActionsRegistry } from '../../audio/track-actions';
import { PrecheTrackCatalog } from '../../audio/preche-track-catalog';
import { LibraryTrackCatalog } from '../../audio/library-track-catalog';
import { MediaArtwork } from '../media-artwork/media-artwork';
import { AudioTrack } from '../../model/audio-track.model';
import { StoredTrackDisplay } from '../../model/stored-track.model';
import { AudioService } from '../../services/audio';
import { FullAudioPlayerService } from '../../services/full-audio-player.service';

const LIBRARY_LABELS: Record<AudioTrack['library'], string> = {
  preches: 'Prêches',
  khassidas: 'Khassidas',
  taissir: 'Taissir',
};

@Component({
  selector: 'app-audio-player',
  imports: [MediaArtwork],
  templateUrl: './audio-player.html',
  styleUrl: './audio-player.css',
})
export class AudioPlayerComponent {
  public audioService = inject(AudioService);
  private readonly trackActionsRegistry = inject(TrackActionsRegistry);
  readonly overlayService = inject(FullAudioPlayerService);
  private readonly precheCatalog = inject(PrecheTrackCatalog);
  private readonly libraryCatalog = inject(LibraryTrackCatalog);

  readonly currentTrack = toSignal(this.audioService.currentTrack$, { initialValue: null });
  readonly isPlaying = toSignal(this.audioService.isPlaying$, { initialValue: false });
  readonly currentTime = toSignal(this.audioService.currentTime$, { initialValue: 0 });
  readonly duration = toSignal(this.audioService.duration$, { initialValue: 0 });

  readonly progressPercent = computed(() => {
    const duration = this.duration();
    const current = this.currentTime();
    if (!Number.isFinite(duration) || duration <= 0) return 0;
    return Math.min(100, Math.max(0, (current / duration) * 100));
  });

  readonly isCurrentFavorite = computed(() => {
    const track = this.currentTrack();
    if (track === null) return false;
    const actions = this.trackActionsRegistry.for(track.library);
    return actions === null ? false : actions.isFavoriteSignal(track)();
  });

  readonly isCurrentDownloaded = computed(() => {
    const track = this.currentTrack();
    if (track === null) return false;
    const actions = this.trackActionsRegistry.for(track.library);
    return actions === null ? false : actions.isDownloadedSignal(track)();
  });

  readonly display = computed<StoredTrackDisplay | null>(() => {
    const track = this.currentTrack();
    if (track === null) return null;
    if (track.library === 'preches') {
      const preche = this.precheCatalog.get(track);
      if (preche === null) return null;
      return { author: preche.oustaz, duration: preche.duree, category: preche.theme };
    }
    const projection = this.libraryCatalog.get(track);
    return projection === null ? null : projection.display;
  });

  readonly libraryLabel = computed(() => {
    const track = this.currentTrack();
    return track === null ? '' : LIBRARY_LABELS[track.library];
  });

  readonly authorLabel = computed(() => {
    const track = this.currentTrack();
    if (track === null) return '';
    return this.display()?.author ?? track.interprete ?? '';
  });

  readonly recitantLabel = computed(() => this.currentTrack()?.interprete ?? '');

  readonly versionLabel = computed(() => this.display()?.recordingLabel ?? '');

  menuOpen = false;

  actionsFor(library: AudioTrack['library']): TrackActions | null {
    return this.trackActionsRegistry.for(library);
  }

  closePlayer(): void {
    this.overlayService.closePlayer();
  }

  togglePlayPause(): void {
    this.audioService.togglePlayPause();
  }

  seekTo(seconds: number): void {
    this.audioService.seekTo(seconds);
  }

  skipBack10(): void {
    this.audioService.seekTo(Math.max(0, this.currentTime() - 10));
  }

  skipForward10(): void {
    const duration = this.duration();
    const target = this.currentTime() + 10;
    this.audioService.seekTo(duration > 0 ? Math.min(target, duration) : target);
  }

  toggleFavorite(actions: TrackActions, track: AudioTrack): void {
    try {
      actions.toggleFavorite(track);
    } catch (error) {
      console.error('Erreur lors de la mise à jour des favoris :', error);
    }
  }

  async download(actions: TrackActions, track: AudioTrack): Promise<void> {
    try {
      await actions.download(track);
    } catch (error) {
      console.error('Erreur lors du téléchargement :', error);
    }
  }

  formatTime(seconds: number): string {
    if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
    const total = Math.floor(seconds);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  }
}
