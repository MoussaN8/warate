import { WorkLibrary } from './audio-track.model';

/**
 * Récitation audio d'une œuvre.
 *
 * La récitation est l'unité de lecture, de favori, de téléchargement et de
 * cache. Elle porte son propre identifiant, unique dans sa bibliothèque, et
 * référence obligatoirement son œuvre parente (`workId`) ainsi que son
 * récitant (`recitantId`). Le nom du récitant se lit dans le modèle
 * `Recitant` : il n'est jamais recopié ici, et jamais confondu avec l'auteur
 * de l'œuvre.
 *
 * Plusieurs récitations peuvent référencer la même œuvre ; `workId` sert
 * uniquement à les regrouper et ne remplace jamais `id`.
 */
export interface AudioRecording {
  /** Identifiant stable de la récitation dans sa bibliothèque. */
  id: string;

  /** Bibliothèque d'origine : Khassidas ou Taissir, jamais Prêches. */
  library: WorkLibrary;

  /** Œuvre parente : une récitation référence toujours une œuvre. */
  workId: string;

  /** URL du fichier audio de cette récitation. */
  audioUrl: string;

  /** Identifiant stable du récitant (individu ou groupe). */
  recitantId: string;

  /** Durée affichable de la récitation. */
  duree?: string;

  /** Pochette ou illustration propre à cette récitation. */
  imageUrl?: string;

  /** Libellé optionnel pour distinguer cette version dans une liste. */
  libelle?: string;
}
