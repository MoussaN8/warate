import { AudioRecording } from '../model/audio-recording.model';
import { WorkLibrary } from '../model/audio-track.model';
import { Recitant } from '../model/recitant.model';
import { Work } from '../model/work.model';

/**
 * Contrat de lecture des contenus Khassidas / Taissir.
 *
 * Ce contrat est volontairement indépendant de Firebase, Cloudflare et de
 * toute implémentation concrète. L'implémentation locale fictive et une
 * future implémentation Firestore peuvent le satisfaire sans que les
 * consommateurs changent.
 *
 * Toutes les méthodes sont asynchrones afin de rester compatibles avec une
 * source distante, même si la source locale répond immédiatement.
 *
 * Une œuvre est toujours identifiée par le couple `(library, workId)` :
 * un identifiant seul ne suffit pas, car deux bibliothèques peuvent contenir
 * des identifiants identiques.
 */
export interface LibraryDataSource {
  /** Toutes les œuvres d'une bibliothèque. */
  getWorks(library: WorkLibrary): Promise<readonly Work[]>;

  /** Toutes les récitations d'une œuvre d'une bibliothèque donnée. */
  getRecordings(library: WorkLibrary, workId: string): Promise<readonly AudioRecording[]>;

  /** Toutes les œuvres d'un auteur dans une bibliothèque. */
  getWorksByAuthor(library: WorkLibrary, auteur: string): Promise<readonly Work[]>;

  /** Toutes les récitations d'un récitant dans une bibliothèque. */
  getRecordingsByRecitant(
    library: WorkLibrary,
    recitantId: string,
  ): Promise<readonly AudioRecording[]>;

  /** Tous les récitants connus, toutes bibliothèques confondues. */
  getRecitants(): Promise<readonly Recitant[]>;

  /** Une œuvre par identifiant dans une bibliothèque, ou `null`. */
  getWorkById(library: WorkLibrary, workId: string): Promise<Work | null>;
}
