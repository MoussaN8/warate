import { AudioLibrary } from './audio-track.model';

/**
 * Œuvre d'une bibliothèque audio.
 *
 * Une œuvre représente le contenu intellectuel (texte, poème, causerie…).
 * Elle peut être interprétée par plusieurs enregistrements audio distincts.
 * L'auteur de l'œuvre est distinct du récitant de chaque enregistrement.
 */
export interface Work {
  /** Identifiant stable de l'œuvre dans sa bibliothèque. */
  id: string;

  /** Bibliothèque d'origine de l'œuvre. */
  library: AudioLibrary;

  /** Titre de l'œuvre. */
  titre: string;

  /** Auteur de l'œuvre (par exemple Cheikh Ahmadou Bamba ou El Hadji Malick Sy). */
  auteur: string;

  /** Thème, catégorie ou style de l'œuvre. */
  categorie?: string;

  /** Pochette ou illustration de l'œuvre. */
  imageUrl?: string;
}
