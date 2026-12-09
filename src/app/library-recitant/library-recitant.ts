import { NgClass } from '@angular/common';
import { ChangeDetectorRef, Component, inject, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';

import { BottomNavComponent } from '../components/bottom-nav/bottom-nav';
import { Navbar } from '../navbar/navbar';
import { readLibraryFromRoute } from '../library/library-route';
import { LibraryCatalogService } from '../services/library-catalog.service';
import { LibraryWorkTrack } from '../services/library-catalog.service';
import { Recitant } from '../model/recitant.model';
import { WorkLibrary } from '../model/audio-track.model';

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

  private readonly cdr = inject(ChangeDetectorRef);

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

  private resolveLibrary(): WorkLibrary {
    return readLibraryFromRoute(this.route);
  }
}
