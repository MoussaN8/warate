import { WorkLibrary } from './audio-track.model';

/**
 * Groupe d'enregistrements partageant le même titre dans une bibliothèque.
 * (Dérivé des documents LibraryAudio ; pas un document Firestore.)
 */
export interface Work {
  id: string;
  library: WorkLibrary;
  titre: string;
  categorie: string;
  imageUrl?: string;
}
