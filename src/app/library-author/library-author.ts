import { NgClass } from '@angular/common';
import { ChangeDetectorRef, Component, inject, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';

import { BottomNavComponent } from '../components/bottom-nav/bottom-nav';
import { Navbar } from '../navbar/navbar';
import { readLibraryFromRoute } from '../library/library-route';
import { LibraryCatalogService } from '../services/library-catalog.service';
import { WorkLibrary } from '../model/audio-track.model';
import { Work } from '../model/work.model';

/**
 * État de consultation d'un auteur dans une bibliothèque.
 *
 * `not-found` est distinct de `found` avec une liste vide : un auteur sans
 * œuvre reste consultable côté données, mais dans cette phase une liste vide
 * signifie un auteur absent de la bibliothèque demandée.
 */
export type LibraryAuthorStatus = 'loading' | 'found' | 'not-found' | 'error';

/**
 * Page de détail d'un auteur au sein d'une bibliothèque Khassidas ou Taissir.
 *
 * Les œuvres sont récupérées via `LibraryCatalogService.getWorksByAuthor()`.
 * Chaque œuvre peut être ouverte sur sa page de détail.
 */
@Component({
  selector: 'app-library-author',
  imports: [NgClass, RouterLink, Navbar, BottomNavComponent],
  templateUrl: './library-author.html',
  styleUrl: './library-author.css',
})
export class LibraryAuthor implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly catalog = inject(LibraryCatalogService);

  private readonly cdr = inject(ChangeDetectorRef);

  readonly library: WorkLibrary = this.resolveLibrary();

  authorName: string | null = null;
  status: LibraryAuthorStatus = 'loading';
  works: readonly Work[] = [];
  errorMessage: string | null = null;

  private requestIdCounter = 0;
  private readonly paramMapSubscription = new Subscription();

  ngOnInit(): void {
    this.paramMapSubscription.add(
      this.route.paramMap.subscribe((params) => void this.load(params.get('authorName'))),
    );
  }

  ngOnDestroy(): void {
    this.paramMapSubscription.unsubscribe();
  }

  async load(authorName: string | null): Promise<void> {
    const requestId = ++this.requestIdCounter;
    this.authorName = authorName;
    this.works = [];
    this.errorMessage = null;
    this.status = authorName === null ? 'not-found' : 'loading';
    // Zoneless : la réinitialisation synchrone doit elle aussi planifier un rendu,
    // sinon l'ancien contenu reste visible jusqu'à la fin de la requête.
    this.cdr.markForCheck();

    if (authorName === null) {
      return;
    }

    try {
      const works = await this.catalog.getWorksByAuthor(this.library, authorName);

      if (requestId !== this.requestIdCounter) {
        // Un nouvel appel a remplacé celui-ci : on ignore la réponse périmée.
        return;
      }

      if (works.length === 0) {
        this.status = 'not-found';
      } else {
        this.works = [...works];
        this.status = 'found';
      }
    } catch (error) {
      if (requestId !== this.requestIdCounter) {
        return;
      }

      console.error('Erreur lors du chargement de l’auteur :', error);
      this.errorMessage = 'Impossible de charger cet auteur pour le moment.';
      this.status = 'error';
    }

    this.cdr.markForCheck();
  }

  /** Relance le chargement de l’auteur courant après une erreur explicite. */
  retryLoad(): void {
    void this.load(this.authorName);
  }

  private resolveLibrary(): WorkLibrary {
    return readLibraryFromRoute(this.route);
  }

  /** Couleur sémantique de la bibliothèque courante. */
  get isKhassidas(): boolean {
    return this.library === 'khassidas';
  }
}
