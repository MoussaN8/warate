import { inject, Injectable, InjectionToken } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { Preche } from '../model/preche.model';
import { CachedAudioLookup, DownloadService } from './download-service';

export const AUDIO_ELEMENT = new InjectionToken<HTMLAudioElement>('AUDIO_ELEMENT', {
  providedIn: 'root',
  factory: () => new Audio(),
});

@Injectable({
  providedIn: 'root',
})
export class AudioService {
  private audio = inject(AUDIO_ELEMENT);
  private downloadService = inject(DownloadService);

  /* l'objectif est de permettre aux autres composants d'être au courant
  de la nouvelle valeur par defaut le preche actuel vaut null si elle
  contient une vleur elle peut lire modifier ou next sur un audio
  */
  private currentPrecheSubject = new BehaviorSubject<Preche | null>(null);

  /*asObservable() crée une vue en lecture seule du BehaviorSubject
  on crée une fenêtre vers cette boîte. Depuis cette fenêtre, on peut seulement regarder.
  Impossible de modifier. ici on peut faire un subscribe mais pas next
  asObservable() signifie donc : “Je transforme mon BehaviorSubject en un
   Observable en lecture seule, afin que les autres composants puissent
   écouter les changements sans pouvoir modifier les données. en gros
   juste pour consulter

  */
  currentPreche$ = this.currentPrecheSubject.asObservable();

  // savoir si audio est en cours de lecture ou pas
  private isPlayingSubject = new BehaviorSubject<boolean>(false);
  isPlaying$ = this.isPlayingSubject.asObservable();

  private currentTimeSubject = new BehaviorSubject<number>(0);
  currentTime$ = this.currentTimeSubject.asObservable();

  private durationSubject = new BehaviorSubject<number>(0);
  duration$ = this.durationSubject.asObservable();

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

  // Le constructeur est appelé une seule fois, lorsque le service est créé.
  constructor() {
    /* Synchroniser isPlaying$ avec l'état réel du lecteur (B1).
    Les événements natifs sont la source de vérité : play/playing annoncent
    la lecture, pause/waiting/ended/error l'arrêtent.
    */
    this.audio.onplay = () => this.updatePlayingState(true);
    this.audio.onplaying = () => this.updatePlayingState(true);
    this.audio.onpause = () => this.updatePlayingState(false);
    this.audio.onwaiting = () => this.updatePlayingState(false);
    this.audio.onended = () => this.updatePlayingState(false);

    // Écouter les erreurs d'audio (URL introuvable, format non pris en charge, etc.)
    this.audio.onerror = () => {
      console.error("Erreur de chargement audio :", this.audio.error);
      this.updatePlayingState(false);
    };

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

  private syncDuration(): void {
    const duration = this.audio.duration;
    this.durationSubject.next(Number.isFinite(duration) && duration > 0 ? duration : 0);
  }

  // utile pour le clic sur la barre de progression
  seekTo(seconds: number): void {
    // Refuser les valeurs non finies (NaN, Infinity) (B5).
    if (!Number.isFinite(seconds)) return;

    const duration = this.audio.duration;
    const max = Number.isFinite(duration) && duration > 0 ? duration : seconds;
    const target = Math.min(Math.max(seconds, 0), max);

    this.audio.currentTime = target;
    this.currentTimeSubject.next(target);
  }

  //lancer un preche
  playPreche(preche: Preche): void {
    // on recupere le preche actuel
    const current = this.currentPrecheSubject.value;

    // on vérifie si le user a cliqué sur le même audio si oui on met l'audio en pause
    if (current?.id === preche?.id) {
      this.togglePlayPause();
      return;
    }

    // Nouvelle piste : invalider les handlers et résolutions de l'ancienne piste.
    this.mediaSessionId++;
    const sourceRequestId = ++this.sourceRequestId;
    this.playRequestId++;

    // Arrêter l'ancienne lecture sans fermer le mini-player.
    if (current) {
      this.audio.pause();
      this.updatePlayingState(false);
    }

    //lancer le nouveau preche
    this.currentPrecheSubject.next(preche);
    this.resetProgress();

    // Configurer la session média pour l'écran de verrouillage & arrière-plan
    this.setupMediaSession(preche);

    // Une piste non téléchargée se lit directement depuis son URL distante.
    if (!this.downloadService.isDownloaded(preche)) {
      this.applySource(preche.audioUrl, false);
      return;
    }

    // Une piste téléchargée n'est lue localement que si le fichier existe
    // réellement dans Cache API ; sinon on retombe sur l'URL distante.
    void this.startDownloadedPreche(preche, sourceRequestId);
  }

  /**
   * Résout la source locale d'un prêche téléchargé (B6).
   */
  private async startDownloadedPreche(preche: Preche, sourceRequestId: number): Promise<void> {
    let lookup: CachedAudioLookup;

    try {
      lookup = await this.downloadService.getCachedAudio(preche);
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
      void this.downloadService.removeDownload(preche).catch((error) => {
        console.error('Erreur de nettoyage du téléchargement obsolète :', error);
      });
      this.applySource(preche.audioUrl, false);
      return;
    }

    if (lookup.status !== 'found') {
      this.applySource(preche.audioUrl, false);
      return;
    }

    const objectUrl = this.createObjectUrl(lookup.blob);

    if (!objectUrl) {
      this.applySource(preche.audioUrl, false);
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
      })
      .catch((error) => this.handlePlaybackError(error, requestId));
  }

  private handlePlaybackError(error: unknown, requestId: number): void {
    // Un échec tardif d'une ancienne piste ne doit pas écraser l'état courant.
    if (requestId !== this.playRequestId) return;

    console.error('Erreur lecture audio:', error);
    this.updatePlayingState(false);
  }

  private pausePlayback(): void {
    // Invalider une éventuelle promesse play() encore en attente : une pause
    // explicite ne doit pas être annulée par une résolution tardive (B3).
    this.playRequestId++;
    this.audio.pause();
    this.updatePlayingState(false);
  }

  private setupMediaSession(preche: Preche): void {
    if (!('mediaSession' in navigator)) return;

    const mediaSessionId = this.mediaSessionId;

    navigator.mediaSession.metadata = new MediaMetadata({
      title: preche.titre,
      artist: preche.oustaz,
      album: 'Waraté',
      artwork: [
        { src: preche.imageUrl || 'assets/icons/icon-512x512.png', sizes: '512x512', type: 'image/png' }
      ]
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

  togglePlayPause(): void {
    if (!this.audio.src) return;

    if (this.audio.paused) {
      this.startPlayback();
    } else {
      this.pausePlayback();
    }
  }

  getCurrentpreche(): Preche | null {
    return this.currentPrecheSubject.value;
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

    this.currentPrecheSubject.next(null); // Réinitialise le prêche en cours (ferme le mini-player)
    this.isPlayingSubject.next(false);
    this.currentTimeSubject.next(0);
    this.durationSubject.next(0);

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
