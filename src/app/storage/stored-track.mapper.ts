import { AudioTrack } from '../model/audio-track.model';
import { Preche } from '../model/preche.model';
import { StoredTrack, StoredTrackDisplay } from '../model/stored-track.model';

/**
 * Convertit un ancien prêche en entrée de stockage générique.
 *
 * L'oustaz est à la fois auteur du contenu et interprète de l'enregistrement.
 * Le prêche ne possède pas d'œuvre séparée : `workId` reste donc absent.
 *
 * `isHero` est volontairement ignoré : c'est un marqueur éditorial de la page
 * d'accueil, sans usage pour les favoris ou les téléchargements. L'ajouter au
 * snapshot d'affichage créerait un champ sans consommateur.
 *
 * Politique de chaînes : les champs obligatoires de `Preche` sont non vides.
 * Le mapper préserve les valeurs telles quelles, sans trim ni normalisation ;
 * il ne produit donc jamais de champ facultatif vide à partir d'un prêche
 * valide.
 */
export function toStoredTrackFromPreche(preche: Preche): StoredTrack {
  const track: AudioTrack = {
    id: preche.id,
    library: 'preches',
    audioUrl: preche.audioUrl,
    titre: preche.titre,
    interprete: preche.oustaz,
    imageUrl: preche.imageUrl,
  };

  return {
    track,
    display: {
      author: preche.oustaz,
      duration: preche.duree,
      category: preche.theme,
    },
  };
}

/** Retourne une chaîne non vide, ou `undefined` pour une valeur absente/vide. */
function nonEmpty(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined;
}

/**
 * Convertit un ancien prêche migré en entrée de stockage générique.
 *
 * Contrairement à `toStoredTrackFromPreche`, ce mapper tolère les champs
 * d'affichage vides, absents ou `null` : il les omet au lieu de produire une
 * chaîne vide invalide en v2. Les valeurs non vides sont préservées telles
 * quelles, sans trim. `addedAt` et `isHero` ne sont jamais inventés.
 */
export function toStoredTrackFromLegacyPreche(preche: Preche): StoredTrack {
  const interprete = nonEmpty(preche.oustaz);
  const imageUrl = nonEmpty(preche.imageUrl);
  const duration = nonEmpty(preche.duree);
  const category = nonEmpty(preche.theme);

  const display: StoredTrackDisplay = {
    ...(interprete !== undefined ? { author: interprete } : {}),
    ...(duration !== undefined ? { duration } : {}),
    ...(category !== undefined ? { category } : {}),
  };

  return {
    track: {
      id: preche.id,
      library: 'preches',
      audioUrl: preche.audioUrl,
      titre: preche.titre,
      ...(interprete !== undefined ? { interprete } : {}),
      ...(imageUrl !== undefined ? { imageUrl } : {}),
    },
    ...(Object.keys(display).length > 0 ? { display } : {}),
  };
}
