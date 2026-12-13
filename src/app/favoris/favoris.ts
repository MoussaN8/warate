import { Component, computed, inject, OnDestroy, OnInit } from '@angular/core';
import { AsyncPipe, NgClass } from '@angular/common';
import { Observable, Subscription } from 'rxjs';
import { AudioLibrary, audioTrackKey } from '../model/audio-track.model';
import { Preche } from '../model/preche.model';
import { StoredTrack, StoredTrackDisplay } from '../model/stored-track.model';
import { FavorisService } from '../services/favoris';
import { AudioService } from '../services/audio';
import { BottomNavComponent } from '../components/bottom-nav/bottom-nav';
import { ContactSection } from '../contact/contact-section';
import { PrechePlayer } from '../audio/preche-player';
import { LibraryTrackCatalog } from '../audio/library-track-catalog';
import { LibraryPlayer } from '../audio/library-player';

@Component({
  selector: 'app-favoris',
  imports: [AsyncPipe, NgClass, BottomNavComponent, ContactSection],
  templateUrl: './favoris.html',
  styleUrl: './favoris.css',
})
export class Favoris implements OnInit, OnDestroy {
  // j'injecte le service favori, le lecteur et le catalogue des bibliothèques
  favoriService = inject(FavorisService);
  audioService = inject(AudioService);
  private prechePlayer = inject(PrechePlayer);
  private readonly libraryCatalog = inject(LibraryTrackCatalog);
  private readonly libraryPlayer = inject(LibraryPlayer);

  /** Favoris des bibliothèques Prêches, Khassidas et Taissir. */
  readonly favorites = computed<StoredTrack[]>(() => {
    const keys = this.favoriService.favoriteKeys();
    const tracks = this.favoriService.listFavoriteTracks();
    const result = tracks.filter((favorit) => keys.has(audioTrackKey(favorit.track)));
    return result;
  });

  //on recupere les favoris via une variable
  precheFavoris$!: Observable<Preche[]>;
  precheFavoris: Preche[] = [];

  // États de chargement, erreur et indisponibilité du stockage
  isLoading: boolean = true;
  favorisError = false;

  /** Erreur non bloquante d'une tentative de retrait de favori. */
  favoriteActionError: string | null = null;

  /** Abonnement au flux des favoris : désabonné au démontage du composant. */
  private favoritesSubscription: Subscription | null = null;

  //on définit une méthode pour récupérer les preches favoris via le service

  ngOnInit(): void {
    this.precheFavoris$ = this.favoriService.favorisWarate$;
    this.favoritesSubscription = this.favoriService.favorisWarate$.subscribe({
      next: (preches) => {
        this.precheFavoris = preches;
        this.isLoading = false;
        this.favorisError = false;
      },
      error: () => {
        this.isLoading = false;
        this.favorisError = true;
      },
    });
    this.isLoading = false;
    this.favorisError = false;
  }

  ngOnDestroy(): void {
    this.favoritesSubscription?.unsubscribe();
  }

  /**
   * Indique si le stockage des favoris est en lecture seule.
   *
   * `isReadOnly` ne décrit qu'une limitation d'écriture : il ne prouve jamais
   * qu'une lecture a échoué. Les favoris déjà chargés restent consultables et
   * une liste vide en lecture seule reste une liste vide normale.
   */
  get favorisReadOnly(): boolean {
    return this.favoriService.isReadOnly;
  }

  /**
   * Relance le chargement des favoris après une erreur de lecture.
   */
  retryFavorites(): void {
    this.isLoading = true;
    this.favorisError = false;
    this.favoritesSubscription?.unsubscribe();
    this.favoritesSubscription = this.favoriService.favorisWarate$.subscribe({
      next: () => {
        this.isLoading = false;
        this.favorisError = false;
      },
      error: () => {
        this.isLoading = false;
        this.favorisError = true;
      },
    });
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

  play(stored: StoredTrack): void {
    const track = stored.track;

    if (track.library === 'preches') {
      this.prechePlayer.play(this.toPreche(stored));
      return;
    }

    const projection = this.libraryCatalog.get(track);
    if (projection === null) {
      console.warn(
        `Aucune projection pour la piste favorite ${audioTrackKey(track)} : lecture ignorée.`,
      );
      return;
    }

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

  removeFavorite(event: Event, stored: StoredTrack): void {
    event.stopPropagation(); // Empêche le déclenchement de la lecture au clic sur le cœur
    this.favoriteActionError = null;

    try {
      if (stored.track.library === 'preches') {
        this.favoriService.toggleFavoris(this.toPreche(stored));
        return;
      }

      this.favoriService.toggleTrack(stored.track, stored.display);
    } catch (error) {
      // L'erreur reste visible pour l'utilisateur : elle n'est jamais masquée.
      console.error('Erreur lors du retrait du favori :', error);
      this.favoriteActionError =
        'Impossible de retirer ce favori pour le moment. Le stockage local est indisponible ou en lecture seule.';
    }
  }

  /** Masque le message d'erreur d'une tentative de retrait. */
  dismissFavoriteActionError(): void {
    this.favoriteActionError = null;
  }

  /** Reconstruit un `Preche` historique à partir d'une entrée générique stockée. */
  private toPreche(stored: StoredTrack): Preche {
    const track = stored.track;
    const display: StoredTrackDisplay | undefined = stored.display;

    return {
      id: track.id,
      audioUrl: track.audioUrl,
      titre: track.titre,
      imageUrl: track.imageUrl ?? '',
      oustaz: display?.author ?? track.interprete ?? '',
      theme: display?.category ?? '',
      duree: display?.duration ?? '',
    };
  }
}
