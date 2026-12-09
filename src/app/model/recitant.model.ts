/**
 * Nature d'un récitant.
 *
 * - `individual` : une personne seule ;
 * - `group` : une troupe, un chœur ou un ensemble.
 */
export type RecitantType = 'individual' | 'group';

/**
 * Récitant d'une récitation.
 *
 * Un récitant est l'interprète d'un enregistrement. Il est identifié de façon
 * stable et ne doit jamais être confondu avec l'auteur de l'œuvre : l'auteur
 * écrit le contenu, le récitant l'interprète.
 */
export interface Recitant {
  /** Identifiant stable du récitant. */
  id: string;

  /** Nom d'affichage, pour un individu comme pour un groupe. */
  nom: string;

  /** Nature du récitant : individu ou groupe. */
  type: RecitantType;

  /** Image facultative du récitant ou du groupe. */
  imageUrl?: string;
}
