import { NgClass } from '@angular/common';
import { ChangeDetectorRef, Component, inject, OnDestroy, OnInit } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { LucideAudioLines, LucidePause, LucidePlay, LucideUserRound } from '@lucide/angular';
import { Subscription } from 'rxjs';

import { PrechePlayer } from '../audio/preche-player';
import { BottomNavComponent } from '../components/bottom-nav/bottom-nav';
import { ContactSection } from '../contact/contact-section';
import { MediaArtwork } from '../components/media-artwork/media-artwork';
import { Navbar } from '../navbar/navbar';
import { Preche } from '../model/preche.model';
import { slugify } from '../library/library-slug';
import { AUDIO_ELEMENT, AudioService } from '../services/audio';
import { PRECHE_SOURCE } from '../services/preche-source';

export interface OustazSummary {
  name: string;
  /** Nombre total de prêches de cet oustaz. */
  count: number;
  /** Nombre de playlists (thèmes) auxquelles il participe. */
  playlistCount: number;
  imageUrl?: string;
}

/**
 * Playlist réelle : l'intersection d'un oustaz et d'un thème.
 *
 * Aucune playlist n'est inventée. Les prêches d'un même auteur et d'un même
 * thème sont regroupés ; l'ordre de la source est conservé à l'intérieur de
 * chaque playlist.
 */
export interface PrechePlaylist {
  key: string;
  title: string;
  oustaz: string;
  imageUrl?: string;
  count: number;
  durationSeconds: number;
  durationLabel: string | null;
  preches: Preche[];
}

type PrechesStatus = 'loading' | 'found' | 'error';

const OUSTAZ_PREVIEW_LIMIT = 4;
const PLAYLIST_PREVIEW_LIMIT = 4;

/**
 * Page « Prêches » : les oustaz et leurs playlists, puis la liste complète.
 *
 * Aucune donnée n'est inventée : la page ne consomme que `PRECHE_SOURCE`
 * (Firestore), regroupe les prêches réels par oustaz et par thème, et délègue
 * la lecture au `PrechePlayer` existant. Le bouton d'une playlist lance son
 * premier prêche puis enchaîne les suivants via l'événement `ended` de
 * l'élément audio partagé, sans second moteur de lecture.
 */
@Component({
  selector: 'app-preches',
  imports: [
    NgClass,
    RouterLink,
    Navbar,
    BottomNavComponent,
    MediaArtwork,
    ContactSection,
    LucideUserRound,
    LucideAudioLines,
    LucidePlay,
    LucidePause,
  ],
  templateUrl: './preches.html',
  styleUrl: './preches.css',
})
export class Preches implements OnInit, OnDestroy {
  private readonly precheService = inject(PRECHE_SOURCE);
  private readonly prechePlayer = inject(PrechePlayer);
  private readonly audioService = inject(AudioService);
  private readonly audioElement = inject(AUDIO_ELEMENT);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly isPlaying = toSignal(this.audioService.isPlaying$, { initialValue: false });

  status: PrechesStatus = 'loading';
  errorMessage: string | null = null;
  preches: Preche[] = [];
  oustazs: OustazSummary[] = [];
  playlists: PrechePlaylist[] = [];

  showAllOustaz = false;
  showAllPlaylists = false;

  /** Images d'avatar cassées, pour basculer sur l'avatar illustré. */
  readonly failedAvatars = new Set<string>();

  private subscription: Subscription | null = null;
  private activePlaylistKey: string | null = null;

  private readonly onAudioEnded = (): void => this.playNextOfActivePlaylist();

  ngOnInit(): void {
    this.audioElement.addEventListener('ended', this.onAudioEnded);
    this.load();
  }

  ngOnDestroy(): void {
    this.subscription?.unsubscribe();
    this.audioElement.removeEventListener('ended', this.onAudioEnded);
  }

  load(): void {
    this.status = 'loading';
    this.errorMessage = null;
    this.subscription?.unsubscribe();

    this.subscription = this.precheService.getPreches().subscribe({
      next: (data) => {
        this.preches = [...data];
        this.buildCatalog(data);
        this.status = 'found';
        this.cdr.markForCheck();
      },
      error: (error) => {
        console.error('Erreur lors du chargement des prêches :', error);
        this.errorMessage = 'Impossible de charger les prêches pour le moment.';
        this.status = 'error';
        this.cdr.markForCheck();
      },
    });
  }

  get visibleOustazs(): OustazSummary[] {
    return this.showAllOustaz ? this.oustazs : this.oustazs.slice(0, OUSTAZ_PREVIEW_LIMIT);
  }

  get visiblePlaylists(): PrechePlaylist[] {
    return this.showAllPlaylists ? this.playlists : this.playlists.slice(0, PLAYLIST_PREVIEW_LIMIT);
  }

  get hasMoreOustazs(): boolean {
    return this.oustazs.length > OUSTAZ_PREVIEW_LIMIT;
  }

  get hasMorePlaylists(): boolean {
    return this.playlists.length > PLAYLIST_PREVIEW_LIMIT;
  }

  toggleOustazs(): void {
    this.showAllOustaz = !this.showAllOustaz;
  }

  togglePlaylists(): void {
    this.showAllPlaylists = !this.showAllPlaylists;
  }

  onAvatarError(name: string): void {
    this.failedAvatars.add(name);
    this.cdr.markForCheck();
  }

  play(preche: Preche): void {
    // Un prêche isolé ne doit pas être suivi automatiquement par la playlist
    // qui le contient : l'utilisateur a demandé ce prêche, pas la playlist.
    this.activePlaylistKey = null;
    this.prechePlayer.play(preche);
  }

  togglePlaylist(playlist: PrechePlaylist): void {
    if (playlist.preches.length === 0) {
      return;
    }

    if (this.isPlaylistCurrent(playlist)) {
      this.activePlaylistKey = playlist.key;
      this.audioService.togglePlayPause();
      return;
    }

    this.activePlaylistKey = playlist.key;
    this.prechePlayer.play(playlist.preches[0]);
  }

  isCurrent(preche: Preche): boolean {
    return this.audioService.isCurrentTrack({
      id: preche.id,
      library: 'preches',
      audioUrl: preche.audioUrl,
      titre: preche.titre,
    });
  }

  isPlayingPreche(preche: Preche): boolean {
    return this.isPlaying() && this.isCurrent(preche);
  }

  isPlaylistCurrent(playlist: PrechePlaylist): boolean {
    const current = this.audioService.getCurrentTrack();

    if (current === null || current.library !== 'preches') {
      return false;
    }

    return playlist.preches.some((preche) => preche.id === current.id);
  }

  isPlaylistPlaying(playlist: PrechePlaylist): boolean {
    return this.isPlaying() && this.isPlaylistCurrent(playlist);
  }

  audioLabel(count: number): string {
    return `${count} audio${count > 1 ? 's' : ''}`;
  }

  precheLabel(count: number): string {
    return `${count} prêche${count > 1 ? 's' : ''}`;
  }

  private playNextOfActivePlaylist(): void {
    const key = this.activePlaylistKey;

    if (key === null) {
      return;
    }

    const playlist = this.playlists.find((entry) => entry.key === key);
    const current = this.audioService.getCurrentTrack();

    if (playlist === undefined || current === null) {
      this.activePlaylistKey = null;
      return;
    }

    const index = playlist.preches.findIndex((preche) => preche.id === current.id);

    if (index < 0) {
      this.activePlaylistKey = null;
      return;
    }

    const next = playlist.preches[index + 1];

    if (next === undefined) {
      this.activePlaylistKey = null;
      return;
    }

    this.prechePlayer.play(next);
  }

  private buildCatalog(preches: readonly Preche[]): void {
    const oustazMap = new Map<string, { summary: OustazSummary; themes: Set<string> }>();
    const playlistMap = new Map<string, PrechePlaylist>();

    for (const preche of preches) {
      const name = preche.oustaz?.trim();

      // Un prêche sans auteur reste visible dans « Tous les prêches », mais il
      // ne peut pas alimenter une carte Oustaz ni une playlist attribuée.
      if (!name) {
        continue;
      }

      const authorKey = slugify(name);
      const title = preche.theme?.trim() || 'Prêches';
      const themeKey = themeSlug(title);
      const playlistKey = `${authorKey}::${themeKey}`;

      let playlist = playlistMap.get(playlistKey);

      if (playlist === undefined) {
        playlist = {
          key: playlistKey,
          title,
          oustaz: name,
          count: 0,
          durationSeconds: 0,
          durationLabel: null,
          preches: [],
        };
        playlistMap.set(playlistKey, playlist);
      }

      playlist.preches.push(preche);
      playlist.count += 1;

      const seconds = parseDuration(preche.duree);

      if (seconds !== null) {
        playlist.durationSeconds += seconds;
      }

      if (!playlist.imageUrl && preche.imageUrl) {
        playlist.imageUrl = preche.imageUrl;
      }

      let oustazEntry = oustazMap.get(authorKey);

      if (oustazEntry === undefined) {
        oustazEntry = {
          summary: {
            name,
            count: 0,
            playlistCount: 0,
          },
          themes: new Set<string>(),
        };
        oustazMap.set(authorKey, oustazEntry);
      }

      oustazEntry.summary.count += 1;
      oustazEntry.themes.add(themeKey);

      if (!oustazEntry.summary.imageUrl && preche.imageUrl) {
        oustazEntry.summary.imageUrl = preche.imageUrl;
      }
    }

    for (const entry of oustazMap.values()) {
      entry.summary.playlistCount = entry.themes.size;
    }

    const playlists = [...playlistMap.values()];

    for (const playlist of playlists) {
      playlist.durationLabel = formatDuration(playlist.durationSeconds);
    }

    // Les playlists les plus fournies d'abord : la première est mise en avant
    // par la carte turquoise, comme dans la référence.
    playlists.sort(
      (left, right) =>
        right.count - left.count ||
        right.durationSeconds - left.durationSeconds ||
        left.title.localeCompare(right.title, 'fr'),
    );

    this.oustazs = [...oustazMap.values()].map((entry) => entry.summary);
    this.playlists = playlists;
  }
}

/** Clé de thème : insensible à la casse et aux articles (« Le mariage »). */
function themeSlug(theme: string): string {
  return slugify(theme).replace(/^(?:l|le|la|les)-/, '');
}

/**
 * Convertit une durée `mm:ss` ou `hh:mm:ss` en secondes.
 * Une valeur absente ou invalide renvoie `null` : aucune durée n'est inventée.
 */
function parseDuration(value: string | null | undefined): number | null {
  if (!value) {
    return null;
  }

  const match = /^(?:(\d+):)?(\d{1,2}):(\d{1,2})$/.exec(value.trim());

  if (match === null) {
    return null;
  }

  const hours = match[1] === undefined ? 0 : Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);

  if (minutes > 59 || seconds > 59) {
    return null;
  }

  const total = hours * 3600 + minutes * 60 + seconds;

  return total > 0 ? total : null;
}

/** Formate une durée totale en `h min`, `min` ou `s`, sans valeur fictive. */
function formatDuration(seconds: number): string | null {
  if (seconds <= 0) {
    return null;
  }

  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);

  if (hours > 0) {
    return `${hours} h ${minutes.toString().padStart(2, '0')}`;
  }

  if (minutes > 0) {
    return `${minutes} min`;
  }

  return `${seconds} s`;
}
