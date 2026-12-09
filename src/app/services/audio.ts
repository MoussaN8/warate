import { inject, Injectable, InjectionToken } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { AudioLibrary, AudioTrack, audioTrackKey } from '../model/audio-track.model';
import { AudioOfflineLookup, AudioOfflineSource } from '../audio/audio-offline-source';
import { AudioOfflineSources } from '../audio/audio-offline-sources';

export const AUDIO_ELEMENT = new InjectionToken<HTMLAudioElement>('AUDIO_ELEMENT', {
  providedIn: 'root',
  factory: () => new Audio(),
});

/**
 * Catégories d'erreur audio exposées à l'interface (B7).
 * Elles ne contiennent aucun détail technique du navigateur.
 */
export type AudioErrorCode = 'network' | 'decode' | 'unsupported' | 'autoplay' | 'unknown';

export interface AudioError {
  code: AudioErrorCode;
  /** Message utilisateur, en français, sans détail technique. */
  message: string;
  /** Identité de la piste concernée (`library:id`), pour ignorer une erreur obsolète. */
  trackKey: string | null;
  /** Indique si une nouvelle tentative a un sens. */
  canRetry: boolean;
}

@Injectable({
  providedIn: 'root',
})
export class AudioService {
  private audio = inject(AUDIO_ELEMENT);
  private offlineSources = inject(AudioOfflineSources);

  /* l'objectif est de permettre aux autres composants d'être au courant
  de la nouvelle valeur par defaut la piste actuelle vaut null si elle
  contient une valeur elle peut lire modifier ou next sur un audio
  */
  private currentTrackSubject = new BehaviorSubject<AudioTrack | null>(null);

  /*asObservable() crée une vue en lecture seule du BehaviorSubject
  on crée une fenêtre vers cette boîte. Depuis cette fenêtre, on peut seulement regarder.
  Impossible de modifier. ici on peut faire un subscribe mais pas next
  asObservable() signifie donc : “Je transforme mon BehaviorSubject en un
   Observable en lecture seule, afin que les autres composants puissent
   écouter les changements sans pouvoir modifier les données. en gros
   juste pour consulter

  */
  currentTrack$ = this.currentTrackSubject.asObservable();

  // savoir si audio est en cours de lecture ou pas
  private isPlayingSubject = new BehaviorSubject<boolean>(false);
  isPlaying$ = this.isPlayingSubject.asObservable();

  private currentTimeSubject = new BehaviorSubject<number>(0);
  currentTime$ = this.currentTimeSubject.asObservable();

  private durationSubject = new BehaviorSubject<number>(0);
  duration$ = this.durationSubject.asObservable();

  /**
   * Erreur audio courante (B7). `null` signifie qu'aucune erreur n'est à
   * afficher. Un seul flux suffit : une nouvelle erreur remplace l'ancienne.
   */
  private errorSubject = new BehaviorSubject<AudioError | null>(null);
  error$ = this.errorSubject.asObservable();

  /**
   * Identifie la requête de lecture courante. Une promesse play() issue
   * d'une piste précédente ne doit jamais modifier l'état d'une piste
   * plus récente (B4).
   */
  private playRequestId = 0;

  /**
   * Identifie la session média courante. Un handler Media Session capturé
   * avant stop() ou avant un changement de piste devient obsolète (B2/B4).
   */
  private mediaSessionId = 0;

  /**
   * Identifie la résolution de source courante. Une résolution asynchrone
   * de cache issue d'une ancienne piste ne doit pas remplacer la source
   * d'une piste plus récente (B6).
   */
  private sourceRequestId = 0;

  /**
   * URL Blob actuellement utilisée par l'élément audio. Elle doit être
   * révoquée au changement de piste et à l'arrêt, jamais avant que le
   * lecteur ne l'ait remplacée.
   */
  private currentBlobUrl: string | null = null;

  /**
   * Indique qu'une résolution asynchrone de source locale est en cours (B7).
   * Pendant cette fenêtre, un événement `error` provient encore de l'ancienne
   * source : il ne doit pas être attribué à la nouvelle piste.
   */
  private isResolvingSource = false;

  /**
   * Erreur média présente avant l'application de la source courante (B7).
   * Elle appartient forcément à une source précédente : un événement `error`
   * tardif qui la référence encore ne doit pas être attribué à la piste
   * courante, même si le navigateur n'a pas encore réinitialisé `audio.error`.
   */
  private staleMediaError: MediaError | null = null;

  // Le constructeur est appelé une seule fois, lorsque le service est créé.
  constructor() {
    /* Synchroniser isPlaying$ avec l'état réel du lecteur (B1).
    Les événements natifs sont la source de vérité : play/playing annoncent
    la lecture, pause/waiting/ended/error l'arrêtent.
    */
    this.audio.onplay = () => this.updatePlayingState(true);
    this.audio.onplaying = () => {
      this.updatePlayingState(true);
      // Une lecture réellement démarrée confirme que l'erreur est levée (B7).
      this.clearError();
    };
    this.audio.onpause = () => this.updatePlayingState(false);
    this.audio.onwaiting = () => this.updatePlayingState(false);
    this.audio.onended = () => this.updatePlayingState(false);

    // Écouter les erreurs d'audio (URL introuvable, format non pris en charge, etc.)
    this.audio.onerror = () => this.handleMediaError();

    this.audio.ontimeupdate = () => {
      this.currentTimeSubject.next(this.audio.currentTime);
    };

    // La durée peut être connue via loadedmetadata ou corrigée plus tard
    // par durationchange (B5).
    this.audio.onloadedmetadata = () => this.syncDuration();
    this.audio.ondurationchange = () => this.syncDuration();
  }

  private updatePlayingState(isPlaying: boolean): void {
    if (this.isPlayingSubject.value === isPlaying) return;
    this.isPlayingSubject.next(isPlaying);
  }

  /**
   * Traite une erreur native `MediaError` (B7).
   * Les événements non exploitables ou obsolètes sont ignorés.
   */
  private handleMediaError(): void {
    const mediaError = this.audio.error;

    // Une erreur sans MediaError associé n'est pas exploitable.
    if (!mediaError) return;

    // Un événement tardif peut encore référencer l'erreur de l'ancienne
    // source : elle a été mémorisée avant l'application de la source
    // courante, donc elle ne concerne pas la piste affichée (B7).
    if (mediaError === this.staleMediaError) return;

    const current = this.currentTrackSubject.value;
    if (!current) return;

    // Pendant une résolution locale asynchrone, l'ancienne source peut
    // encore émettre un événement : il ne concerne pas la piste courante.
    if (this.isResolvingSource) return;

    const audioError = this.mapMediaError(mediaError, audioTrackKey(current));

    // Un abandon (code 1) accompagne une pause ou un changement de source :
    // il ne doit pas produire de message utilisateur.
    if (!audioError) {
      this.updatePlayingState(false);
      return;
    }

    console.error('Erreur de chargement audio :', mediaError);
    this.updatePlayingState(false);
    this.reportError(audioError);
  }

  /**
   * Convertit un code `MediaError` en erreur utilisateur (B7).
   * Retourne `null` pour les erreurs volontaires à ignorer.
   */
  private mapMediaError(error: MediaError, trackKey: string): AudioError | null {
    switch (error.code) {
      case 1: // MEDIA_ERR_ABORTED
        return null;
      case 2: // MEDIA_ERR_NETWORK
        return {
          code: 'network',
          message: 'Impossible de charger cet audio. Vérifiez votre connexion puis réessayez.',
          trackKey,
          canRetry: true,
        };
      case 3: // MEDIA_ERR_DECODE
        return {
          code: 'decode',
          message: 'Ce fichier audio est illisible ou endommagé.',
          trackKey,
          canRetry: false,
        };
      case 4: // MEDIA_ERR_SRC_NOT_SUPPORTED
        return {
          code: 'unsupported',
          message: "Ce format audio n'est pas pris en charge par votre navigateur.",
          trackKey,
          canRetry: false,
        };
      default:
        return {
          code: 'unknown',
          message: 'La lecture de cet audio a échoué. Réessayez dans un instant.',
          trackKey,
          canRetry: true,
        };
    }
  }

  /**
   * Convertit un rejet de `play()` en erreur utilisateur (B7).
   * Le nom de l'exception est utilisé, jamais son message brut.
   */
  private mapPlaybackError(error: unknown, trackKey: string | null): AudioError | null {
    const name = (error as { name?: string } | null)?.name;

    switch (name) {
      case 'NotAllowedError':
        return {
          code: 'autoplay',
          message: 'La lecture a été bloquée par le navigateur. Appuyez sur Réessayer.',
          trackKey,
          canRetry: true,
        };
      case 'NotSupportedError':
        return {
          code: 'unsupported',
          message: "Ce format audio n'est pas pris en charge par votre navigateur.",
          trackKey,
          canRetry: false,
        };
      case 'NotReadableError':
        return {
          code: 'decode',
          message: 'Ce fichier audio est illisible ou endommagé.',
          trackKey,
          canRetry: false,
        };
      case 'AbortError':
        // Interruption volontaire (pause, changement de source) : à ignorer.
        return null;
      default:
        return {
          code: 'unknown',
          message: 'La lecture de cet audio a échoué. Réessayez dans un instant.',
          trackKey,
          canRetry: true,
        };
    }
  }

  /**
   * Publie une erreur, en évitant de réémettre immédiatement la même (B7).
   */
  private reportError(error: AudioError): void {
    const current = this.errorSubject.value;

    if (current && current.code === error.code && current.trackKey === error.trackKey) {
      return;
    }

    this.errorSubject.next(error);
  }

  /**
   * Efface l'erreur courante (B7).
   */
  clearError(): void {
    if (this.errorSubject.value === null) return;
    this.errorSubject.next(null);
  }

  private syncDuration(): void {
    const duration = this.audio.duration;
    this.durationSubject.next(Number.isFinite(duration) && duration > 0 ? duration : 0);
  }

  // utile pour le clic sur la barre de progression
  seekTo(seconds: number): void {
    // Refuser les valeurs non finies (NaN, Infinity, -Infinity) sans modifier
    // la position courante ni lever d'exception (B5).
    if (!Number.isFinite(seconds)) return;

    // Une position négative est ramenée au début du média (B5).
    const position = Math.max(seconds, 0);

    // Durée connue : ne jamais dépasser la fin du média. Durée inconnue
    // (0, NaN ou non finie) : accepter la position positive demandée.
    const duration = this.audio.duration;
    const target =
      Number.isFinite(duration) && duration > 0 ? Math.min(position, duration) : position;

    this.audio.currentTime = target;
    this.currentTimeSubject.next(target);
  }

  // Lancer une piste générique.
  playTrack(track: AudioTrack): void {
    // Un clic sur la piste déjà courante met la lecture en pause (ou la reprend).
    if (this.isCurrentTrack(track)) {
      this.togglePlayPause();
      return;
    }

    // Nouvelle piste : invalider les handlers et résolutions de l'ancienne piste.
    this.mediaSessionId++;
    const sourceRequestId = ++this.sourceRequestId;
    this.playRequestId++;

    // Arrêter l'ancienne lecture sans fermer le mini-player.
    if (this.currentTrackSubject.value) {
      this.audio.pause();
      this.updatePlayingState(false);
    }

    // Lancer la nouvelle piste.
    this.currentTrackSubject.next(track);
    this.resetProgress();
    // Une nouvelle piste repart d'un état sain (B7).
    this.clearError();

    // Configurer la session média pour l'écran de verrouillage & arrière-plan
    this.setupMediaSession(track);

    const source = this.resolveOfflineSource(track.library);

    // Aucune source hors ligne pour cette bibliothèque, ou piste non
    // téléchargée : lecture directe depuis l'URL distante.
    if (!source || !this.isTrackDownloaded(source, track)) {
      this.isResolvingSource = false;
      this.applySource(track.audioUrl, false);
      return;
    }

    // Une piste téléchargée n'est lue localement que si le fichier existe
    // réellement dans le cache de sa bibliothèque ; sinon on retombe sur
    // l'URL distante.
    this.isResolvingSource = true;
    void this.startLocalSource(track, sourceRequestId, source);
  }

  /**
   * Résout la source hors ligne d'une bibliothèque (Phase 3C).
   * `null` signifie que la bibliothèque n'a pas encore de lecture hors ligne.
   */
  private resolveOfflineSource(library: AudioTrack['library']): AudioOfflineSource | null {
    return this.offlineSources.for(library);
  }

  /**
   * Vérifie si la piste est annoncée comme téléchargée.
   * Une erreur de la source ne doit jamais bloquer la lecture distante.
   */
  private isTrackDownloaded(source: AudioOfflineSource, track: AudioTrack): boolean {
    try {
      return source.isDownloaded(track);
    } catch (error) {
      console.error('Erreur de vérification du téléchargement :', error);
      return false;
    }
  }

  /**
   * Retire les métadonnées d'un téléchargement obsolète, sans jamais
   * interrompre la lecture distante en cours.
   */
  private removeStaleDownload(source: AudioOfflineSource, track: AudioTrack): void {
    try {
      void source.removeStaleDownload(track).catch((error) => {
        console.error('Erreur de nettoyage du téléchargement obsolète :', error);
      });
    } catch (error) {
      console.error('Erreur de nettoyage du téléchargement obsolète :', error);
    }
  }

  /**
   * Résout la source locale d'une piste téléchargée (B6 / Phase 3C).
   */
  private async startLocalSource(
    track: AudioTrack,
    sourceRequestId: number,
    source: AudioOfflineSource,
  ): Promise<void> {
    let lookup: AudioOfflineLookup;

    try {
      lookup = await source.getCachedAudio(track);
    } catch (error) {
      console.error('Erreur de résolution de la source locale :', error);
      lookup = { status: 'unavailable' };
    }

    // Une piste plus récente a pris le relais : ne rien appliquer.
    if (sourceRequestId !== this.sourceRequestId) {
      return;
    }

    if (lookup.status === 'missing') {
      // Les métadonnées locales sont obsolètes : ne pas prétendre que le
      // fichier est disponible hors-ligne.
      this.removeStaleDownload(source, track);
      this.applySource(track.audioUrl, false);
      return;
    }

    if (lookup.status === 'invalid') {
      // Le média a été lu mais il est prouvé invalide : ne jamais le lire, ne
      // pas purger sur cette seule base (une erreur de lecture donne
      // `unavailable`), et retomber sur la source distante.
      this.applySource(track.audioUrl, false);
      return;
    }

    if (lookup.status !== 'found') {
      this.applySource(track.audioUrl, false);
      return;
    }

    const objectUrl = this.createObjectUrl(lookup.blob);

    if (!objectUrl) {
      this.applySource(track.audioUrl, false);
      return;
    }

    if (sourceRequestId !== this.sourceRequestId) {
      this.revokeObjectUrl(objectUrl);
      return;
    }

    this.applySource(objectUrl, true);
  }

  /**
   * Applique une source audio et libère l'ancienne URL Blob une fois que
   * l'élément ne l'utilise plus.
   */
  private applySource(url: string, isBlob: boolean): void {
    const previousBlobUrl = this.currentBlobUrl;

    // Toute erreur déjà présente appartient à l'ancienne source (B7) :
    // on la mémorise avant que `load()` ne réinitialise l'élément.
    this.staleMediaError = this.audio.error;

    // La source est désormais connue : la fenêtre de résolution se termine (B7).
    this.isResolvingSource = false;
    this.currentBlobUrl = isBlob ? url : null;
    this.audio.src = url;
    this.audio.load();
    this.startPlayback();

    if (previousBlobUrl && previousBlobUrl !== url) {
      this.revokeObjectUrl(previousBlobUrl);
    }
  }

  private createObjectUrl(blob: Blob): string | null {
    if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      return null;
    }

    try {
      return URL.createObjectURL(blob);
    } catch (error) {
      console.error('Erreur de création de la source audio locale :', error);
      return null;
    }
  }

  private revokeObjectUrl(url: string): void {
    if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(url);
    }
  }

  private releaseCurrentBlobUrl(): void {
    if (!this.currentBlobUrl) return;

    const url = this.currentBlobUrl;
    this.currentBlobUrl = null;
    this.revokeObjectUrl(url);
  }

  /**
   * Remet la progression à zéro lors d'un changement de piste (B5).
   */
  private resetProgress(): void {
    this.audio.currentTime = 0;
    this.currentTimeSubject.next(0);
    this.durationSubject.next(0);
  }

  /**
   * Démarrage centralisé de la lecture (B3) :
   * - une seule promesse play() est suivie ;
   * - isPlaying$ n'est annoncé qu'après résolution ;
   * - tout rejet est géré, sans promesse non gérée ;
   * - le requestId empêche une ancienne promesse de modifier une piste
   *   plus récente (B4).
   */
  private startPlayback(): void {
    const requestId = ++this.playRequestId;
    let playResult: Promise<void>;

    try {
      playResult = this.audio.play();
    } catch (error) {
      this.handlePlaybackError(error, requestId);
      return;
    }

    playResult
      .then(() => {
        if (requestId !== this.playRequestId) return;
        this.updatePlayingState(true);
        // Une lecture réussie lève l'erreur courante (B7).
        this.clearError();
      })
      .catch((error) => this.handlePlaybackError(error, requestId));
  }

  private handlePlaybackError(error: unknown, requestId: number): void {
    // Un échec tardif d'une ancienne piste ne doit pas écraser l'état courant.
    if (requestId !== this.playRequestId) return;

    console.error('Erreur lecture audio:', error);
    this.updatePlayingState(false);

    const current = this.currentTrackSubject.value;
    const mapped = this.mapPlaybackError(error, current ? audioTrackKey(current) : null);

    // `AbortError` et assimilés : interruption volontaire, aucun message.
    if (!mapped) return;

    this.reportError(mapped);
  }

  private pausePlayback(): void {
    // Invalider une éventuelle promesse play() encore en attente : une pause
    // explicite ne doit pas être annulée par une résolution tardive (B3).
    this.playRequestId++;
    this.audio.pause();
    this.updatePlayingState(false);
  }

  private setupMediaSession(track: AudioTrack): void {
    if (!('mediaSession' in navigator)) return;

    const mediaSessionId = this.mediaSessionId;

    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.titre,
      artist: track.interprete ?? '',
      album: this.mediaSessionAlbum(track.library),
      // Image distante : ne pas inventer ses dimensions ni son type.
      // Pochette de secours : dimensions réelles de public/logo.png
      // (1248 × 864, PNG RGBA).
      artwork: track.imageUrl
        ? [{ src: track.imageUrl }]
        : [{ src: '/logo.png', sizes: '1248x864', type: 'image/png' }],
    });

    // Les handlers passent par le service afin de synchroniser isPlaying$ (B1).
    // Un handler obsolète (après stop ou changement de piste) ne fait rien (B2/B4).
    navigator.mediaSession.setActionHandler('play', () => {
      if (mediaSessionId !== this.mediaSessionId) return;
      this.togglePlayPause();
    });

    navigator.mediaSession.setActionHandler('pause', () => {
      if (mediaSessionId !== this.mediaSessionId) return;
      this.pausePlayback();
    });
  }

  /** Album Media Session associé à la bibliothèque de la piste. */
  private mediaSessionAlbum(library: AudioLibrary): string {
    switch (library) {
      case 'preches':
        return 'Prêches';
      case 'khassidas':
        return 'Khassidas';
      case 'taissir':
        return 'Taissir';
    }
  }

  togglePlayPause(): void {
    if (!this.audio.src) return;

    const error = this.errorSubject.value;

    if (error) {
      // Seules les erreurs réessayables relancent la lecture (B7).
      // Une erreur définitive ne doit pas provoquer de nouvelle tentative
      // depuis le bouton principal.
      if (error.canRetry) {
        this.retry();
      }
      return;
    }

    if (this.audio.paused) {
      this.startPlayback();
    } else {
      this.pausePlayback();
    }
  }

  /**
   * Relance la source courante après une erreur réessayable (B7).
   *
   * Gardes impératives : une piste courante, une source disponible, une
   * erreur active autorisant une nouvelle tentative, et une erreur qui
   * concerne bien la piste courante. Si une garde échoue, aucune action
   * n'est effectuée (pas de load(), pas de play(), pas de nettoyage).
   */
  retry(): void {
    const current = this.currentTrackSubject.value;
    const error = this.errorSubject.value;

    if (!current) return;
    if (!this.audio.src) return;
    if (!error || !error.canRetry) return;
    if (error.trackKey !== null && error.trackKey !== audioTrackKey(current)) return;

    this.clearError();
    this.resetProgress();
    this.audio.load();
    this.startPlayback();
  }

  /** Piste actuellement chargée, ou `null` si le lecteur est fermé. */
  getCurrentTrack(): AudioTrack | null {
    return this.currentTrackSubject.value;
  }

  /** Indique si la piste est la piste courante, via son identité composite. */
  isCurrentTrack(track: AudioTrack): boolean {
    const current = this.currentTrackSubject.value;
    return current !== null && audioTrackKey(current) === audioTrackKey(track);
  }

  //arrêter l'audio et nettoyer complètement le lecteur (B2/B6)
  stop(): void {
    // Invalider toute promesse de lecture, résolution locale et handler média.
    this.playRequestId++;
    this.mediaSessionId++;
    this.sourceRequestId++;

    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
    this.audio.currentTime = 0;

    // L'élément ne référence plus l'URL Blob : elle peut être libérée.
    this.releaseCurrentBlobUrl();

    this.currentTrackSubject.next(null); // Réinitialise la piste en cours (ferme le mini-player)
    this.isPlayingSubject.next(false);
    this.currentTimeSubject.next(0);
    this.durationSubject.next(0);
    this.isResolvingSource = false;
    this.clearError();

    this.clearMediaSession();
  }

  private clearMediaSession(): void {
    if (!('mediaSession' in navigator)) return;

    navigator.mediaSession.metadata = null;
    navigator.mediaSession.setActionHandler('play', null);
    navigator.mediaSession.setActionHandler('pause', null);
    navigator.mediaSession.playbackState = 'none';
  }
}
