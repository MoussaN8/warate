import { AudioRecording } from '../../model/audio-recording.model';
import { AudioTrack } from '../../model/audio-track.model';
import {
  isAudioRecording,
  isRecitant,
  isRecordingOfRecitant,
  isRecordingOfWork,
  isWork,
} from '../../model/library-content.validators';
import { Recitant } from '../../model/recitant.model';
import { StoredTrack, StoredTrackDisplay } from '../../model/stored-track.model';
import { Work } from '../../model/work.model';

/**
 * Raison explicite du rejet d'une adaptation.
 *
 * Aucun repli silencieux : une récitation dont l'œuvre ou le récitant est
 * introuvable, ou dont les références sont incohérentes, n'est jamais
 * convertie en piste approximative.
 */
export type LibraryTrackRejectionReason =
  | 'invalid-recording'
  | 'invalid-work'
  | 'invalid-recitant'
  | 'work-not-found'
  | 'library-mismatch'
  | 'work-id-mismatch'
  | 'recitant-not-found'
  | 'recitant-mismatch';

/**
 * Projection d'une récitation vers le socle audio commun.
 *
 * `track` est l'unité de lecture (`AudioTrack`) ; `display` regroupe les
 * informations d'affichage propres aux bibliothèques à œuvres et qui n'ont pas
 * leur place dans `AudioTrack` (auteur, catégorie, libellé de version).
 */
export interface LibraryTrackProjection {
  track: AudioTrack;
  display: StoredTrackDisplay;
}

/** Résultat d'une adaptation : succès daté ou rejet motivé. */
export type LibraryTrackResult =
  | { status: 'adapted'; projection: LibraryTrackProjection }
  | { status: 'rejected'; reason: LibraryTrackRejectionReason };

function rejected(reason: LibraryTrackRejectionReason): LibraryTrackResult {
  return { status: 'rejected', reason };
}

/**
 * Convertit une récitation en piste audio à partir de son œuvre et de son
 * récitant déjà résolus.
 *
 * Règles :
 * - `titre` provient de l'œuvre, `interprete` **toujours** du récitant : un
 *   auteur n'est jamais utilisé comme interprète ;
 * - `imageUrl` privilégie l'image de la récitation, puis celle de l'œuvre ;
 *   les deux absentes laissent le champ facultatif non renseigné ;
 * - une bibliothèque incohérente entre œuvre et récitation est rejetée ;
 * - un `workId` qui ne désigne pas l'œuvre fournie est rejeté ;
 * - un récitant qui ne correspond pas à `recitantId` est rejeté.
 *
 * Les objets d'entrée ne sont jamais mutés : la projection est construite
 * avec de nouvelles valeurs.
 */
export function buildLibraryTrack(
  recording: AudioRecording,
  work: Work,
  recitant: Recitant,
): LibraryTrackResult {
  if (!isAudioRecording(recording)) return rejected('invalid-recording');
  if (!isWork(work)) return rejected('invalid-work');
  if (!isRecitant(recitant)) return rejected('invalid-recitant');

  if (recording.library !== work.library) return rejected('library-mismatch');
  if (!isRecordingOfWork(recording, work)) return rejected('work-id-mismatch');
  if (!isRecordingOfRecitant(recording, recitant)) return rejected('recitant-mismatch');

  const imageUrl = recording.imageUrl ?? work.imageUrl;

  const track: AudioTrack = {
    id: recording.id,
    library: recording.library,
    workId: work.id,
    audioUrl: recording.audioUrl,
    titre: work.titre,
    interprete: recitant.nom,
    ...(imageUrl !== undefined ? { imageUrl } : {}),
  };

  const display: StoredTrackDisplay = {
    author: work.auteur,
    category: work.categorie,
    ...(recording.duree !== undefined ? { duration: recording.duree } : {}),
    ...(recording.libelle !== undefined ? { recordingLabel: recording.libelle } : {}),
  };

  return { status: 'adapted', projection: { track, display } };
}

/**
 * Résout l'œuvre et le récitant d'une récitation dans des collections données,
 * puis délègue la conversion à `buildLibraryTrack`.
 *
 * L'œuvre est cherchée par identifiant puis contrôlée par bibliothèque : une
 * récitation Khassida ne peut jamais être rattachée à une œuvre Taissir, même
 * à identifiant égal. Un récitant introuvable rejette la conversion au lieu
 * d'inventer un nom ou de reprendre l'auteur de l'œuvre.
 */
export function resolveLibraryTrack(
  recording: AudioRecording,
  works: readonly Work[],
  recitants: readonly Recitant[],
): LibraryTrackResult {
  if (!isAudioRecording(recording)) return rejected('invalid-recording');

  const work = works.find((candidate) => candidate.id === recording.workId);
  if (work === undefined) return rejected('work-not-found');

  const recitant = recitants.find((candidate) => candidate.id === recording.recitantId);
  if (recitant === undefined) return rejected('recitant-not-found');

  return buildLibraryTrack(recording, work, recitant);
}

/**
 * Projette une adaptation réussie vers le contrat de stockage `StoredTrack`.
 *
 * `StoredTrack` ne porte aucune identité propre : l'identité reste
 * exclusivement `audioTrackKey(track)`. Cette fonction ne crée aucun
 * téléchargement et n'écrit rien : elle ne fait que préparer la forme attendue
 * par les favoris et les téléchargements existants.
 */
export function toStoredTrack(projection: LibraryTrackProjection): StoredTrack {
  return { track: projection.track, display: projection.display };
}
