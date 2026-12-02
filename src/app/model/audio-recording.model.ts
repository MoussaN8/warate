import { AudioLibrary } from './audio-track.model';

/**
 * Enregistrement audio d'une œuvre.
 *
 * L'enregistrement est l'unité de lecture, de favori, de téléchargement et de
 * cache. Il porte son propre identifiant, unique dans sa bibliothèque, et le
 * récitant de cette interprétation. `workId` sert uniquement à regrouper les
 * enregistrements d'une même œuvre ; il ne remplace jamais `id`.
 */
export interface AudioRecording {
  /** Identifiant stable de l'enregistrement dans sa bibliothèque. */
  id: string;

  /** Bibliothèque d'origine de l'enregistrement. */
  library: AudioLibrary;

  /** Œuvre parente. */
  workId: string;

  /** URL du fichier audio de cet enregistrement. */
  audioUrl: string;

  /** Récitant de cet enregistrement. */
  recitant: string;

  /** Durée affichable de l'enregistrement. */
  duree?: string;

  /** Pochette ou illustration propre à cet enregistrement. */
  imageUrl?: string;

  /** Libellé optionnel pour distinguer cette version dans une liste. */
  libelle?: string;
}
