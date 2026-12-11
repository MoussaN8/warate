import { NgClass } from '@angular/common';
import { ChangeDetectorRef, Component, inject, OnDestroy, OnInit } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';

import { LibraryPlayer } from '../audio/library-player';
import { BottomNavComponent } from '../components/bottom-nav/bottom-nav';
import { Navbar } from '../navbar/navbar';
import { readLibraryFromRoute } from '../library/library-route';
import { LibraryCatalogService } from '../services/library-catalog.service';
import { LibraryWorkTrack } from '../services/library-catalog.service';
import { Recitant } from '../model/recitant.model';
import { AudioService } from '../services/audio';
import { audioTrackKey, WorkLibrary } from '../model/audio-track.model';

/**
 * État de consultation d'un récitant dans une bibliothèque.
 *
 * `not-found` est distinct de `found` sans récitation : un récitant inconnu et
 * un récitant sans récitation ne doivent jamais être confondus.
 */
export type LibraryRecitantStatus = 'loading' | 'found' | 'not-found' | 'error';

/**
 * Page de détail d'un récitant (individu ou groupe) au sein d'une bibliothèque.
 *
 * Le récitant est recherché par son identifiant stable, puis ses récitations
 * sont chargées via `LibraryCatalogService.getRecordingsByRecitant()`.
 */
@Component({
  selector: 'app-library-recitant',
  imports: [NgClass, RouterLink, Navbar, BottomNavComponent],
  templateUrl: './library-recitant.html',
  styleUrl: './library-recitant.css',
})
export class LibraryRecitant implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly catalog = inject(LibraryCatalogService);
  private readonly audio = inject(AudioService);
  private readonly player = inject(LibraryPlayer);

  private readonly cdr = inject(ChangeDetectorRef);

  /**
   * Piste courante et état de lecture exposés en signaux, pour un rendu fiable
   * en mode zoneless (le lecteur ne déclenche aucune zone Angular).
   */
  private readonly currentTrack = toSignal(this.audio.currentTrack$);
  private readonly isPlaying = toSignal(this.audio.isPlaying$, { initialValue: false });

  readonly library: WorkLibrary = this.resolveLibrary();

  recitantId: string | null = null;
  status: LibraryRecitantStatus = 'loading';
  recitant: Recitant | null = null;
  tracks: readonly LibraryWorkTrack[] = [];
  errorMessage: string | null = null;

  private requestIdCounter = 0;
  private readonly paramMapSubscription = new Subscription();

  ngOnInit(): void {
    this.paramMapSubscription.add(
      this.route.paramMap.subscribe((params) => void this.load(params.get('recitantId'))),
    );
  }

  ngOnDestroy(): void {
    this.paramMapSubscription.unsubscribe();
  }

  async load(recitantId: string | null): Promise<void> {
    const requestId = ++this.requestIdCounter;
    this.recitantId = recitantId;
    this.recitant = null;
    this.tracks = [];
    this.errorMessage = null;
    this.status = recitantId === null ? 'not-found' : 'loading';
    // Zoneless : la réinitialisation synchrone doit elle aussi planifier un rendu,
    // sinon l'ancien contenu reste visible jusqu'à la fin de la requête.
    this.cdr.markForCheck();

    if (recitantId === null) {
      return;
    }

    try {
      const [recitants, tracks] = await Promise.all([
        this.catalog.getRecitants(this.library),
        this.catalog.getRecordingsByRecitant(this.library, recitantId),
      ]);

      if (requestId !== this.requestIdCounter) {
        // Un nouvel appel a remplacé celui-ci : on ignore la réponse périmée.
        return;
      }

      const recitant = recitants.find((candidate) => candidate.id === recitantId) ?? null;

      if (recitant === null) {
        this.status = 'not-found';
        this.tracks = [];
      } else {
        this.recitant = recitant;
        this.tracks = [...tracks.tracks];
        this.status = 'found';
      }
    } catch (error) {
      if (requestId !== this.requestIdCounter) {
        return;
      }

      console.error('Erreur lors du chargement du récitant :', error);
      this.errorMessage = 'Impossible de charger ce récitant pour le moment.';
      this.status = 'error';
    }

    this.cdr.markForCheck();
  }

  /** Relance le chargement du récitant courant après une erreur explicite. */
  retryLoad(): void {
    void this.load(this.recitantId);
  }

  /**
   * Lance la récitation sélectionnée.
   *
   * `LibraryWorkTrack` étend `LibraryTrackProjection` : la projection complète
   * (piste + informations d'affichage) est transmise telle quelle au lecteur.
   */
  play(entry: LibraryWorkTrack): void {
    this.player.play(entry);
  }

  /**
   * Indique si la récitation est la piste courante, quelle que soit la lecture.
   *
   * La clé composite `library:id` empêche toute confusion entre deux
   * récitations ou entre deux bibliothèques partageant un identifiant.
   */
  isCurrentPlaying(entry: LibraryWorkTrack): boolean {
    const current = this.currentTrack();
    return current != null && audioTrackKey(current) === audioTrackKey(entry.track);
  }

  /** Indique si la récitation est la piste courante et réellement en lecture. */
  isPlayingEntry(entry: LibraryWorkTrack): boolean {
    return this.isPlaying() && this.isCurrentPlaying(entry);
  }

  private resolveLibrary(): WorkLibrary {
    return readLibraryFromRoute(this.route);
  }
}
