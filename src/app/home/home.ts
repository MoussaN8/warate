import { NgClass } from '@angular/common';
import { ChangeDetectorRef, Component, inject, OnInit } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { toAudioTrack } from '../audio/adapters/preche.adapter';
import { LibraryPlayer } from '../audio/library-player';
import { PrechePlayer } from '../audio/preche-player';
import { BottomNavComponent } from '../components/bottom-nav/bottom-nav';
import { MediaArtwork } from '../components/media-artwork/media-artwork';
import { Navbar } from '../navbar/navbar';
import { AudioLibrary, AudioTrack, WorkLibrary, audioTrackKey } from '../model/audio-track.model';
import { Preche } from '../model/preche.model';
import { Recitant } from '../model/recitant.model';
import { StoredTrackDisplay } from '../model/stored-track.model';
import { Work } from '../model/work.model';
import { AudioService } from '../services/audio';
import { LibraryCatalogService } from '../services/library-catalog.service';
import { PRECHE_SOURCE } from '../services/preche-source';
import { RecentlyPlayedEntry, RecentlyPlayedService } from '../services/recently-played.service';

/** Filtre transversal de l'accueil. */
type HomeLibraryFilter = 'all' | 'preches' | 'khassidas' | 'taissir';

interface HomeLibraryFilterOption {
  id: HomeLibraryFilter;
  label: string;
}

/** Carte de la sélection rapide. */
interface HomeQuickCard {
  id: string;
  title: string;
  subtitle: string;
  icon: string;
  imageUrl?: string;
  library: AudioLibrary;
  /** Destination de la carte. */
  route: string[];
}

/** Contenu mis en avant dans « Sélection du moment ». */
interface HomeSpotlight {
  key: string;
  library: AudioLibrary;
  libraryLabel: string;
  title: string;
  author: string;
  imageUrl?: string;
  recitationCount: number;
  track: AudioTrack;
  display?: StoredTrackDisplay;
  preche?: Preche;
}

/** Carte auteur, récitant, groupe ou oustaz. */
interface HomePersonCard {
  key: string;
  name: string;
  subtitle: string;
  type: 'author' | 'individual' | 'group' | 'oustaz';
  library: AudioLibrary;
  imageUrl?: string;
  route: string[];
}

/** Section de personnes : cartes regroupées sous un titre. */
interface HomePersonSection {
  id: string;
  title: string;
  cards: HomePersonCard[];
}

/** Carte écoutable réutilisée par « Écoutés récemment » et « À découvrir ». */
interface HomePlayableCard {
  key: string;
  title: string;
  subtitle: string;
  imageUrl?: string;
  library: AudioLibrary;
  track: AudioTrack;
  display?: StoredTrackDisplay;
  preche?: Preche;
}

interface HomeOustazSummary {
  oustaz: string;
  count: number;
  imageUrl?: string;
}

/** Nombre de prêches affichés avant « Voir plus ». */
const PRECHES_PREVIEW_LIMIT = 6;

/** Nombre de cartes de personnes affichées avant « Tout afficher ». */
const PEOPLE_PREVIEW_LIMIT = 6;

/**
 * Page d'accueil de Waraté.
 *
 * Elle agrège les trois bibliothèques sans dupliquer leurs règles métier :
 * - Prêches : `PrecheService` (Firestore) et `PrechePlayer` ;
 * - Khassidas / Taissir : `LibraryCatalogService`, `LibraryPlayer` et les
 *   modèles existants ;
 * - historique : `RecentlyPlayedService`, alimenté par `AudioService`.
 *
 * Aucune donnée de démonstration n'est créée dans le composant. Lorsqu'une
 * information manque (image, auteur, photo de récitant), l'affichage s'adapte
 * avec un repli visuel explicite.
 */
@Component({
  selector: 'app-home',
  imports: [
    NgClass,
    RouterLink,
    FormsModule,
    Navbar,
    BottomNavComponent,
    MediaArtwork,
  ],
  templateUrl: './home.html',
  styleUrl: './home.css',
})
export class Home implements OnInit {
  readonly precheService = inject(PRECHE_SOURCE);
  readonly audioService = inject(AudioService);

  private readonly prechePlayer = inject(PrechePlayer);
  private readonly libraryPlayer = inject(LibraryPlayer);
  private readonly libraryCatalog = inject(LibraryCatalogService);
  private readonly recentlyPlayedService = inject(RecentlyPlayedService);
  private readonly cdr = inject(ChangeDetectorRef);

  /** État de lecture exposé en signal pour un rendu fiable en zoneless. */
  readonly isPlaying = toSignal(this.audioService.isPlaying$, { initialValue: false });

  /** Nombre de cartes de personnes affichées avant « Tout afficher ». */
  readonly peoplePreviewLimit = PEOPLE_PREVIEW_LIMIT;

  heroPreche?: Preche;
  currentYear: number = new Date().getFullYear();

  // Données Prêches (comportement historique conservé)
  allPreches: Preche[] = [];
  filteredPreches: Preche[] = [];
  oustazs: string[] = ['Tous'];

  // Filtres Prêches
  searchQuery: string = '';
  selectedOustaz: string = '';
  isLoading: boolean = true;
  errorMessage: string | null = null;

  // Découverte des bibliothèques
  readonly libraryFilters: readonly HomeLibraryFilterOption[] = [
    { id: 'all', label: 'Tout' },
    { id: 'preches', label: 'Prêches' },
    { id: 'khassidas', label: 'Khassidas' },
    { id: 'taissir', label: 'Taissir' },
  ];

  libraryFilter: HomeLibraryFilter = 'all';
  isDiscoveryLoading: boolean = true;
  discoveryError: string | null = null;

  private worksByLibrary: Record<WorkLibrary, Work[]> = {
    khassidas: [],
    taissir: [],
  };

  private recitantsByLibrary: Record<WorkLibrary, Recitant[]> = {
    khassidas: [],
    taissir: [],
  };

  private spotlights: Partial<Record<WorkLibrary, HomeSpotlight>> = {};

  recentExpanded = false;
  peopleExpanded = false;
  prechesExpanded = false;

  ngOnInit(): void {
    this.loadPreches();
    void this.loadDiscoveries();
  }

  /** Charge les prêches depuis Firestore puis applique les filtres en cours. */
  loadPreches(): void {
    this.precheService.getPreches().subscribe({
      next: (data) => {
        this.allPreches = data;

        const uniqueOustazs = Array.from(new Set(data.map((p) => p.oustaz).filter(Boolean)));
        this.oustazs = ['Tous', ...uniqueOustazs];

        if (data && data.length > 0) {
          const dureeRotationJour = 30;
          const millisecondeparJour = 1000 * 60 * 60 * 24;
          const indexActuel = Math.floor(
            Date.now() / (millisecondeparJour * dureeRotationJour),
          );
          const selectedIndex = indexActuel % data.length;
          this.heroPreche = data[selectedIndex];
        }

        this.applyFilter();
        this.isLoading = false;
        this.errorMessage = null;
        this.cdr.detectChanges();
      },
      error: (err) => {
        console.error('Erreur lors du chargement des prêches :', err);
        this.errorMessage = 'Impossible de charger les prêches pour le moment.';
        this.isLoading = false;
      },
    });
  }

  /** Relance le chargement après une erreur explicite. */
  retryLoad(): void {
    this.errorMessage = null;
    this.isLoading = true;
    this.loadPreches();
  }

  /** Charge les œuvres, récitants et contenus mis en avant des deux bibliothèques. */
  async loadDiscoveries(): Promise<void> {
    this.isDiscoveryLoading = true;
    this.discoveryError = null;

    try {
      const [khassidaWorks, taissirWorks, khassidaRecitants, taissirRecitants] = await Promise.all([
        this.libraryCatalog.getWorks('khassidas'),
        this.libraryCatalog.getWorks('taissir'),
        this.libraryCatalog.getRecitants('khassidas'),
        this.libraryCatalog.getRecitants('taissir'),
      ]);

      this.worksByLibrary = {
        khassidas: [...khassidaWorks],
        taissir: [...taissirWorks],
      };
      this.recitantsByLibrary = {
        khassidas: [...khassidaRecitants],
        taissir: [...taissirRecitants],
      };

      const [khassidaSpotlight, taissirSpotlight] = await Promise.all([
        this.buildSpotlight('khassidas'),
        this.buildSpotlight('taissir'),
      ]);

      this.spotlights = {
        ...(khassidaSpotlight === null ? {} : { khassidas: khassidaSpotlight }),
        ...(taissirSpotlight === null ? {} : { taissir: taissirSpotlight }),
      };
    } catch (error) {
      console.error('Erreur lors du chargement des bibliothèques :', error);
      this.discoveryError = 'Impossible de charger les bibliothèques pour le moment.';
      this.worksByLibrary = { khassidas: [], taissir: [] };
      this.recitantsByLibrary = { khassidas: [], taissir: [] };
      this.spotlights = {};
    } finally {
      this.isDiscoveryLoading = false;
      this.cdr.markForCheck();
    }
  }

  /** Relance la découverte sans toucher aux prêches déjà chargés. */
  retryDiscoveries(): void {
    void this.loadDiscoveries();
  }

  /**
   * Sélectionne la première œuvre illustrée disposant d'au moins une récitation.
   *
   * Le parcours est déterministe et n'invente rien : une œuvre sans récitation
   * ou sans image valide reste écartée au profit de la suivante.
   */
  private async buildSpotlight(library: WorkLibrary): Promise<HomeSpotlight | null> {
    const works = this.worksByLibrary[library];
    const ordered = [
      ...works.filter((work) => Boolean(work.imageUrl)),
      ...works.filter((work) => !work.imageUrl),
    ];

    for (const work of ordered) {
      const details = await this.libraryCatalog.getWorkDetails(library, work.id);

      if (details.status !== 'found' || details.tracks.length === 0) {
        continue;
      }

      const firstTrack = details.tracks[0];

      return {
        key: `${library}:${work.id}`,
        library,
        libraryLabel: this.libraryLabel(library),
        title: work.titre,
        author: work.auteur,
        imageUrl: work.imageUrl ?? firstTrack.track.imageUrl,
        recitationCount: details.tracks.length,
        track: firstTrack.track,
        display: firstTrack.display,
      };
    }

    return null;
  }

  // ---------------------------------------------------------------------------
  // Filtre transversal
  // ---------------------------------------------------------------------------

  selectLibraryFilter(filter: HomeLibraryFilter): void {
    this.libraryFilter = filter;
    this.recentExpanded = false;
    this.peopleExpanded = false;
    this.prechesExpanded = false;
  }

  get showPrechesSection(): boolean {
    return (
      this.searchActive ||
      this.libraryFilter === 'all' ||
      this.libraryFilter === 'preches'
    );
  }

  /** Vrai dès qu'une recherche est saisie, même partiellement. */
  get searchActive(): boolean {
    return this.searchQuery.trim().length > 0;
  }

  // ---------------------------------------------------------------------------
  // Sélection rapide
  // ---------------------------------------------------------------------------

  get quickCards(): HomeQuickCard[] {
    const khassidaWork = this.workQuickCard('khassidas');
    const taissirWork = this.workQuickCard('taissir');
    const khassidaAuthor = this.authorQuickCard('khassidas');
    const taissirAuthor = this.authorQuickCard('taissir');
    const khassidaRecitant = this.recitantQuickCard('khassidas');
    const taissirRecitant = this.recitantQuickCard('taissir');
    const oustazCards = this.oustazQuickCards();

    switch (this.libraryFilter) {
      case 'preches':
        return oustazCards;
      case 'khassidas':
        return this.compact([
          khassidaWork,
          this.workQuickCard('khassidas', 1),
          khassidaAuthor,
          khassidaRecitant,
        ]);
      case 'taissir':
        return this.compact([
          taissirWork,
          this.workQuickCard('taissir', 1),
          taissirAuthor,
          taissirRecitant,
        ]);
      default:
        return this.compact([
          khassidaWork,
          taissirWork,
          oustazCards[0] ?? null,
          khassidaRecitant ?? taissirRecitant,
        ]);
    }
  }

  private workQuickCard(library: WorkLibrary, index = 0): HomeQuickCard | null {
    const works = this.orderedWorks(library);
    const work = works[index];

    if (work === undefined) {
      return null;
    }

    return {
      id: `work:${library}:${work.id}`,
      title: work.titre,
      subtitle: work.auteur,
      icon: 'pi-book',
      ...(work.imageUrl === undefined ? {} : { imageUrl: work.imageUrl }),
      library,
      route: ['/', library, 'oeuvre', work.id],
    };
  }

  private authorQuickCard(library: WorkLibrary): HomeQuickCard | null {
    const authors = this.authorsOf(library);
    const author = authors[0];

    if (author === undefined) {
      return null;
    }

    return {
      id: `author:${library}:${author.nom}`,
      title: author.nom,
      subtitle: `${author.workCount} œuvre${author.workCount === 1 ? '' : 's'}`,
      icon: 'pi-pen-to-square',
      ...(author.imageUrl === undefined ? {} : { imageUrl: author.imageUrl }),
      library,
      route: ['/', library, 'auteur', author.nom],
    };
  }

  private recitantQuickCard(library: WorkLibrary): HomeQuickCard | null {
    const recitant = this.recitantsByLibrary[library][0];

    if (recitant === undefined) {
      return null;
    }

    return {
      id: `recitant:${library}:${recitant.id}`,
      title: recitant.nom,
      subtitle: recitant.type === 'group' ? 'Groupe' : 'Récitant',
      icon: recitant.type === 'group' ? 'pi-users' : 'pi-user',
      ...(recitant.imageUrl === undefined ? {} : { imageUrl: recitant.imageUrl }),
      library,
      route: ['/', library, 'recitant', recitant.id],
    };
  }

  private oustazQuickCards(): HomeQuickCard[] {
    return this.topOustazs.slice(0, 4).map((summary) => ({
      id: `oustaz:${summary.oustaz}`,
      title: summary.oustaz,
      subtitle: `${summary.count} prêche${summary.count === 1 ? '' : 's'}`,
      icon: 'pi-microphone',
      ...(summary.imageUrl === undefined ? {} : { imageUrl: summary.imageUrl }),
      library: 'preches',
      route: ['/', 'preches', 'oustaz', summary.oustaz],
    }));
  }

  private orderedWorks(library: WorkLibrary): Work[] {
    const works = this.worksByLibrary[library];
    return [...works.filter((work) => Boolean(work.imageUrl)), ...works.filter((w) => !w.imageUrl)];
  }

  private compact<T>(values: readonly (T | null | undefined)[]): T[] {
    return values.filter((value): value is T => value !== null && value !== undefined);
  }

  // ---------------------------------------------------------------------------
  // Sélection du moment
  // ---------------------------------------------------------------------------

  get spotlight(): HomeSpotlight | null {
    switch (this.libraryFilter) {
      case 'khassidas':
        return this.spotlights.khassidas ?? null;
      case 'taissir':
        return this.spotlights.taissir ?? null;
      case 'preches':
        return this.precheSpotlight();
      default:
        return this.spotlights.khassidas ?? this.spotlights.taissir ?? this.precheSpotlight();
    }
  }

  private precheSpotlight(): HomeSpotlight | null {
    const preche = this.heroPreche;

    if (preche === undefined) {
      return null;
    }

    return {
      key: `preche-spotlight:${preche.id}`,
      library: 'preches',
      libraryLabel: 'Prêches',
      title: preche.titre,
      author: preche.oustaz,
      imageUrl: preche.imageUrl || undefined,
      recitationCount: 1,
      track: toAudioTrack(preche),
      preche,
    };
  }

  playSpotlight(): void {
    const spotlight = this.spotlight;

    if (spotlight === null) {
      return;
    }

    if (spotlight.preche !== undefined) {
      this.prechePlayer.play(spotlight.preche);
      return;
    }

    this.libraryPlayer.play({
      track: spotlight.track,
      display: spotlight.display ?? {},
    });
  }

  isSpotlightCurrent(): boolean {
    const spotlight = this.spotlight;
    return spotlight === null ? false : this.audioService.isCurrentTrack(spotlight.track);
  }

  isSpotlightPlaying(): boolean {
    return this.isPlaying() && this.isSpotlightCurrent();
  }

  // ---------------------------------------------------------------------------
  // Écoutés récemment / À découvrir
  // ---------------------------------------------------------------------------

  get recentCards(): HomePlayableCard[] {
    const history = this.historyCards;

    return history.length > 0 ? history : this.discoverCards;
  }

  get recentTitle(): string {
    return this.historyCards.length > 0 ? 'Écoutés récemment' : 'À découvrir';
  }

  get visibleRecentCards(): HomePlayableCard[] {
    const cards = this.recentCards;
    return this.recentExpanded ? cards : cards.slice(0, 4);
  }

  toggleRecent(): void {
    this.recentExpanded = !this.recentExpanded;
  }

  private get historyCards(): HomePlayableCard[] {
    return this.recentlyPlayedService
      .items()
      .filter(
        (entry) =>
          this.libraryFilter === 'all' || entry.track.library === this.libraryFilter,
      )
      .map((entry) => this.toPlayableFromHistory(entry));
  }

  private toPlayableFromHistory(entry: RecentlyPlayedEntry): HomePlayableCard {
    const track = entry.track;
    const display = entry.display;

    return {
      key: audioTrackKey(track),
      title: track.titre,
      subtitle: display?.author ?? track.interprete ?? this.libraryLabel(track.library),
      ...(track.imageUrl === undefined ? {} : { imageUrl: track.imageUrl }),
      library: track.library,
      track,
      ...(display === undefined ? {} : { display }),
      ...(track.library === 'preches' ? { preche: this.toPreche(track, display) } : {}),
    };
  }

  private get discoverCards(): HomePlayableCard[] {
    const cards: HomePlayableCard[] = [];

    for (const library of ['khassidas', 'taissir'] as const) {
      if (this.libraryFilter !== 'all' && this.libraryFilter !== library) {
        continue;
      }

      const spotlight = this.spotlights[library];

      if (spotlight === undefined) {
        continue;
      }

      cards.push({
        key: `discover:${spotlight.key}`,
        title: spotlight.title,
        subtitle: spotlight.author,
        ...(spotlight.imageUrl === undefined ? {} : { imageUrl: spotlight.imageUrl }),
        library,
        track: spotlight.track,
        ...(spotlight.display === undefined ? {} : { display: spotlight.display }),
      });
    }

    if (this.libraryFilter === 'all' || this.libraryFilter === 'preches') {
      const preche = this.heroPreche;

      if (preche !== undefined) {
        cards.push({
          key: `discover:preche:${preche.id}`,
          title: preche.titre,
          subtitle: preche.oustaz,
          ...(preche.imageUrl ? { imageUrl: preche.imageUrl } : {}),
          library: 'preches',
          track: toAudioTrack(preche),
          preche,
        });
      }
    }

    return cards;
  }

  playCard(card: HomePlayableCard): void {
    if (card.preche !== undefined) {
      this.prechePlayer.play(card.preche);
      return;
    }

    this.libraryPlayer.play({
      track: card.track,
      display: card.display ?? {},
    });
  }

  isCardCurrent(card: HomePlayableCard): boolean {
    return this.audioService.isCurrentTrack(card.track);
  }

  isCardPlaying(card: HomePlayableCard): boolean {
    return this.isPlaying() && this.isCardCurrent(card);
  }

  // ---------------------------------------------------------------------------
  // Auteurs, Khassidas, Taissir
  // ---------------------------------------------------------------------------

  get peopleCards(): HomePersonCard[] {
    const authors: HomePersonCard[] = [];
    const individuals: HomePersonCard[] = [];
    const groups: HomePersonCard[] = [];

    for (const library of ['khassidas', 'taissir'] as const) {
      if (this.libraryFilter !== 'all' && this.libraryFilter !== library) {
        continue;
      }

      for (const author of this.authorsOf(library)) {
        authors.push({
          key: `author:${library}:${author.nom}`,
          name: author.nom,
          subtitle: `${author.workCount} œuvre${author.workCount === 1 ? '' : 's'}`,
          type: 'author',
          library,
          ...(author.imageUrl === undefined ? {} : { imageUrl: author.imageUrl }),
          route: ['/', library, 'auteur', author.nom],
        });
      }

      for (const recitant of this.recitantsByLibrary[library]) {
        const card: HomePersonCard = {
          key: `recitant:${library}:${recitant.id}`,
          name: recitant.nom,
          subtitle: recitant.type === 'group' ? 'Ensemble vocal' : 'Récitation',
          type: recitant.type,
          library,
          ...(recitant.imageUrl === undefined ? {} : { imageUrl: recitant.imageUrl }),
          route: ['/', library, 'recitant', recitant.id],
        };

        if (recitant.type === 'group') {
          groups.push(card);
        } else {
          individuals.push(card);
        }
      }
    }

    const oustazCards: HomePersonCard[] =
      this.libraryFilter === 'all' || this.libraryFilter === 'preches'
        ? this.topOustazs.map((summary) => ({
            key: `oustaz-person:${summary.oustaz}`,
            name: summary.oustaz,
            subtitle: `${summary.count} prêche${summary.count === 1 ? '' : 's'}`,
            type: 'oustaz',
            library: 'preches',
            ...(summary.imageUrl === undefined ? {} : { imageUrl: summary.imageUrl }),
            route: ['/', 'preches', 'oustaz', summary.oustaz],
          }))
        : [];

    if (this.libraryFilter === 'preches') {
      return oustazCards;
    }

    if (this.libraryFilter === 'khassidas' || this.libraryFilter === 'taissir') {
      return [...authors, ...individuals, ...groups];
    }

    return this.interleave([authors, individuals, groups, oustazCards]);
  }

  /**
   * Cartes de la section « Auteurs » : seules les oustaz, sans doublon de
   * nom (un même nom désigne la même personne). Les œuvres (auteurs) ne
   * sont plus affichées sur l'accueil.
   */
  get authorCards(): HomePersonCard[] {
    const seen = new Set<string>();
    const cards: HomePersonCard[] = [];

    for (const card of this.peopleCards) {
      if (card.type !== 'oustaz') {
        continue;
      }
      const key = this.normalizePersonName(card.name);
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      cards.push(card);
    }

    return cards;
  }

  /** Normalise un nom de personne pour le dédoublonnage (espaces/casse). */
  private normalizePersonName(name: string): string {
    return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('fr');
  }

  /** Cartes de la section « Khassidas » : récitants de khassidas (individuels et groupes). */
  get khassidasCards(): HomePersonCard[] {
    return this.peopleCards.filter(
      (card) => card.library === 'khassidas' && card.type !== 'author',
    );
  }

  /** Cartes de la section « Taissir » : récitants de taissir (individuels et groupes). */
  get taissirCards(): HomePersonCard[] {
    return this.peopleCards.filter(
      (card) => card.library === 'taissir' && card.type !== 'author',
    );
  }

  /** Sections de personnes affichées sur l'accueil. */
  get peopleSections(): HomePersonSection[] {
    return [
      { id: 'authors', title: 'Auteurs', cards: this.authorCards },
      { id: 'khassidas', title: 'Khassidas', cards: this.khassidasCards },
      { id: 'taissir', title: 'Taissir', cards: this.taissirCards },
    ];
  }

  /** Cartes visibles d'une section (réduction à `peoplePreviewLimit` à moins d'être étendue). */
  visiblePersonCards(cards: HomePersonCard[]): HomePersonCard[] {
    return this.peopleExpanded ? cards : cards.slice(0, this.peoplePreviewLimit);
  }

  togglePeople(): void {
    this.peopleExpanded = !this.peopleExpanded;
  }

  private authorsOf(library: WorkLibrary): {
    nom: string;
    workCount: number;
    imageUrl?: string;
  }[] {
    const counts = new Map<string, { workCount: number; imageUrl?: string }>();

    for (const work of this.worksByLibrary[library]) {
      const current = counts.get(work.auteur);
      const imageUrl = current?.imageUrl ?? work.imageUrl;

      counts.set(work.auteur, {
        workCount: (current?.workCount ?? 0) + 1,
        ...(imageUrl === undefined ? {} : { imageUrl }),
      });
    }

    return [...counts].map(([nom, summary]) => ({
      nom,
      workCount: summary.workCount,
      ...(summary.imageUrl === undefined ? {} : { imageUrl: summary.imageUrl }),
    }));
  }

  private interleave<T>(groups: readonly (readonly T[])[]): T[] {
    const result: T[] = [];
    const maxLength = Math.max(0, ...groups.map((group) => group.length));

    for (let index = 0; index < maxLength; index += 1) {
      for (const group of groups) {
        if (index < group.length) {
          result.push(group[index]);
        }
      }
    }

    return result;
  }

  // ---------------------------------------------------------------------------
  // Prêches
  // ---------------------------------------------------------------------------

  get topOustazs(): HomeOustazSummary[] {
    const counts = new Map<string, { oustaz: string; count: number; imageUrl?: string }>();

    for (const preche of this.allPreches) {
      const name = preche.oustaz?.trim();
      if (!name) {
        continue;
      }

      const key = this.normalizePersonName(name);
      const current = counts.get(key);
      const imageUrl = current?.imageUrl ?? (preche.imageUrl || undefined);

      counts.set(key, {
        oustaz: current?.oustaz ?? name,
        count: (current?.count ?? 0) + 1,
        ...(imageUrl === undefined ? {} : { imageUrl }),
      });
    }

    return [...counts.values()].sort(
      (left, right) =>
        right.count - left.count || left.oustaz.localeCompare(right.oustaz, 'fr'),
    );
  }

  /** Prêches affichés : aperçu borné hors recherche, liste complète sinon. */
  get visiblePreches(): Preche[] {
    if (this.searchActive || this.prechesExpanded) {
      return this.filteredPreches;
    }

    return this.filteredPreches.slice(0, PRECHES_PREVIEW_LIMIT);
  }

  /** Vrai lorsque l'aperçu masque encore des prêches. */
  get hasMorePreches(): boolean {
    return !this.searchActive && this.filteredPreches.length > PRECHES_PREVIEW_LIMIT;
  }

  togglePreches(): void {
    this.prechesExpanded = !this.prechesExpanded;
  }

  play(preche: Preche): void {
    this.prechePlayer.play(preche);
  }

  onCardKeydown(event: KeyboardEvent, preche: Preche): void {
    if (event.target !== event.currentTarget) {
      return;
    }

    if (event.key !== 'Enter' && event.key !== ' ') {
      return;
    }

    if (event.key === ' ') {
      event.preventDefault();
    }

    this.play(preche);
  }

  toggleHeroPlay(preche: Preche): void {
    this.prechePlayer.play(preche);
  }

  isCurrentPlaying(preche: Preche): boolean {
    return this.audioService.isCurrentTrack(toAudioTrack(preche));
  }

  /**
   * Met à jour la recherche puis filtre immédiatement.
   *
   * Le filtre est appliqué ici plutôt que dans un `(ngModelChange)` parallèle
   * au `[(ngModel)]` : l'ordre des deux écouteurs ferait sinon lire l'ancienne
   * valeur et afficherait toute la liste.
   */
  onSearchQueryChange(value: string): void {
    this.searchQuery = value;
    this.applyFilter();
  }

  applyFilter(): void {
    const query = this.searchQuery.trim().toLowerCase();
    this.prechesExpanded = false;

    this.filteredPreches = this.allPreches.filter((preche) => {
      // Les documents Firestore peuvent omettre un champ : une recherche ne
      // doit jamais échouer sur une donnée incomplète.
      const titre = (preche.titre ?? '').toLowerCase();
      const oustaz = (preche.oustaz ?? '').toLowerCase();

      const matchesQuery = !query || titre.includes(query) || oustaz.includes(query);

      const matchesOustaz = !this.selectedOustaz || preche.oustaz === this.selectedOustaz;

      return matchesQuery && matchesOustaz;
    });
  }

  selectOustaz(oustaz: string): void {
    this.selectedOustaz = oustaz === 'Tous' ? '' : oustaz;
    this.applyFilter();
  }

  // ---------------------------------------------------------------------------
  // Utilitaires d'affichage
  // ---------------------------------------------------------------------------

  libraryLabel(library: AudioLibrary): string {
    switch (library) {
      case 'preches':
        return 'Prêches';
      case 'khassidas':
        return 'Khassidas';
      case 'taissir':
        return 'Taissir';
    }
  }

  libraryAccentClass(library: AudioLibrary): string {
    switch (library) {
      case 'preches':
        return 'text-rose-300';
      case 'khassidas':
        return 'text-emerald-400';
      case 'taissir':
        return 'text-amber-400';
    }
  }

  personIconToneClass(type: HomePersonCard['type']): string {
    switch (type) {
      case 'author':
        return 'text-emerald-300/80';
      case 'individual':
        return 'text-sky-300/80';
      case 'group':
        return 'text-amber-300/80';
      case 'oustaz':
        return 'text-rose-300/80';
    }
  }

  private toPreche(track: AudioTrack, display?: StoredTrackDisplay): Preche {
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

  formatTime(seconds: number): string {
    if (!seconds || isNaN(seconds)) return '0:00';
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  }
}
