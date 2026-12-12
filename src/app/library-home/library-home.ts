import { NgClass } from '@angular/common';
import { ChangeDetectorRef, Component, inject, OnInit } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { BottomNavComponent } from '../components/bottom-nav/bottom-nav';
import { readLibraryFromRoute } from '../library/library-route';
import { WorkLibrary } from '../model/audio-track.model';
import { Recitant } from '../model/recitant.model';
import { Work } from '../model/work.model';
import { Navbar } from '../navbar/navbar';
import { LibraryCatalogService } from '../services/library-catalog.service';

/**
 * Page d'accueil commune aux bibliothèques Khassidas et Taissir.
 *
 * La bibliothèque affichée est fixée par les données de route (`data.library`).
 * La page ne lit que `LibraryCatalogService` : aucune fixture, aucun accès
 * direct à la source locale, aucune lecture audio ni téléchargement.
 */
@Component({
  selector: 'app-library-home',
  imports: [NgClass, RouterLink, Navbar, BottomNavComponent],
  templateUrl: './library-home.html',
  styleUrl: './library-home.css',
})
export class LibraryHome implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly catalog = inject(LibraryCatalogService);

  /**
   * L'application fonctionne sans zone : sans notification explicite, un état
   * mis à jour après un `await` ne déclencherait aucune détection de changement.
   */
  private readonly cdr = inject(ChangeDetectorRef);

  /** Bibliothèque configurée par la route. */
  readonly library: WorkLibrary = this.resolveLibrary();

  works: Work[] = [];
  recitants: Recitant[] = [];

  isLoading = true;
  errorMessage: string | null = null;

  ngOnInit(): void {
    void this.load();
  }

  /** Charge les œuvres et les récitants, puis déduit les auteurs. */
  async load(): Promise<void> {
    this.isLoading = true;
    this.errorMessage = null;

    try {
      const [works, recitants] = await Promise.all([
        this.catalog.getWorks(this.library),
        this.catalog.getRecitants(this.library),
      ]);

      this.works = [...works];
      this.recitants = [...recitants];
      this.isLoading = false;
    } catch (error) {
      const code = (error as { code?: unknown })?.code;
      console.error(
        'Erreur lors du chargement de la bibliothèque :' +
          (typeof code === 'string' ? ` [${code}]` : ''),
        error,
      );
      this.works = [];
      this.recitants = [];
      this.errorMessage = 'Impossible de charger cette bibliothèque pour le moment.';
      this.isLoading = false;
    }

    this.cdr.markForCheck();
  }

  /** Relance le chargement après une erreur explicite. */
  retryLoad(): void {
    void this.load();
  }

  get isKhassidas(): boolean {
    return this.library === 'khassidas';
  }

  get libraryTitle(): string {
    return this.isKhassidas ? 'Khassidas' : 'Taissir';
  }

  get libraryDescription(): string {
    return this.isKhassidas
      ? 'Poèmes, panégyriques et invocations des grandes figures soufies.'
      : 'Commentaires, tafsir et récitations pour approfondir la compréhension.';
  }

  private resolveLibrary(): WorkLibrary {
    return readLibraryFromRoute(this.route);
  }
}
