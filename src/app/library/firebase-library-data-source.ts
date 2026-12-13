import { inject, Injectable } from '@angular/core';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { Firestore } from '@angular/fire/firestore';

import { WorkLibrary } from '../model/audio-track.model';
import { LibraryAudioRecord, LibraryCategory } from '../model/library-audio.model';
import type { LibraryDataSource } from './library-data-source';
import { formatLibraryDuration } from './library-duration';

/** Collection Firestore propre à chaque bibliothèque. */
export const LIBRARY_COLLECTIONS: Record<WorkLibrary, string> = {
  khassidas: 'khassida',
  taissir: 'taissir',
};

interface LibraryAudioDoc {
  audioUrl?: unknown;
  category?: unknown;
  cover?: unknown;
  duree?: unknown;
  recitant?: unknown;
  titre?: unknown;
}

function asNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function toCategory(library: WorkLibrary): LibraryCategory {
  return library === 'khassidas' ? 'khassida' : 'taissir';
}

function isCategory(value: unknown): value is LibraryCategory {
  return value === 'khassida' || value === 'taissir';
}

/**
 * Mappe un document Firestore vers le modèle interne.
 * L'identifiant technique est le `doc.id` Firestore (stable, même si les
 * champs du document évoluent).
 */
export function mapLibraryAudioDoc(
  docId: string,
  data: LibraryAudioDoc,
  expectedCategory: LibraryCategory,
): LibraryAudioRecord | null {
  const id = asNonEmptyString(docId);
  const audioUrl = asNonEmptyString(data.audioUrl);
  const category = asNonEmptyString(data.category);
  const cover = asNonEmptyString(data.cover);
  const dureeRaw = asNonEmptyString(data.duree);
  const recitant = asNonEmptyString(data.recitant);
  const titre = asNonEmptyString(data.titre);

  if (!id || !audioUrl || !cover || !dureeRaw || !recitant || !titre || !isCategory(category)) {
    return null;
  }
  if (category !== expectedCategory) {
    return null;
  }

  // La valeur Firestore est conservée comme chaîne ; on normalise l'affichage
  // quand le format MM:SS,mmm est reconnu.
  const duree = formatLibraryDuration(dureeRaw) ?? dureeRaw;

  return { id, audioUrl, category, cover, duree, recitant, titre };
}

@Injectable({
  providedIn: 'root',
})
export class FirebaseLibraryDataSource implements LibraryDataSource {
  private readonly firestore = inject(Firestore);

  async getRecordings(library: WorkLibrary): Promise<readonly LibraryAudioRecord[]> {
    const category = toCategory(library);
    const collectionName = LIBRARY_COLLECTIONS[library];
    const ref = collection(this.firestore, collectionName);

    try {
      const snapshot = await getDocs(query(ref, where('category', '==', category)));

      const records: LibraryAudioRecord[] = [];
      for (const doc of snapshot.docs) {
        const mapped = mapLibraryAudioDoc(doc.id, doc.data() as LibraryAudioDoc, category);
        if (mapped !== null) {
          records.push(mapped);
        }
      }
      return records;
    } catch (error) {
      const code = (error as { code?: unknown })?.code;
      console.error(
        `Erreur Firestore lors de la lecture de "${collectionName}" (category=${category})` +
          (typeof code === 'string' ? ` [${code}]` : '') +
          ' :',
        error,
      );
      throw error;
    }
  }
}
