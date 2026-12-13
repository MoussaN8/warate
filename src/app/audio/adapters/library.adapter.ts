import { AudioTrack } from '../../model/audio-track.model';
import { LibraryAudioRecord } from '../../model/library-audio.model';
import { StoredTrack, StoredTrackDisplay } from '../../model/stored-track.model';
import { formatLibraryDuration } from '../../library/library-duration';
import { workIdFor } from '../../library/library-slug';

/**
 * Projection d'un enregistrement bibliothèque vers le socle audio commun.
 */
export interface LibraryTrackProjection {
  track: AudioTrack;
  display: StoredTrackDisplay;
}

export type LibraryTrackRejectionReason = 'invalid-recording';

export type LibraryTrackResult =
  | { status: 'adapted'; projection: LibraryTrackProjection }
  | { status: 'rejected'; reason: LibraryTrackRejectionReason };

function asNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function isLibraryCategory(value: unknown): value is 'khassida' | 'taissir' {
  return value === 'khassida' || value === 'taissir';
}

export function isLibraryAudioRecord(value: unknown): value is LibraryAudioRecord {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const r = value as Record<string, unknown>;
  return (
    asNonEmptyString(r['id']) !== null &&
    asNonEmptyString(r['audioUrl']) !== null &&
    isLibraryCategory(r['category']) &&
    asNonEmptyString(r['cover']) !== null &&
    asNonEmptyString(r['duree']) !== null &&
    asNonEmptyString(r['recitant']) !== null &&
    asNonEmptyString(r['titre']) !== null
  );
}

export function libraryFromCategory(category: 'khassida' | 'taissir') {
  return category === 'khassida' ? 'khassidas' : 'taissir';
}

/**
 * Convertit un LibraryAudioRecord (modèle Firestore de référence) en piste
 * audio interne. Aucune donnée inventée (pas d'auteur, pas de type récitant).
 */
export function buildLibraryTrack(record: LibraryAudioRecord): LibraryTrackResult {
  if (!isLibraryAudioRecord(record)) {
    return { status: 'rejected', reason: 'invalid-recording' };
  }

  const library = libraryFromCategory(record.category);
  const duration = formatLibraryDuration(record.duree) ?? record.duree;

  const track: AudioTrack = {
    id: record.id,
    library,
    workId: workIdFor(library, record.titre),
    audioUrl: record.audioUrl,
    titre: record.titre,
    interprete: record.recitant,
    ...(record.cover ? { imageUrl: record.cover } : {}),
  };

  const display: StoredTrackDisplay = {
    category: record.category === 'khassida' ? 'Khassida' : 'Taissir',
    ...(duration ? { duration } : {}),
  };

  return { status: 'adapted', projection: { track, display } };
}

export function toStoredTrack(projection: LibraryTrackProjection): StoredTrack {
  return { track: projection.track, display: projection.display };
}
