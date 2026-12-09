import { AudioRecording } from './audio-recording.model';
import { WorkLibrary } from './audio-track.model';
import { Recitant, RecitantType } from './recitant.model';
import { Work } from './work.model';

/**
 * Validation structurelle des contenus Khassidas / Taissir.
 *
 * Ces validateurs ne vérifient que la forme des objets. La cohérence des
 * références (œuvre ↔ récitation, récitant ↔ récitation) est exposée par des
 * fonctions distinctes, afin qu'un objet structurellement valide puisse être
 * confronté à une œuvre ou à un récitant précis.
 *
 * Politique de chaînes identique au stockage : un champ obligatoire est une
 * chaîne non vide après trim ; un champ facultatif est absent ou non vide.
 */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isOptionalNonEmptyString(value: unknown): value is string | undefined {
  return value === undefined || isNonEmptyString(value);
}

/** Vérifie qu'une valeur désigne une bibliothèque à œuvres. */
export function isWorkLibrary(value: unknown): value is WorkLibrary {
  return value === 'khassidas' || value === 'taissir';
}

/** Vérifie la structure d'une œuvre. */
export function isWork(value: unknown): value is Work {
  if (!isRecord(value)) return false;

  return (
    isNonEmptyString(value['id']) &&
    isWorkLibrary(value['library']) &&
    isNonEmptyString(value['titre']) &&
    isNonEmptyString(value['auteur']) &&
    isNonEmptyString(value['categorie']) &&
    isOptionalNonEmptyString(value['imageUrl'])
  );
}

/** Vérifie la nature d'un récitant. */
export function isRecitantType(value: unknown): value is RecitantType {
  return value === 'individual' || value === 'group';
}

/** Vérifie la structure d'un récitant. */
export function isRecitant(value: unknown): value is Recitant {
  if (!isRecord(value)) return false;

  return (
    isNonEmptyString(value['id']) &&
    isNonEmptyString(value['nom']) &&
    isRecitantType(value['type']) &&
    isOptionalNonEmptyString(value['imageUrl'])
  );
}

/** Vérifie la structure d'une récitation. */
export function isAudioRecording(value: unknown): value is AudioRecording {
  if (!isRecord(value)) return false;

  return (
    isNonEmptyString(value['id']) &&
    isWorkLibrary(value['library']) &&
    isNonEmptyString(value['workId']) &&
    isNonEmptyString(value['audioUrl']) &&
    isNonEmptyString(value['recitantId']) &&
    isOptionalNonEmptyString(value['duree']) &&
    isOptionalNonEmptyString(value['imageUrl']) &&
    isOptionalNonEmptyString(value['libelle'])
  );
}

/**
 * Vérifie qu'une récitation appartient réellement à une œuvre.
 *
 * L'identifiant et la bibliothèque doivent concorder : une récitation
 * Khassida ne peut jamais référencer une œuvre Taissir, même à identifiant
 * égal.
 */
export function isRecordingOfWork(recording: AudioRecording, work: Work): boolean {
  return recording.workId === work.id && recording.library === work.library;
}

/** Vérifie qu'une récitation référence réellement un récitant. */
export function isRecordingOfRecitant(recording: AudioRecording, recitant: Recitant): boolean {
  return recording.recitantId === recitant.id;
}
