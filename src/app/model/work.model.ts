import { WorkLibrary } from './audio-track.model';

/**
 * Œuvre d'une bibliothèque documentée (Khassidas ou Taissir).
 *
 * Une œuvre représente le contenu intellectuel (poème, texte, causerie…).
 * Elle est écrite par un auteur et peut être interprétée par plusieurs
 * récitations distinctes. L'auteur de l'œuvre n'est jamais le récitant :
 * ce sont deux rôles séparés, portés par deux modèles différents.
 *
 * Une œuvre peut exister sans aucune récitation.
 */
export interface Work {
  /** Identifiant stable de l'œuvre dans sa bibliothèque. */
  id: string;

  /** Bibliothèque d'origine : Khassidas ou Taissir, jamais Prêches. */
  library: WorkLibrary;

  /** Titre de l'œuvre. */
  titre: string;

  /** Auteur de l'œuvre (par exemple Cheikh Ahmadou Bamba ou El Hadji Malick Sy). */
  auteur: string;

  /** Catégorie, thème ou style de l'œuvre. */
  categorie: string;

  /** Pochette ou illustration facultative de l'œuvre. */
  imageUrl?: string;
}
