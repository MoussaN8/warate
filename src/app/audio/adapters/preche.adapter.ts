import { AudioTrack } from '../../model/audio-track.model';
import { Preche } from '../../model/preche.model';

/**
 * Projette un prêche métier vers le contrat de lecture générique.
 *
 * `oustaz` devient `interprete` ; les champs propres au domaine (`theme`,
 * `duree`, `isHero`) ne sont volontairement pas transmis au lecteur.
 */
export function toAudioTrack(preche: Preche): AudioTrack {
  return {
    id: preche.id,
    library: 'preches',
    audioUrl: preche.audioUrl,
    titre: preche.titre,
    interprete: preche.oustaz,
    imageUrl: preche.imageUrl,
  };
}
