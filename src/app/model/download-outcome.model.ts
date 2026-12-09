/**
 * Résultat applicatif d'une demande de téléchargement.
 *
 * Ce modèle est distinct de `DownloadResult` (moteur) : il ne contient jamais
 * de détail technique destiné à l'utilisateur, seulement un code stable, un
 * message français et une indication de reprise. La cause technique reste
 * disponible pour les logs, mais ne doit jamais être affichée.
 */
export type DownloadFailureCode =
  | 'unsupported'
  | 'read-only'
  | 'invalid-track'
  | 'missing-track'
  | 'network'
  | 'timeout'
  | 'http'
  | 'integrity'
  | 'conflict'
  | 'storage'
  | 'unknown';

/** Le fichier a été entièrement reçu et écrit dans le cache. */
export interface DownloadOutcomeCompleted {
  readonly status: 'completed';
  readonly trackKey: string;
  readonly audioUrl: string;
  readonly loaded: number;
  readonly total: number | null;
  readonly bytes: number;
}

/** Le transfert a été annulé ; ce n'est pas une erreur utilisateur. */
export interface DownloadOutcomeCancelled {
  readonly status: 'cancelled';
  readonly trackKey: string;
  readonly audioUrl: string;
  readonly loaded: number;
  readonly total: number | null;
}

/** Le téléchargement a échoué avec un motif compréhensible par l'utilisateur. */
export interface DownloadOutcomeFailure {
  readonly status: 'failed';
  readonly code: DownloadFailureCode;
  /** Message utilisateur en français, sans détail technique. */
  readonly message: string;
  /** Identité métier de la piste (`library:id`). */
  readonly trackKey: string;
  readonly audioUrl: string;
  readonly loaded: number;
  readonly total: number | null;
  /** Indique si une nouvelle tentative a un sens. */
  readonly canRetry: boolean;
  /** Cause technique, jamais affichée à l'utilisateur. */
  readonly cause?: unknown;
}

/** Résultat d'un appel à `DownloadService.downloadTrack()` ou `downloadPreche()`. */
export type DownloadOutcome =
  DownloadOutcomeCompleted | DownloadOutcomeCancelled | DownloadOutcomeFailure;

/** Messages utilisateur associés aux codes d'échec. */
export const DOWNLOAD_FAILURE_MESSAGES: Readonly<Record<DownloadFailureCode, string>> = {
  unsupported: 'Votre navigateur ne prend pas en charge le stockage hors-ligne.',
  'read-only':
    'Le stockage local est en lecture seule : ce téléchargement ne peut pas être enregistré.',
  'invalid-track': 'Cette piste ne peut pas être téléchargée.',
  'missing-track': 'Les informations de cette piste sont indisponibles. Téléchargement impossible.',
  network: 'La connexion a échoué pendant le téléchargement. Réessayez dans un instant.',
  timeout: 'Le téléchargement a pris trop de temps. Réessayez dans un instant.',
  http: 'Le serveur audio a refusé le téléchargement. Réessayez plus tard.',
  integrity: "Le fichier audio reçu est invalide. Le téléchargement n'a pas été enregistré.",
  conflict: 'Un autre téléchargement de cette piste est déjà en cours avec une autre source.',
  storage:
    "Le fichier a été téléchargé mais n'a pas pu être enregistré. Libérez de l'espace puis réessayez.",
  unknown: 'Le téléchargement a échoué. Réessayez dans un instant.',
};

export interface DownloadFailureOptions {
  readonly canRetry?: boolean;
  readonly cause?: unknown;
  readonly loaded?: number;
  readonly total?: number | null;
}

/** Construit un échec applicatif à partir d'un code stable. */
export function createDownloadFailure(
  code: DownloadFailureCode,
  trackKey: string,
  audioUrl: string,
  options: DownloadFailureOptions = {},
): DownloadOutcomeFailure {
  const failure: DownloadOutcomeFailure = {
    status: 'failed',
    code,
    message: DOWNLOAD_FAILURE_MESSAGES[code],
    trackKey,
    audioUrl,
    loaded: options.loaded ?? 0,
    total: options.total ?? null,
    canRetry: options.canRetry ?? false,
    ...(options.cause !== undefined ? { cause: options.cause } : {}),
  };

  return failure;
}
