import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';

import { TrackActions, TrackActionsRegistry } from '../../audio/track-actions';
import { MediaArtwork } from '../media-artwork/media-artwork';
import { AudioTrack, audioTrackKey } from '../../model/audio-track.model';
import { createDownloadFailure, DownloadOutcomeFailure } from '../../model/download-outcome.model';
import { AudioService } from '../../services/audio';
import { FullAudioPlayerService } from '../../services/full-audio-player.service';

@Component({
  selector: 'app-mini-player',
  imports: [MediaArtwork],
  templateUrl: './mini-player.html',
  styleUrl: './mini-player.css',
})
export class MiniPlayerComponent {
  public audioService = inject(AudioService);
  private readonly overlayService = inject(FullAudioPlayerService);
  private readonly trackActions = inject(TrackActionsRegistry);

  /** Piste courante exposée en signal, pour dériver l'état réactif. */
  readonly currentTrack = toSignal(this.audioService.currentTrack$, { initialValue: null });

  /**
   * État de lecture exposé en signal : le libellé du bouton lecture/pause doit
   * décrire l'action réelle, pas une action ambiguë « lecture ou pause ».
   */
  readonly isPlaying = toSignal(this.audioService.isPlaying$, { initialValue: false });

  /** Position et durée courantes, exposées pour la barre de progression. */
  readonly currentTime = toSignal(this.audioService.currentTime$, { initialValue: 0 });
  readonly duration = toSignal(this.audioService.duration$, { initialValue: 0 });

  /** Erreur audio native exposée en signal, pour un rendu zoneless fiable. */
  readonly audioError = toSignal(this.audioService.error$, { initialValue: null });

  /** Pourcentage de progression, borné entre 0 et 100. */
  readonly progressPercent = computed(() => {
    const duration = this.duration();
    const current = this.currentTime();

    if (!Number.isFinite(duration) || duration <= 0) {
      return 0;
    }

    return Math.min(100, Math.max(0, (current / duration) * 100));
  });

  /**
   * Favori de la piste courante, dérivé réactivement via le contrat
   * `TrackActions`.
   *
   * Le MiniPlayer n'injecte plus `FavorisService` : le signal
   * `isFavoriteSignal(track)` est la seule source de vérité et utilise la clé
   * composite `library:id`. Tout ajout ou retrait revalue ce computed, même
   * sans changement de piste.
   */
  readonly isCurrentFavorite = computed(() => {
    const track = this.currentTrack();

    if (track === null) {
      return false;
    }

    const actions = this.trackActions.for(track.library);
    return actions === null ? false : actions.isFavoriteSignal(track)();
  });

  /**
   * État « téléchargé » de la piste courante.
   *
   * Le MiniPlayer n'injecte jamais `DownloadService` : il interroge le contrat
   * `TrackActions`. La lecture du signal de métadonnées suffit à déclencher la
   * détection de changements zoneless après un téléchargement ou une
   * suppression, sans clic ni changement de piste.
   */
  readonly isCurrentDownloaded = computed(() => {
    const track = this.currentTrack();

    if (track === null) {
      return false;
    }

    const actions = this.trackActions.for(track.library);
    return actions === null ? false : actions.isDownloadedSignal(track)();
  });

  /** Erreur non bloquante de la dernière action sur les favoris. */
  private readonly favoriteErrorState = signal<string | null>(null);

  /** Erreur de favori exposée au template. */
  readonly favoriteError = this.favoriteErrorState.asReadonly();

  /** Erreurs de téléchargement indexées par piste (`library:id`). */
  private readonly downloadErrors = signal<ReadonlyMap<string, DownloadOutcomeFailure>>(
    new Map<string, DownloadOutcomeFailure>(),
  );

  /** Pistes dont un téléchargement est réellement en cours. */
  private readonly downloadingKeys = signal<ReadonlySet<string>>(new Set<string>());

  /** Dernière génération de requête connue pour chaque piste. */
  private readonly requestGenerations = new Map<string, number>();

  /** Génération dont l'utilisateur a explicitement fermé le bandeau. */
  private readonly dismissedGenerations = new Map<string, number>();

  /** Dernière piste observée, pour effacer son erreur au changement. */
  private lastTrackKey: string | null = null;

  /**
   * Erreur de la piste actuellement affichée.
   *
   * Les erreurs sont indexées par piste : une réponse tardive pour une autre
   * piste ne peut donc ni remplacer ni masquer l'erreur courante.
   */
  readonly downloadError = computed<DownloadOutcomeFailure | null>(() => {
    const track = this.currentTrack();

    if (track === null) {
      return null;
    }

    return this.downloadErrors().get(audioTrackKey(track)) ?? null;
  });

  /** Indique si la piste courante est en cours de téléchargement. */
  readonly isCurrentDownloading = computed(() => {
    const track = this.currentTrack();
    return track === null ? false : this.isDownloading(track);
  });

  constructor() {
    effect(() => {
      const track = this.currentTrack();
      const key = track === null ? null : audioTrackKey(track);

      if (key === this.lastTrackKey) {
        return;
      }

      const previous = this.lastTrackKey;
      this.lastTrackKey = key;

      if (previous !== null) {
        untracked(() => this.clearErrorFor(previous));
      }

      // Le message de favori n'est pas rattaché à une piste précise :
      // changer de piste efface l'erreur devenue hors contexte.
      untracked(() => this.favoriteErrorState.set(null));
    });
  }

  /** Actions disponibles pour la bibliothèque, ou `null` si elle n'en fournit pas. */
  actionsFor(library: AudioTrack['library']): TrackActions | null {
    return this.trackActions.for(library);
  }

  /** Indique si la piste possède un téléchargement en cours. */
  isDownloading(track: AudioTrack): boolean {
    return this.downloadingKeys().has(audioTrackKey(track));
  }

  /** Identité composite de la piste, pour rattacher une erreur à la bonne piste. */
  trackKey(track: AudioTrack): string {
    return audioTrackKey(track);
  }

  /**
   * Ajoute ou retire le favori sans laisser remonter une erreur de stockage.
   *
   * Le service métier reste seul responsable de l'écriture : le composant se
   * contente de rendre l'échec visible et de conserver l'état précédent.
   */
  toggleFavorite(actions: TrackActions, track: AudioTrack): void {
    try {
      actions.toggleFavorite(track);
      this.favoriteErrorState.set(null);
    } catch (error) {
      console.error('Erreur lors de la mise à jour du favori :', error);
      this.favoriteErrorState.set(
        'Impossible de mettre à jour vos favoris pour le moment. Le stockage local est indisponible ou en lecture seule.',
      );
    }
  }

  /** Masque le message d'erreur de favori. */
  clearFavoriteError(): void {
    this.favoriteErrorState.set(null);
  }

  /** Lance un téléchargement sans laisser de rejet non géré. */
  async download(actions: TrackActions, track: AudioTrack): Promise<void> {
    const key = audioTrackKey(track);

    // Une seule tentative à la fois par piste : un double clic est ignoré.
    if (this.isDownloading(track)) {
      return;
    }

    const generation = this.beginRequest(key);
    this.setDownloading(key, true);
    this.clearErrorFor(key);
    this.dismissedGenerations.delete(key);

    try {
      const outcome = await actions.download(track);

      if (!this.isCurrentRequest(key, generation)) {
        return;
      }

      if (this.wasDismissed(key, generation)) {
        return;
      }

      if (outcome.status === 'failed' && outcome.trackKey === key) {
        this.setErrorFor(key, outcome);
      } else if (outcome.status !== 'failed') {
        this.clearErrorFor(key);
      }
    } catch (error) {
      if (!this.isCurrentRequest(key, generation)) {
        return;
      }

      console.error('Erreur de téléchargement :', error);

      if (this.wasDismissed(key, generation)) {
        return;
      }

      this.setErrorFor(
        key,
        createDownloadFailure('unknown', key, track.audioUrl, {
          canRetry: true,
          cause: error,
        }),
      );
    } finally {
      if (this.isCurrentRequest(key, generation)) {
        this.setDownloading(key, false);
      }
    }
  }

  /** Relance le téléchargement après un échec réessayable. */
  retryDownload(track: AudioTrack): void {
    const actions = this.trackActions.for(track.library);

    if (actions === null) {
      return;
    }

    void this.download(actions, track);
  }

  /** Ouvre le lecteur développé (panneau plein écran). */
  openFullPlayer(): void {
    this.overlayService.openPlayer();
  }

  /** Masque le bandeau d'erreur de la piste courante. */
  clearDownloadError(): void {
    const track = this.currentTrack();

    if (track === null) {
      return;
    }

    const key = audioTrackKey(track);
    this.clearErrorFor(key);

    // Fermer pendant une tentative empêche cette tentative de rouvrir le
    // bandeau lorsqu'elle se termine.
    if (this.isDownloading(track)) {
      const generation = this.requestGenerations.get(key);

      if (generation !== undefined) {
        this.dismissedGenerations.set(key, generation);
      }
    }
  }

  private beginRequest(key: string): number {
    const generation = (this.requestGenerations.get(key) ?? 0) + 1;
    this.requestGenerations.set(key, generation);
    return generation;
  }

  private isCurrentRequest(key: string, generation: number): boolean {
    return this.requestGenerations.get(key) === generation;
  }

  private wasDismissed(key: string, generation: number): boolean {
    if (this.dismissedGenerations.get(key) !== generation) {
      return false;
    }

    this.dismissedGenerations.delete(key);
    return true;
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

  //on formate le temps
  formatTime(seconds: number): string {
    if (!seconds || isNaN(seconds)) return '0:00';
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  }
}
