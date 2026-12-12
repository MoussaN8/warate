/**
 * Récitant (nom issu du champ `recitant` des documents LibraryAudio).
 * Pas de type individu/groupe dans le modèle Firestore.
 */
export interface Recitant {
  /** Identifiant stable dérivé du nom (slug). */
  id: string;
  /** Nom affiché. */
  nom: string;
}
