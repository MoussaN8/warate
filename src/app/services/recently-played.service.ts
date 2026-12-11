import { inject, Injectable, signal } from '@angular/core';

import { AudioTrack, audioTrackKey } from '../model/audio-track.model';
import { StoredTrackDisplay } from '../model/stored-track.model';
import { AudioService } from '../services/audio';
import { LibraryTrackCatalog } from '../audio/library-track-catalog';
import { PrecheTrackCatalog } from '../audio/preche-track-catalog';

/** Clé localStorage de l'historique d'écoute. */
export const RECENTLY_PLAYED_STORAGE_KEY = 'warate_recently_played';

/** Nombre maximal de pistes conservées dans l'historique. */
export const RECENTLY_PLAYED_MAX_ITEMS = 12;

/** Entrée d'historique : instantané d'affichage d'une piste écoutée. */
export interface RecentlyPlayedEntry {
  track: AudioTrack;
  display?: StoredTrackDisplay;
  playedAt: number;
}

interface PersistedRecentlyPlayed {
  version: 1;
  items: RecentlyPlayedEntry[];
}

/**
 * Historique local des dernières pistes écoutées.
 *
 * Le service observe `AudioService.currentTrack$` : il ne crée aucun moteur
 * audio. Au moment où une piste devient courante, les catalogues existants
 * (`PrecheTrackCatalog`, `LibraryTrackCatalog`) fournissent les métadonnées
 * d'affichage complémentaires (auteur, catégorie, durée).
 *
 * L'historique est un confort local, pas une donnée métier : un stockage
 * indisponible ou corrompu ne doit jamais empêcher l'écoute. Dans ce cas, le
 * service repart d'une liste vide sans lever d'exception.
 */
@Injectable({
  providedIn: 'root',
})
export class RecentlyPlayedService {
  private readonly audio = inject(AudioService);
  private readonly preches = inject(PrecheTrackCatalog);
  private readonly libraries = inject(LibraryTrackCatalog);

  private readonly state = signal<readonly RecentlyPlayedEntry[]>(this.restore());

  /** Pistes récentes, de la plus récente à la plus ancienne. */
  readonly items = this.state.asReadonly();

  constructor() {
    this.audio.currentTrack$.subscribe((track) => {
      if (track !== null) {
        this.record(track);
      }
    });
  }

  /** Vide l'historique (utile aux tests et à un futur effacement explicite). */
  clear(): void {
    this.state.set([]);
    this.removePersisted();
  }

  private record(track: AudioTrack): void {
    const key = audioTrackKey(track);
    const display = this.resolveDisplay(track);
    const entry: RecentlyPlayedEntry = {
      track: { ...track },
      ...(display === undefined ? {} : { display: { ...display } }),
      playedAt: Date.now(),
    };

    const next = [
      entry,
      ...this.state().filter((candidate) => audioTrackKey(candidate.track) !== key),
    ].slice(0, RECENTLY_PLAYED_MAX_ITEMS);

    this.state.set(next);
    this.persist(next);
  }

  /**
   * Récupère le snapshot d'affichage correspondant à la piste courante.
   *
   * Les catalogues ne connaissent que la piste active : l'enregistrement est
   * donc effectué immédiatement à l'émission, avant tout changement de piste.
   */
  private resolveDisplay(track: AudioTrack): StoredTrackDisplay | undefined {
    if (track.library === 'preches') {
      const preche = this.preches.get(track);
      return preche === null
        ? undefined
        : { author: preche.oustaz, category: preche.theme, duration: preche.duree };
    }

    return this.libraries.get(track)?.display;
  }

  private restore(): RecentlyPlayedEntry[] {
    if (typeof localStorage === 'undefined') {
      return [];
    }

    try {
      const raw = localStorage.getItem(RECENTLY_PLAYED_STORAGE_KEY);

      if (raw === null) {
        return [];
      }

      const parsed: unknown = JSON.parse(raw);

      if (!this.isPersistedHistory(parsed)) {
        return [];
      }

      return parsed.items
        .filter((entry) => this.isValidEntry(entry))
        .sort((left, right) => right.playedAt - left.playedAt)
        .slice(0, RECENTLY_PLAYED_MAX_ITEMS)
        .map((entry) => ({
          track: { ...entry.track },
          ...(entry.display === undefined ? {} : { display: { ...entry.display } }),
          playedAt: entry.playedAt,
        }));
    } catch {
      return [];
    }
  }

  private persist(items: readonly RecentlyPlayedEntry[]): void {
    if (typeof localStorage === 'undefined') {
      return;
    }

    const payload: PersistedRecentlyPlayed = { version: 1, items: [...items] };

    try {
      localStorage.setItem(RECENTLY_PLAYED_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // L'historique est un confort : son échec ne doit jamais interrompre
      // l'écoute ni afficher une erreur à l'utilisateur.
    }
  }

  private removePersisted(): void {
    if (typeof localStorage === 'undefined') {
      return;
    }

    try {
      localStorage.removeItem(RECENTLY_PLAYED_STORAGE_KEY);
    } catch {
      // Ignoré : même politique que l'écriture.
    }
  }

  private isPersistedHistory(value: unknown): value is PersistedRecentlyPlayed {
    if (typeof value !== 'object' || value === null) {
      return false;
    }

    const candidate = value as { version?: unknown; items?: unknown };
    return candidate.version === 1 && Array.isArray(candidate.items);
  }

  private isValidEntry(value: unknown): value is RecentlyPlayedEntry {
    if (typeof value !== 'object' || value === null) {
      return false;
    }

    const candidate = value as Partial<RecentlyPlayedEntry>;
    const track = candidate.track as Partial<AudioTrack> | undefined;

    if (typeof track !== 'object' || track === null) {
      return false;
    }

    return (
      (track.library === 'preches' ||
        track.library === 'khassidas' ||
        track.library === 'taissir') &&
      typeof track.id === 'string' &&
      typeof track.audioUrl === 'string' &&
      typeof track.titre === 'string' &&
      typeof candidate.playedAt === 'number'
    );
  }
}
