import { inject, Injectable, InjectionToken } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { Preche } from '../model/preche.model';

export const AUDIO_ELEMENT = new InjectionToken<HTMLAudioElement>('AUDIO_ELEMENT', {
  providedIn: 'root',
  factory: () => new Audio(),
});

@Injectable({
  providedIn: 'root',
})
export class AudioService {
  private audio = inject(AUDIO_ELEMENT);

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

    // Nouvelle piste : invalider les handlers de l'ancienne session média.
    this.mediaSessionId++;

    //lancer le nouveau preche
    this.currentPrecheSubject.next(preche);
    this.audio.src = preche.audioUrl;
    this.resetProgress();
    this.audio.load();
    this.startPlayback();

    // Configurer la session média pour l'écran de verrouillage & arrière-plan
    this.setupMediaSession(preche);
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

  //arrêter l'audio et nettoyer complètement le lecteur (B2)
  stop(): void {
    // Invalider toute promesse de lecture et tout handler média en cours.
    this.playRequestId++;
    this.mediaSessionId++;

    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
    this.audio.currentTime = 0;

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
