import { AudioTrack } from '../model/audio-track.model';
import { Preche } from '../model/preche.model';
import { StoredTrack } from '../model/stored-track.model';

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
