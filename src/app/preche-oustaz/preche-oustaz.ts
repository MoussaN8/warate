import { NgClass } from '@angular/common';
import { ChangeDetectorRef, Component, inject, OnDestroy, OnInit } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';

import { toAudioTrack } from '../audio/adapters/preche.adapter';
import { PrechePlayer } from '../audio/preche-player';
import { BottomNavComponent } from '../components/bottom-nav/bottom-nav';
import { ContactSection } from '../contact/contact-section';
import { MediaArtwork } from '../components/media-artwork/media-artwork';
import { Navbar } from '../navbar/navbar';
import { Preche } from '../model/preche.model';
import { slugify } from '../library/library-slug';
import { AudioService } from '../services/audio';
import { PRECHE_SOURCE } from '../services/preche-source';

/**
 * État de consultation de la page d'un oustaz.
 *
 * `not-found` est distinct de `found` avec une liste vide : un oustaz sans
 * prêche n'a pas de page à afficher.
 */
export type PrecheOustazStatus = 'loading' | 'found' | 'not-found' | 'error';

/**
 * Page « podcast » d'un oustaz.
 *
 * Elle regroupe tous les prêches du même oustaz, sans filtre ni donnée
 * inventée : la liste provient exclusivement de `PRECHE_SOURCE` (câblé sur
 * `PrecheService`) et la lecture passe par `PrechePlayer`. Le modèle `Preche`
 * ne contient pas de date de
 * publication, donc aucun horodatage n'est fabriqué : chaque épisode expose son
 * thème, son titre et sa durée réels.
 */
@Component({
  selector: 'app-preche-oustaz',
  imports: [NgClass, RouterLink, Navbar, BottomNavComponent, MediaArtwork, ContactSection],
  templateUrl: './preche-oustaz.html',
  styleUrl: './preche-oustaz.css',
})
export class PrecheOustaz implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly precheService = inject(PRECHE_SOURCE);
  private readonly prechePlayer = inject(PrechePlayer);
  private readonly audioService = inject(AudioService);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly isPlaying = toSignal(this.audioService.isPlaying$, { initialValue: false });

  oustazName: string | null = null;
  status: PrecheOustazStatus = 'loading';
  currentYear: number = new Date().getFullYear();
  preches: readonly Preche[] = [];
  errorMessage: string | null = null;

  private requestIdCounter = 0;
  private sourceSubscription: Subscription | null = null;
  private readonly paramMapSubscription = new Subscription();

  ngOnInit(): void {
    this.paramMapSubscription.add(
      this.route.paramMap.subscribe((params) => this.load(params.get('oustazName'))),
    );
  }

  ngOnDestroy(): void {
    this.paramMapSubscription.unsubscribe();
    this.sourceSubscription?.unsubscribe();
  }

  /** Charge puis filtre les prêches de l'oustaz demandé. */
  load(oustazName: string | null): void {
    const requestId = ++this.requestIdCounter;

    this.oustazName = oustazName;
    this.preches = [];
    this.errorMessage = null;
    this.status = 'loading';
    this.cdr.markForCheck();

    this.sourceSubscription?.unsubscribe();
    this.sourceSubscription = null;

    if (oustazName === null || oustazName.trim() === '') {
      this.status = 'not-found';
      this.cdr.markForCheck();
      return;
    }

    this.sourceSubscription = this.precheService.getPreches().subscribe({
      next: (data) => {
        if (requestId !== this.requestIdCounter) {
          return;
        }

        // Comparaison normalisée : casse et espaces ne doivent pas séparer
        // les prêches d'un même auteur dans deux playlists distinctes.
        const requestedKey = slugify(oustazName);
        const episodes = data.filter(
          (preche) => preche.oustaz !== undefined && slugify(preche.oustaz) === requestedKey,
        );

        this.preches = episodes;
        this.status = episodes.length > 0 ? 'found' : 'not-found';
        this.cdr.markForCheck();
      },
      error: (error) => {
        if (requestId !== this.requestIdCounter) {
          return;
        }

        console.error('Erreur lors du chargement des prêches de l’oustaz :', error);
        this.errorMessage = 'Impossible de charger les prêches de cet oustaz pour le moment.';
        this.status = 'error';
        this.cdr.markForCheck();
      },
    });
  }

  /** Relance le chargement après une erreur explicite. */
  retryLoad(): void {
    this.load(this.oustazName);
  }

  get episodeCount(): number {
    return this.preches.length;
  }

  get themeCount(): number {
    return new Set(this.preches.map((preche) => preche.theme).filter(Boolean)).size;
  }

  get heroImageUrl(): string | undefined {
    return this.preches.find((preche) => Boolean(preche.imageUrl))?.imageUrl;
  }

  play(preche: Preche): void {
    this.prechePlayer.play(preche);
  }

  playFirst(): void {
    const first = this.preches[0];

    if (first !== undefined) {
      this.play(first);
    }
  }

  isCurrent(preche: Preche): boolean {
    return this.audioService.isCurrentTrack(toAudioTrack(preche));
  }

  isCurrentPlaying(preche: Preche): boolean {
    return this.isPlaying() && this.isCurrent(preche);
  }
}
