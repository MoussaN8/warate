import { Component, inject, OnDestroy, OnInit } from '@angular/core';
import { FavorisService } from '../services/favoris';
import { Observable, Subscription } from 'rxjs';
import { Preche } from '../model/preche.model';
import { AsyncPipe, NgClass } from '@angular/common';
import { AudioService } from '../services/audio';
import { BottomNavComponent } from '../components/bottom-nav/bottom-nav';
import { PrechePlayer } from '../audio/preche-player';
import { toAudioTrack } from '../audio/adapters/preche.adapter';

@Component({
  selector: 'app-favoris',
  imports: [AsyncPipe, NgClass, BottomNavComponent],
  templateUrl: './favoris.html',
  styleUrl: './favoris.css',
})
export class Favoris implements OnInit, OnDestroy {
  // j'injecte le service favori et audio
  favoriService = inject(FavorisService);
  audioService = inject(AudioService);
  private prechePlayer = inject(PrechePlayer);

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

  removeFavorite(event: Event, preche: Preche): void {
    event.stopPropagation(); // Empêche le déclenchement de la lecture au clic sur le cœur
    this.favoriteActionError = null;

    try {
      this.favoriService.toggleFavoris(preche);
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
}
