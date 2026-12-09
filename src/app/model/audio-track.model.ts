/**
 * Bibliothèques audio connues de Waraté.
 *
 * Le lecteur ne connaît que ce discriminant : il sert d'identité globale
 * (avec `id`), de routage vers la source hors ligne et d'album Media Session.
 */
export type AudioLibrary = 'preches' | 'khassidas' | 'taissir';

/**
 * Bibliothèques documentées par des œuvres et des récitations.
 *
 * Les Prêches ne suivent pas ce modèle : un prêche est directement une unité
 * de lecture, sans œuvre parente. `WorkLibrary` est volontairement un
 * sous-ensemble explicite d'`AudioLibrary` afin qu'une œuvre ne puisse jamais
 * appartenir à la bibliothèque Prêches.
 */
export type WorkLibrary = 'khassidas' | 'taissir';

/**
 * Projection orientée lecteur d'un élément métier.
 *
 * `AudioTrack` ne remplace pas les modèles de domaine (`Preche`, futurs
 * `Khassida` / `Taissir`) : il ne contient que les champs nécessaires à la
 * lecture, à l'affichage du mini-player et aux métadonnées Media Session.
 * Les champs métier (`theme`, `duree`, `isHero`, ...) restent dans les modèles
 * d'origine et sont fournis par un adaptateur.
 */
export interface AudioTrack {
  /** Identifiant stable de l'enregistrement dans sa bibliothèque. */
  id: string;

  /** Bibliothèque d'origine : identité globale, routage, album Media Session. */
  library: AudioLibrary;

  /**
   * Œuvre parente, pour les bibliothèques qui séparent l'œuvre et ses
   * enregistrements. Absent pour les Prêches. Ne participe jamais à
   * `audioTrackKey()` : deux enregistrements d'une même œuvre restent distincts.
   */
  workId?: string;

  /** URL distante du média (source de lecture et clé de cache). */
  audioUrl: string;

  /** Titre principal affiché et titre Media Session. */
  titre: string;

  /** Auteur, oustaz ou récitateur : sous-titre et artiste Media Session. */
  interprete?: string;

  /** Pochette : mini-player et artwork Media Session. */
  imageUrl?: string;
}

/**
 * Identité globale d'une piste, insensible aux collisions d'`id` entre
 * bibliothèques (`preches:1` et `khassidas:1` sont deux pistes distinctes).
 */
export function audioTrackKey(track: Pick<AudioTrack, 'library' | 'id'>): string {
  return `${track.library}:${track.id}`;
}
