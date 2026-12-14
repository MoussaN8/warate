import { NgClass } from '@angular/common';
import { ChangeDetectorRef, Component, inject, OnInit } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { toAudioTrack } from '../audio/adapters/preche.adapter';
import { LibraryPlayer } from '../audio/library-player';
import { PrechePlayer } from '../audio/preche-player';
import { BottomNavComponent } from '../components/bottom-nav/bottom-nav';
import { ContactSection } from '../contact/contact-section';
import { MediaArtwork } from '../components/media-artwork/media-artwork';
import { Navbar } from '../navbar/navbar';
import { AudioLibrary, AudioTrack, WorkLibrary, audioTrackKey } from '../model/audio-track.model';
import { Preche } from '../model/preche.model';
import { StoredTrackDisplay } from '../model/stored-track.model';
import { Work } from '../model/work.model';
import { AudioService } from '../services/audio';
import { LibraryCatalogService, LibraryWorkTrack } from '../services/library-catalog.service';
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
    ContactSection,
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

  private tracksByLibrary: Record<WorkLibrary, LibraryWorkTrack[]> = {
    khassidas: [],
    taissir: [],
  };

  private spotlights: Partial<Record<WorkLibrary, HomeSpotlight>> = {};

  recentExpanded = false;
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
          const indexActuel = Math.floor(Date.now() / (millisecondeparJour * dureeRotationJour));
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
      const [khassidaWorks, taissirWorks, khassidaTracks, taissirTracks] = await Promise.all([
        this.libraryCatalog.getWorks('khassidas'),
        this.libraryCatalog.getWorks('taissir'),
        this.libraryCatalog.getAllTracks('khassidas'),
        this.libraryCatalog.getAllTracks('taissir'),
      ]);

      this.worksByLibrary = {
        khassidas: [...khassidaWorks],
        taissir: [...taissirWorks],
      };
      this.tracksByLibrary = {
        khassidas: [...khassidaTracks.tracks],
        taissir: [...taissirTracks.tracks],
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
      const code = (error as { code?: unknown })?.code;
      console.error(
        'Erreur lors du chargement des bibliothèques :' +
          (typeof code === 'string' ? ` [${code}]` : ''),
        error,
      );
      this.discoveryError = 'Impossible de charger les bibliothèques pour le moment.';
      this.worksByLibrary = { khassidas: [], taissir: [] };
      this.tracksByLibrary = { khassidas: [], taissir: [] };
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
        author: work.categorie,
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
    this.prechesExpanded = false;
  }

  get showPrechesSection(): boolean {
    return this.searchActive || this.libraryFilter === 'all' || this.libraryFilter === 'preches';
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
    const oustazCards = this.oustazQuickCards();

    switch (this.libraryFilter) {
      case 'preches':
        return oustazCards;
      case 'khassidas':
        return this.compact([khassidaWork, this.workQuickCard('khassidas', 1)]);
      case 'taissir':
        return this.compact([taissirWork, this.workQuickCard('taissir', 1)]);
      default:
        return this.compact([khassidaWork, taissirWork, oustazCards[0] ?? null]);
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
      subtitle: work.categorie,
      icon: 'pi-book',
      ...(work.imageUrl === undefined ? {} : { imageUrl: work.imageUrl }),
      library,
      route: ['/', library, 'oeuvre', work.id],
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

  /** Cartes Khassidas / Taissir de l'accueil (aucune carte de récitant). */
  get libraryCards(): HomePlayableCard[] {
    const library: WorkLibrary | null =
      this.libraryFilter === 'taissir'
        ? 'taissir'
        : this.libraryFilter === 'preches'
          ? null
          : 'khassidas';

    if (library === null) {
      return [];
    }

    return this.tracksByLibrary[library].map((entry) => ({
      key: audioTrackKey(entry.track),
      title: entry.track.titre,
      subtitle: entry.recitant.nom,
      ...(entry.track.imageUrl === undefined ? {} : { imageUrl: entry.track.imageUrl }),
      library,
      track: entry.track,
      display: entry.display,
    }));
  }

  /** Titre de la section bibliothèque de l'accueil. */
  get librarySectionTitle(): string {
    return this.libraryFilter === 'taissir' ? 'Taissir' : 'Khassidas';
  }

  /** Nombre de khassidas/taissirs mis en avant sur l'accueil. */
  readonly libraryPreviewLimit = 6;

  /** Page de la bibliothèque correspondant au filtre actif. */
  get libraryRoute(): string {
    return this.libraryFilter === 'taissir' ? '/taissir' : '/khassidas';
  }

  /** Aperçu borné de la bibliothèque sélectionnée. */
  get visibleLibraryCards(): HomePlayableCard[] {
    return this.libraryCards.slice(0, this.libraryPreviewLimit);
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
      .filter((entry) => this.libraryFilter === 'all' || entry.track.library === this.libraryFilter)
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
  // Prêches
  // ---------------------------------------------------------------------------

  /** Normalise un nom de personne pour le dédoublonnage (espaces/casse). */
  private normalizePersonName(name: string): string {
    return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('fr');
  }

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
      (left, right) => right.count - left.count || left.oustaz.localeCompare(right.oustaz, 'fr'),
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
