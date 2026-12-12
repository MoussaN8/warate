import { WorkLibrary } from '../model/audio-track.model';
import { LibraryAudioRecord } from '../model/library-audio.model';

/**
 * Contrat de lecture des contenus Khassidas / Taissir.
 * Source de vérité : documents Firestore (collection `khassida`).
 */
export interface LibraryDataSource {
  /** Tous les enregistrements d'une bibliothèque. */
  getRecordings(library: WorkLibrary): Promise<readonly LibraryAudioRecord[]>;
}
