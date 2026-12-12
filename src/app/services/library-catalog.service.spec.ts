import { TestBed } from '@angular/core/testing';

import { LibraryCatalogService } from './library-catalog.service';
import { LIBRARY_DATA_SOURCE } from '../library/library-data-source.token';
import { LibraryDataSource } from '../library/library-data-source';
import { LibraryAudioRecord } from '../model/library-audio.model';

const khassida: LibraryAudioRecord[] = [
  {
    id: 'k1',
    audioUrl: 'https://a/1.mp3',
    category: 'khassida',
    cover: 'c1.jpg',
    duree: '10:00',
    recitant: 'R1',
    titre: 'Titre A',
  },
  {
    id: 'k2',
    audioUrl: 'https://a/2.mp3',
    category: 'khassida',
    cover: 'c2.jpg',
    duree: '11:00',
    recitant: 'R2',
    titre: 'Titre A',
  },
  {
    id: 'k3',
    audioUrl: 'https://a/3.mp3',
    category: 'khassida',
    cover: 'c3.jpg',
    duree: '12:00',
    recitant: 'R1',
    titre: 'Titre B',
  },
];
const taissir: LibraryAudioRecord[] = [
  {
    id: 't1',
    audioUrl: 'https://a/t1.mp3',
    category: 'taissir',
    cover: 'ct.jpg',
    duree: '09:00',
    recitant: 'R3',
    titre: 'Titre T',
  },
];

class FakeSource implements LibraryDataSource {
  async getRecordings(library: 'khassidas' | 'taissir') {
    return library === 'khassidas' ? khassida : taissir;
  }
}

describe('LibraryCatalogService (LibraryAudio)', () => {
  let service: LibraryCatalogService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [{ provide: LIBRARY_DATA_SOURCE, useClass: FakeSource }],
    });
    service = TestBed.inject(LibraryCatalogService);
  });

  it('groups works by titre within a library', async () => {
    const works = await service.getWorks('khassidas');
    expect(works.map((w) => w.titre)).toEqual(['Titre A', 'Titre B']);
    expect(works.every((w) => w.library === 'khassidas')).toBe(true);
  });

  it('separates libraries', async () => {
    expect((await service.getWorks('taissir')).map((w) => w.titre)).toEqual(['Titre T']);
  });

  it('lists recitants by name (no type)', async () => {
    const recitants = await service.getRecitants('khassidas');
    expect(recitants.map((r) => r.nom)).toEqual(['R1', 'R2']);
    expect((recitants[0] as any).type).toBeUndefined();
  });

  it('returns work details with multiple recordings for same titre', async () => {
    const works = await service.getWorks('khassidas');
    const details = await service.getWorkDetails('khassidas', works[0].id);
    expect(details.status).toBe('found');
    if (details.status !== 'found') return;
    expect(details.tracks.length).toBe(2);
    expect(details.tracks.map((t) => t.track.id)).toEqual(['k1', 'k2']);
  });

  it('returns not-found for unknown work', async () => {
    const details = await service.getWorkDetails('khassidas', 'nope');
    expect(details.status).toBe('not-found');
  });

  it('returns recordings by recitant', async () => {
    const recitants = await service.getRecitants('khassidas');
    const r1 = recitants.find((r) => r.nom === 'R1')!;
    const result = await service.getRecordingsByRecitant('khassidas', r1.id);
    expect(result.tracks.map((t) => t.track.id)).toEqual(['k1', 'k3']);
  });
});
