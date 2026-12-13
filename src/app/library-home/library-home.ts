import { NgClass } from '@angular/common';
import { ChangeDetectorRef, Component, inject, OnInit } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { BottomNavComponent } from '../components/bottom-nav/bottom-nav';
import { ContactSection } from '../contact/contact-section';
import { readLibraryFromRoute } from '../library/library-route';
import { WorkLibrary, audioTrackKey } from '../model/audio-track.model';
import { Recitant } from '../model/recitant.model';
import { Work } from '../model/work.model';
import { Navbar } from '../navbar/navbar';
import { LibraryCatalogService, LibraryWorkTrack } from '../services/library-catalog.service';
import { AudioService } from '../services/audio';
import { LibraryPlayer } from '../audio/library-player';

type LibraryTab = 'tracks' | 'recitants';

export interface RecitantSummary {
  recitant: Recitant;
  count: number;
  cover?: string;
}

/**
 * Page d'accueil commune aux bibliothèques Khassidas et Taissir.
 *
 * Les deux bibliothèques partagent exactement la même interface : la route
 * (`data.library`) alimente les textes et le catalogue. Seuls les documents
 * Firestore de la catégorie correspondante sont chargés par
 * `LibraryCatalogService`.
 */
@Component({
  selector: 'app-library-home',
  imports: [NgClass, RouterLink, Navbar, BottomNavComponent, ContactSection],
  templateUrl: './library-home.html',
  styleUrl: './library-home.css',
})
export class LibraryHome implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly catalog = inject(LibraryCatalogService);
  private readonly audio = inject(AudioService);
  private readonly player = inject(LibraryPlayer);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly library: WorkLibrary = this.resolveLibrary();

  works: Work[] = [];
  recitants: Recitant[] = [];
  /** Tous les enregistrements de la bibliothèque (cartes et récitants). */
  allTracks: LibraryWorkTrack[] = [];
  recitantSummaries: RecitantSummary[] = [];

  isLoading = true;
  errorMessage: string | null = null;

  /** Onglet actif : enregistrements ou récitants. */
  activeTab: LibraryTab = 'tracks';

  private readonly currentTrack = toSignal(this.audio.currentTrack$);
  private readonly isPlaying = toSignal(this.audio.isPlaying$, { initialValue: false });

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.isLoading = true;
    this.errorMessage = null;

    try {
      const [works, recitants, all] = await Promise.all([
        this.catalog.getWorks(this.library),
        this.catalog.getRecitants(this.library),
        this.catalog.getAllTracks(this.library),
      ]);
      this.works = [...works];
      this.recitants = [...recitants];
      this.allTracks = [...all.tracks];
      this.recitantSummaries = this.buildRecitantSummaries(this.allTracks);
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
      this.allTracks = [];
      this.recitantSummaries = [];
      this.errorMessage = 'Impossible de charger cette bibliothèque pour le moment.';
      this.isLoading = false;
    }

    this.cdr.markForCheck();
  }

  retryLoad(): void {
    void this.load();
  }

  setTab(tab: LibraryTab): void {
    this.activeTab = tab;
  }

  get isKhassidas(): boolean {
    return this.library === 'khassidas';
  }

  get libraryTitle(): string {
    return this.isKhassidas ? 'Khassidas' : 'Taissir';
  }

  get libraryDescription(): string {
    return this.isKhassidas
      ? "Découvrez les khassidas de Cheikh Ahmadou Bamba (Serigne Touba), des œuvres poétiques et spirituelles empreintes d'amour pour le Prophète Mouhammad ﷺ, de dévotion envers Allah et d'enseignements pour l'élévation de l'âme."
      : "Découvrez les Taissir d'El Hadji Malick Sy, des écrits empreints de spiritualité et de sagesse, transmis à travers les générations et porteurs de précieux enseignements religieux.";
  }

  /** Titre de la section des enregistrements, adapté à la bibliothèque. */
  get tracksSectionTitle(): string {
    return this.isKhassidas ? 'Œuvres majeures' : 'Taissirs';
  }

  /**
   * Libellé de l'onglet et de la section des récitants.
   *
   * Seule la bibliothèque Khassidas comporte des kourels ; Taissir est
   * exclusivement constituée de récitants.
   */
  get recitantsLabel(): string {
    return this.isKhassidas ? 'Récitants & Kourels' : 'Récitants';
  }

  /** Message d'état vide adapté à la bibliothèque. */
  get tracksEmptyTitle(): string {
    return this.isKhassidas ? 'Aucune khassida disponible' : 'Aucun taissir disponible';
  }

  /** Libellé du compteur d'un récitant. */
  recitantTrackCount(count: number): string {
    const noun = this.isKhassidas ? 'enregistrement' : 'taissir';
    return `${count} ${noun}${count > 1 ? 's' : ''}`;
  }

  play(entry: LibraryWorkTrack): void {
    this.player.play(entry);
  }

  isCurrent(entry: LibraryWorkTrack): boolean {
    const current = this.currentTrack();
    return current != null && audioTrackKey(current) === audioTrackKey(entry.track);
  }

  isPlayingEntry(entry: LibraryWorkTrack): boolean {
    return this.isPlaying() && this.isCurrent(entry);
  }

  private buildRecitantSummaries(tracks: readonly LibraryWorkTrack[]): RecitantSummary[] {
    const map = new Map<string, RecitantSummary>();
    for (const t of tracks) {
      const id = t.recitant.id;
      const existing = map.get(id);
      if (existing) {
        existing.count += 1;
        if (!existing.cover && t.track.imageUrl) existing.cover = t.track.imageUrl;
      } else {
        map.set(id, {
          recitant: t.recitant,
          count: 1,
          cover: t.track.imageUrl,
        });
      }
    }
    return [...map.values()];
  }

  private resolveLibrary(): WorkLibrary {
    return readLibraryFromRoute(this.route);
  }
}
