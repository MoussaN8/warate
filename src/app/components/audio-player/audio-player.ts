import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';

import { TrackActions, TrackActionsRegistry } from '../../audio/track-actions';
import { PrecheTrackCatalog } from '../../audio/preche-track-catalog';
import { LibraryTrackCatalog } from '../../audio/library-track-catalog';
import { MediaArtwork } from '../media-artwork/media-artwork';
import { AudioTrack, audioTrackKey } from '../../model/audio-track.model';
import { createDownloadFailure, DownloadOutcomeFailure } from '../../model/download-outcome.model';
import { StoredTrackDisplay } from '../../model/stored-track.model';
import { AudioService } from '../../services/audio';
import { DownloadService } from '../../services/download-service';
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
  private readonly downloads = inject(DownloadService);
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

  /**
   * Dernier état publié par le moteur de téléchargement.
   *
   * La progression (octets reçus / taille annoncée) n'est disponible que via
   * ce signal : le lecteur peut ainsi afficher un chargement visible pendant
   * un transfert long, au lieu de laisser croire que le clic n'a rien fait.
   */
  readonly downloadState = this.downloads.downloadState;

  /** Pistes dont un téléchargement a été lancé depuis ce lecteur. */
  private readonly downloadingKeys = signal<ReadonlySet<string>>(new Set<string>());

  /** Erreurs de téléchargement indexées par piste (`library:id`). */
  private readonly downloadErrors = signal<ReadonlyMap<string, DownloadOutcomeFailure>>(
    new Map<string, DownloadOutcomeFailure>(),
  );

  /** Indique si la piste courante est en cours de téléchargement. */
  readonly isCurrentDownloading = computed(() => {
    const track = this.currentTrack();
    if (track === null) return false;

    const key = audioTrackKey(track);
    if (this.downloadingKeys().has(key)) return true;

    // Un transfert lancé depuis un autre composant (mini-player) est reflété
    // par le dernier état publié du moteur.
    const state = this.downloadState();
    return (
      state !== null &&
      state.trackKey === key &&
      (state.phase === 'queued' || state.phase === 'downloading')
    );
  });

  /** Progression en pourcentage de la piste courante, ou `null` si inconnue. */
  readonly downloadProgressPercent = computed<number | null>(() => {
    const track = this.currentTrack();
    if (track === null) return null;

    const state = this.downloadState();
    if (state === null || state.trackKey !== audioTrackKey(track)) return null;
    if (state.phase !== 'downloading' || state.total === null || state.total <= 0) return null;

    return Math.min(100, Math.max(0, Math.floor((state.loaded / state.total) * 100)));
  });

  /** Libellé de progression affiché pendant le téléchargement. */
  readonly downloadProgressLabel = computed(() => {
    const percent = this.downloadProgressPercent();
    return percent === null ? 'Téléchargement…' : `Téléchargement… ${percent} %`;
  });

  /** Erreur de téléchargement de la piste courante. */
  readonly downloadError = computed<DownloadOutcomeFailure | null>(() => {
    const track = this.currentTrack();
    if (track === null) return null;

    return this.downloadErrors().get(audioTrackKey(track)) ?? null;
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
    const key = audioTrackKey(track);

    // Une seule tentative à la fois par piste : un double clic est ignoré.
    if (this.isDownloading(track)) {
      return;
    }

    this.setDownloading(key, true);
    this.clearErrorFor(key);

    try {
      const outcome = await actions.download(track);

      if (outcome.status === 'failed' && outcome.trackKey === key) {
        this.setErrorFor(key, outcome);
      } else if (outcome.status !== 'failed') {
        this.clearErrorFor(key);
      }
    } catch (error) {
      console.error('Erreur lors du téléchargement :', error);
      this.setErrorFor(
        key,
        createDownloadFailure('unknown', key, track.audioUrl, {
          canRetry: true,
          cause: error,
        }),
      );
    } finally {
      this.setDownloading(key, false);
    }
  }

  /** Relance le téléchargement de la piste courante après un échec. */
  retryDownload(track: AudioTrack): void {
    const actions = this.trackActionsRegistry.for(track.library);

    if (actions === null) {
      return;
    }

    void this.download(actions, track);
  }

  /** Masque le bandeau d'erreur de téléchargement de la piste courante. */
  clearDownloadError(): void {
    const track = this.currentTrack();

    if (track !== null) {
      this.clearErrorFor(audioTrackKey(track));
    }
  }

  /** Indique si la piste possède un téléchargement en cours. */
  isDownloading(track: AudioTrack): boolean {
    return this.downloadingKeys().has(audioTrackKey(track));
  }

  private setDownloading(key: string, downloading: boolean): void {
    const next = new Set(this.downloadingKeys());

    if (downloading) {
      next.add(key);
    } else {
      next.delete(key);
    }

    this.downloadingKeys.set(next);
  }

  private setErrorFor(key: string, error: DownloadOutcomeFailure): void {
    const next = new Map(this.downloadErrors());
    next.set(key, error);
    this.downloadErrors.set(next);
  }

  private clearErrorFor(key: string): void {
    const current = this.downloadErrors();

    if (!current.has(key)) {
      return;
    }

    const next = new Map(current);
    next.delete(key);
    this.downloadErrors.set(next);
  }

  formatTime(seconds: number): string {
    if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
    const total = Math.floor(seconds);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  }
}
