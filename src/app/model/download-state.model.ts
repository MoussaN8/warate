/**
 * État observable d'un transfert audio.
 *
 * Plusieurs transferts peuvent coexister : `AudioDownloadEngine.stateFor()`
 * retourne l'état propre à une piste, tandis que `state()` expose le dernier
 * état publié, toutes pistes confondues.
 */
export type DownloadPhase = 'queued' | 'downloading' | 'completed' | 'cancelled' | 'failed';

/** Snapshot immuable de l'avancement d'un transfert. */
export interface DownloadState {
  /** Identité métier de la piste (`library:id`). */
  readonly trackKey: string;

  /** URL distante, également clé du Cache Storage. */
  readonly audioUrl: string;

  /** Étape courante du transfert. */
  readonly phase: DownloadPhase;

  /** Octets réellement reçus. */
  readonly loaded: number;

  /**
   * Taille annoncée par `Content-Length`, ou `null` si elle est absente ou
   * invalide. Aucun pourcentage ne doit être inventé dans ce cas.
   */
  readonly total: number | null;

  /** Erreur associée à une phase `failed`, absente sinon. */
  readonly error?: unknown;
}

/** Champs communs à tous les résultats de transfert. */
interface DownloadResultBase {
  readonly trackKey: string;
  readonly audioUrl: string;
  readonly loaded: number;
  readonly total: number | null;
}

/** Le fichier a été entièrement reçu et écrit dans le cache. */
export interface DownloadCompleted extends DownloadResultBase {
  readonly status: 'completed';
  readonly bytes: number;
}

/** Le transfert a été annulé avant toute écriture complète. */
export interface DownloadCancelled extends DownloadResultBase {
  readonly status: 'cancelled';
}

/** Le transfert a échoué ; aucune entrée de cache partielle n'est conservée. */
export interface DownloadFailed extends DownloadResultBase {
  readonly status: 'failed';
  readonly error: unknown;
}

/** Résultat d'un appel à `AudioDownloadEngine.download()`. */
export type DownloadResult = DownloadCompleted | DownloadCancelled | DownloadFailed;
