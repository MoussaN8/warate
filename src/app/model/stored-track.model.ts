import { AudioTrack } from './audio-track.model';

/**
 * Informations complémentaires nécessaires à l'affichage des favoris et des
 * téléchargements.
 *
 * Le titre et le récitant restent dans `AudioTrack` (`titre` et `interprete`).
 * Ce snapshot ne participe jamais à l'identité d'une piste.
 */
export interface StoredTrackDisplay {
  /** Auteur de l'œuvre. */
  author?: string;

  /** Durée affichable de l'enregistrement. */
  duration?: string;

  /** Thème, catégorie ou style. */
  category?: string;

  /** Libellé optionnel de cette version de l'enregistrement. */
  recordingLabel?: string;
}

/**
 * Entrée de stockage d'un favori ou d'un téléchargement.
 *
 * L'identité est exclusivement portée par `track` via `audioTrackKey()`.
 * `display` et `addedAt` sont des informations annexes.
 */
export interface StoredTrack {
  /** Projection générique de l'enregistrement. */
  track: AudioTrack;

  /** Snapshot d'affichage, sans rôle identitaire. */
  display?: StoredTrackDisplay;

  /** Horodatage d'ajout, utile pour trier les entrées. */
  addedAt?: number;
}

/**
 * Collection persistée des favoris ou des téléchargements.
 *
 * La version permet de distinguer le nouveau format du tableau de `Preche[]`
 * utilisé par les anciennes données.
 */
export interface StoredTrackCollection {
  version: 2;
  items: StoredTrack[];
}
