import { AudioLibrary, AudioTrack } from '../model/audio-track.model';

/**
 * Résultat de la résolution d'une source audio locale.
 *
 * - `found` : le média est disponible hors ligne et son Blob est fourni ;
 * - `missing` : aucune source locale n'existe pour cette piste, les
 *   métadonnées de téléchargement sont donc probablement obsolètes ;
 * - `unavailable` : le cache existe mais ne peut pas être lu (API absente,
 *   erreur d'accès, piste non prise en charge par cette source) ;
 * - `invalid` : le média a été lu mais son type ou son intégrité est prouvé
 *   invalide ; il ne doit jamais être lu et impose un repli distant.
 *
 * Ce type est volontairement indépendant de `CachedAudioLookup` : le contrat
 * générique ne dépend ni de `Preche` ni de `DownloadService`.
 */
export type AudioOfflineLookup =
  | { status: 'found'; blob: Blob }
  | { status: 'missing' }
  | { status: 'unavailable' }
  | { status: 'invalid' };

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
 * - `isDownloaded()` est synchrone et ne fait aucune I/O : il reflète l'état
 *   connu des métadonnées, pas la présence réelle du fichier ;
 * - `removeStaleDownload()` peut rejeter : le lecteur doit ignorer son échec
 *   et poursuivre avec l'URL distante ;
 * - une piste non prise en charge par la source ne doit jamais être cherchée
 *   dans un cache qui ne lui appartient pas, ni être signalée comme
 *   téléchargement manquant ;
 * - l'implémentation ne doit ni télécharger, ni modifier les métadonnées.
 */
export interface AudioOfflineSource {
  /** Bibliothèque servie par cette source. */
  readonly library: AudioLibrary;

  /** Indique si la source prend en charge la piste. */
  supports(track: Pick<AudioTrack, 'library'>): boolean;

  /** Indique si la piste est annoncée comme téléchargée. */
  isDownloaded(track: AudioTrack): boolean;

  /** Lit le média local de la piste, sans jamais rejeter. */
  getCachedAudio(track: AudioTrack): Promise<AudioOfflineLookup>;

  /**
   * Retire les métadonnées obsolètes d'un téléchargement dont le fichier a
   * disparu du cache. Peut rejeter : l'appelant ne doit pas bloquer la
   * lecture distante pour autant.
   */
  removeStaleDownload(track: AudioTrack): Promise<void>;
}
