import { NgClass } from '@angular/common';
import { ChangeDetectorRef, Component, inject, OnDestroy, OnInit, isDevMode } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';

import { BottomNavComponent } from '../components/bottom-nav/bottom-nav';
import { Navbar } from '../navbar/navbar';
import { readLibraryFromRoute } from '../library/library-route';
import {
  LibraryCatalogService,
  LibraryWorkTrack,
  RejectedLibraryRecording,
} from '../services/library-catalog.service';
import { WorkLibrary } from '../model/audio-track.model';
import { Work } from '../model/work.model';

/**
 * État de consultation d'une œuvre dans une bibliothèque.
 *
 * `not-found` est distinct de `found` sans récitation : une œuvre inexistante
 * et une œuvre sans récitation ne doivent jamais être confondues.
 */
export type LibraryWorkStatus = 'loading' | 'found' | 'not-found' | 'error';

/**
 * Page de détail commune aux bibliothèques Khassidas et Taissir.
 *
 * La bibliothèque et l'œuvre sont toutes deux issues de la configuration de
 * route. La page n'utilise que `LibraryCatalogService.getWorkDetails()` : ni
 * fixture, ni source locale directe, ni conversion audio locale.
 */
@Component({
  selector: 'app-library-work-detail',
  imports: [NgClass, RouterLink, Navbar, BottomNavComponent],
  templateUrl: './library-work-detail.html',
  styleUrl: './library-work-detail.css',
})
export class LibraryWorkDetail implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly catalog = inject(LibraryCatalogService);

  /**
   * L'application fonctionne sans zone : sans notification explicite, un état
   * mis à jour après un `await` ne déclencherait aucune détection de changement.
   */
  private readonly cdr = inject(ChangeDetectorRef);

  /** Bibliothèque configurée par la route. */
  readonly library: WorkLibrary = this.resolveLibrary();

  /** Identifiant de l'œuvre courant, dérivé de la route. */
  workId: string | null = null;

  status: LibraryWorkStatus = 'loading';
  work: Work | null = null;
  tracks: readonly LibraryWorkTrack[] = [];
  errorMessage: string | null = null;

  /** Compteur d'appels : un résultat obsolète est ignoré. */
  private requestIdCounter = 0;

  /** Abonnement au paramètre de route : renouvelé automatiquement à chaque changement. */
  private readonly paramMapSubscription = new Subscription();

  ngOnInit(): void {
    this.paramMapSubscription.add(
      this.route.paramMap.subscribe((params) => void this.load(params.get('workId'))),
    );
  }

  ngOnDestroy(): void {
    this.paramMapSubscription.unsubscribe();
  }

  /** Charge une œuvre et ses récitations converties. */
  async load(currentWorkId: string | null): Promise<void> {
    const requestId = ++this.requestIdCounter;
    this.workId = currentWorkId;
    this.work = null;
    this.tracks = [];
    this.errorMessage = null;
    this.status = currentWorkId === null ? 'not-found' : 'loading';

    if (currentWorkId === null) {
      this.cdr.markForCheck();
      return;
    }

    try {
      const details = await this.catalog.getWorkDetails(this.library, currentWorkId);

      if (requestId !== this.requestIdCounter) {
        // Un nouvel appel a remplacé celui-ci : on ignore la réponse périmée.
        return;
      }

      if (details.status === 'not-found' || details.work.library !== this.library) {
        this.status = 'not-found';
      } else {
        this.work = details.work;
        this.tracks = [...details.tracks];
        this.status = 'found';
        this.logRejected(details.rejected);
      }
    } catch (error) {
      if (requestId !== this.requestIdCounter) {
        return;
      }

      console.error('Erreur lors du chargement de l’œuvre :', error);
      this.errorMessage = 'Impossible de charger cette œuvre pour le moment.';
      this.status = 'error';
    }

    this.cdr.markForCheck();
  }

  /** Relance le chargement de l’œuvre courante après une erreur explicite. */
  retryLoad(): void {
    void this.load(this.workId);
  }

  /** Journal de développement uniquement : les rejets restent invisibles à l'utilisateur. */
  private logRejected(rejected: readonly RejectedLibraryRecording[]): void {
    if (!isDevMode() || rejected.length === 0) return;
    console.warn('Récitations ignorées pour cette œuvre :', rejected);
  }

  private resolveLibrary(): WorkLibrary {
    return readLibraryFromRoute(this.route);
  }

  /** Couleur sémantique de la bibliothèque courante. */
  get isKhassidas(): boolean {
    return this.library === 'khassidas';
  }
}
