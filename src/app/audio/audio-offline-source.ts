import { AudioLibrary, AudioTrack } from '../model/audio-track.model';

/**
 * Résultat de la résolution d'une source audio locale.
 *
 * - `found` : le média est disponible hors ligne et son Blob est fourni ;
 * - `missing` : aucune source locale n'existe pour cette piste, les
 *   métadonnées de téléchargement sont donc probablement obsolètes ;
 * - `unavailable` : le cache existe mais ne peut pas être lu (API absente,
 *   erreur d'accès, piste non prise en charge par cette source).
 *
 * Ce type est volontairement indépendant de `CachedAudioLookup` : le contrat
 * générique ne dépend ni de `Preche` ni de `DownloadService`.
 */
export type AudioOfflineLookup =
  | { status: 'found'; blob: Blob }
  | { status: 'missing' }
  | { status: 'unavailable' };

/**
 * Source audio hors ligne d'une bibliothèque.
 *
 * Chaque bibliothèque (prêches, khassidas, taissir) fournit son propre
 * résolveur, qui décide où chercher le média local. Le lecteur ne connaît que
 * ce contrat : il ignore Cache API, `localStorage` et les modèles métier.
 *
 * Règles du contrat :
 * - `getCachedAudio()` ne doit jamais rejeter : toute erreur inattendue est
 *   convertie en `{ status: 'unavailable' }` ;
 * - une piste non prise en charge par la source ne doit jamais être cherchée
 *   dans un cache qui ne lui appartient pas ;
 * - l'implémentation ne doit ni télécharger, ni supprimer, ni modifier les
 *   métadonnées : elle se contente de lire.
 */
export interface AudioOfflineSource {
  /** Bibliothèque servie par cette source. */
  readonly library: AudioLibrary;

  /** Indique si la source prend en charge la piste. */
  supports(track: Pick<AudioTrack, 'library'>): boolean;

  /** Lit le média local de la piste, sans jamais rejeter. */
  getCachedAudio(track: AudioTrack): Promise<AudioOfflineLookup>;
}
