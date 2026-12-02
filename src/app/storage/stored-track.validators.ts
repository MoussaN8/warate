import { AudioLibrary, AudioTrack } from '../model/audio-track.model';
import { Preche } from '../model/preche.model';
import {
  StoredTrack,
  StoredTrackCollection,
  StoredTrackDisplay,
} from '../model/stored-track.model';

/**
 * Politique de validation des chaînes :
 *
 * - champ obligatoire : chaîne non vide après trim ;
 * - champ facultatif : absent (`undefined`) ou chaîne non vide après trim.
 *   Une chaîne vide ou composée uniquement d'espaces n'est jamais considérée
 *   comme une absence : elle est rejetée.
 *
 * Aucun champ facultatif n'est nullable dans les modèles actuels. `null` est
 * donc rejeté partout, y compris pour `isHero` des anciennes données. La
 * reprise d'une liste legacy se fait élément par élément via
 * `partitionLegacyPrecheList`, qui isole les entrées invalides sans les
 * convertir silencieusement.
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

function isAudioLibrary(value: unknown): value is AudioLibrary {
  return value === 'preches' || value === 'khassidas' || value === 'taissir';
}

/**
 * Vérifie la structure d'une projection de lecture.
 *
 * La validation reste structurelle : elle ne vérifie pas la cohérence métier
 * entre une bibliothèque et la présence de `workId`.
 */
export function isAudioTrack(value: unknown): value is AudioTrack {
  if (!isRecord(value)) return false;

  return (
    isNonEmptyString(value['id']) &&
    isAudioLibrary(value['library']) &&
    isOptionalNonEmptyString(value['workId']) &&
    isNonEmptyString(value['audioUrl']) &&
    isNonEmptyString(value['titre']) &&
    isOptionalNonEmptyString(value['interprete']) &&
    isOptionalNonEmptyString(value['imageUrl'])
  );
}

/** Vérifie le snapshot d'affichage d'une entrée stockée. */
export function isStoredTrackDisplay(value: unknown): value is StoredTrackDisplay {
  if (!isRecord(value)) return false;

  return (
    isOptionalNonEmptyString(value['author']) &&
    isOptionalNonEmptyString(value['duration']) &&
    isOptionalNonEmptyString(value['category']) &&
    isOptionalNonEmptyString(value['recordingLabel'])
  );
}

/** Vérifie une entrée de favori ou de téléchargement. */
export function isStoredTrack(value: unknown): value is StoredTrack {
  if (!isRecord(value)) return false;

  if (!isAudioTrack(value['track'])) return false;

  const display = value['display'];
  if (display !== undefined && !isStoredTrackDisplay(display)) return false;

  const addedAt = value['addedAt'];
  if (addedAt !== undefined && !(typeof addedAt === 'number' && Number.isFinite(addedAt))) {
    return false;
  }

  return true;
}

/**
 * Vérifie une collection version 2 complète.
 *
 * `Array.from` matérialise les trous d'un tableau creux en `undefined` : une
 * collection trouée est donc rejetée au lieu de passer silencieusement.
 */
export function isStoredTrackCollection(value: unknown): value is StoredTrackCollection {
  if (!isRecord(value)) return false;
  if (value['version'] !== 2) return false;
  if (!Array.isArray(value['items'])) return false;

  return Array.from(value['items']).every(isStoredTrack);
}

/**
 * Vérifie la structure d'un ancien prêche.
 *
 * Tous les champs de `Preche` sont obligatoires et doivent être non vides.
 * `isHero` reste facultatif et n'accepte que `undefined` ou un booléen ;
 * `null` n'est pas une absence valide.
 */
export function isLegacyPreche(value: unknown): value is Preche {
  if (!isRecord(value)) return false;

  return (
    isNonEmptyString(value['id']) &&
    isNonEmptyString(value['audioUrl']) &&
    isNonEmptyString(value['duree']) &&
    isNonEmptyString(value['imageUrl']) &&
    isNonEmptyString(value['oustaz']) &&
    isNonEmptyString(value['theme']) &&
    isNonEmptyString(value['titre']) &&
    (value['isHero'] === undefined || typeof value['isHero'] === 'boolean')
  );
}

/**
 * Vérifie un tableau d'anciens prêches.
 *
 * Validation globale stricte : un seul élément invalide rend toute la liste
 * invalide. Pour récupérer les éléments valides d'une liste partiellement
 * corrompue, utiliser `partitionLegacyPrecheList`.
 */
export function isLegacyPrecheList(value: unknown): value is Preche[] {
  return Array.isArray(value) && Array.from(value).every(isLegacyPreche);
}

/** Résultat du traitement individuel d'une ancienne liste de prêches. */
export interface LegacyPrechePartition {
  /** Éléments strictement valides, dans leur ordre d'origine. */
  valid: Preche[];

  /** Éléments rejetés, tels quels, sans conversion. */
  rejected: unknown[];
}

/**
 * Sépare les éléments valides des éléments invalides d'une ancienne liste.
 *
 * Cette fonction est le point de reprise pour les données legacy : elle ne
 * transforme jamais un élément invalide en élément valide. Chaque trou de
 * tableau est matérialisé en `undefined` puis rejeté. Retourne `null` si
 * l'entrée n'est pas un tableau.
 */
export function partitionLegacyPrecheList(value: unknown): LegacyPrechePartition | null {
  if (!Array.isArray(value)) return null;

  const valid: Preche[] = [];
  const rejected: unknown[] = [];

  for (const item of Array.from(value)) {
    if (isLegacyPreche(item)) {
      valid.push(item);
    } else {
      rejected.push(item);
    }
  }

  return { valid, rejected };
}
