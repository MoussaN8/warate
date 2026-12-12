/**
 * Catégorie Firestore / bibliothèque métier.
 */
export type LibraryCategory = 'khassida' | 'taissir';

/**
 * Document audio tel que stocké dans Firestore (collection `khassida`).
 * Référence de données : ces 6 champs uniquement.
 */
export interface LibraryAudio {
  audioUrl: string;
  category: LibraryCategory;
  cover: string;
  duree: string;
  recitant: string;
  titre: string;
}

/**
 * Enregistrement audio avec un identifiant technique stable et déterministe
 * (dérivé des données disponibles, jamais stocké dans Firestore).
 */
export interface LibraryAudioRecord extends LibraryAudio {
  /** Identifiant stable déterministe (unique au sein de la bibliothèque). */
  id: string;
}
