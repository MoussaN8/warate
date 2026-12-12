import { WorkLibrary } from './audio-track.model';
import { Work } from './work.model';
import { Recitant } from './recitant.model';
import { LibraryAudioRecord } from './library-audio.model';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}
function isOptionalNonEmptyString(value: unknown): value is string | undefined {
  return value === undefined || isNonEmptyString(value);
}
export function isWorkLibrary(value: unknown): value is WorkLibrary {
  return value === 'khassidas' || value === 'taissir';
}
export function isWork(value: unknown): value is Work {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyString(value['id']) &&
    isWorkLibrary(value['library']) &&
    isNonEmptyString(value['titre']) &&
    isNonEmptyString(value['categorie']) &&
    isOptionalNonEmptyString(value['imageUrl'])
  );
}
export function isRecitant(value: unknown): value is Recitant {
  if (!isRecord(value)) return false;
  return isNonEmptyString(value['id']) && isNonEmptyString(value['nom']);
}
export function isLibraryAudioRecord(value: unknown): value is LibraryAudioRecord {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyString(value['id']) &&
    isNonEmptyString(value['audioUrl']) &&
    (value['category'] === 'khassida' || value['category'] === 'taissir') &&
    isNonEmptyString(value['cover']) &&
    isNonEmptyString(value['duree']) &&
    isNonEmptyString(value['recitant']) &&
    isNonEmptyString(value['titre'])
  );
}
