function asNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Formate une durée `MM:SS,mmm` (ou `MM:SS`) en `MM:SS` pour affichage.
 * Retourne `null` si invalide.
 */
export function formatLibraryDuration(value: unknown): string | null {
  const raw = asNonEmptyString(value);
  if (raw === null) return null;
  const match = raw.match(/^(\d+):([0-5]\d)(?:[.,]\d+)?$/);
  if (!match) return null;
  const minutes = Number(match[1]);
  const seconds = Number(match[2]);
  if (!Number.isFinite(minutes) || !Number.isFinite(seconds)) return null;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Convertit une durée `MM:SS,mmm` (ou `MM:SS`) en secondes (nombre).
 * Retourne `null` si invalide.
 */
export function parseLibraryDurationSeconds(value: unknown): number | null {
  const raw = asNonEmptyString(value);
  if (raw === null) return null;
  const match = raw.match(/^(\d+):([0-5]\d)(?:[.,](\d+))?$/);
  if (!match) return null;
  const minutes = Number(match[1]);
  const seconds = Number(match[2]);
  const millisRaw = match[3];
  const millis = millisRaw ? Number(`0.${millisRaw}`) * 1000 : 0;
  if (!Number.isFinite(minutes) || !Number.isFinite(seconds) || !Number.isFinite(millis))
    return null;
  return minutes * 60 + seconds + millis / 1000;
}
