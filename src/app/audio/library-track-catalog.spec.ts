import { TestBed } from '@angular/core/testing';

import { audioTrackKey } from '../model/audio-track.model';
import { LibraryTrackProjection } from './adapters/library.adapter';
import { LibraryTrackCatalog } from './library-track-catalog';

const khassidaProjection: LibraryTrackProjection = {
  track: {
    id: 'recording-1',
    library: 'khassidas',
    workId: 'work-1',
    audioUrl: 'https://example.com/khassida-1.mp3',
    titre: 'Le poème du matin',
    interprete: 'Ahmadou Ndiaye',
  },
  display: {
    author: 'Cheikh Ahmadou Bamba',
    category: 'Panégyrique',
    duration: '10:00',
    recordingLabel: 'Version intégrale',
  },
};

const taissirProjection: LibraryTrackProjection = {
  track: {
    id: 'recording-1',
    library: 'taissir',
    workId: 'work-2',
    audioUrl: 'https://example.com/taissir-1.mp3',
    titre: 'Tafsir de la sourate Al-Fatiha',
    interprete: 'Fatou Sow',
  },
  display: {
    author: 'Cheikh Abdoul Aziz Sy',
    category: 'Tafsir',
  },
};

const otherKhassidaProjection: LibraryTrackProjection = {
  track: {
    ...khassidaProjection.track,
    id: 'recording-2',
    audioUrl: 'https://example.com/khassida-2.mp3',
  },
  display: khassidaProjection.display,
};

describe('LibraryTrackCatalog', () => {
  let catalog: LibraryTrackCatalog;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    catalog = TestBed.inject(LibraryTrackCatalog);
  });

  afterEach(() => {
    catalog.clear();
  });

  it('should start empty', () => {
    expect(catalog.get(khassidaProjection.track)).toBeNull();
  });

  it('should return the exact remembered projection', () => {
    catalog.remember(khassidaProjection);

    const found = catalog.get(khassidaProjection.track);

    expect(found).toBe(khassidaProjection);
    expect(found?.display.author).toBe('Cheikh Ahmadou Bamba');
    expect(found?.display.recordingLabel).toBe('Version intégrale');
  });

  it('should match on the composite key, not on the id alone', () => {
    catalog.remember(khassidaProjection);

    // Même identifiant, bibliothèque différente : aucune collision possible.
    expect(catalog.get(taissirProjection.track)).toBeNull();
    expect(audioTrackKey(khassidaProjection.track)).not.toBe(
      audioTrackKey(taissirProjection.track),
    );
  });

  it('should return null for another recording of the same library', () => {
    catalog.remember(khassidaProjection);

    expect(catalog.get(otherKhassidaProjection.track)).toBeNull();
  });

  it('should replace the active entry when another projection is remembered', () => {
    catalog.remember(khassidaProjection);
    catalog.remember(otherKhassidaProjection);

    expect(catalog.get(khassidaProjection.track)).toBeNull();
    expect(catalog.get(otherKhassidaProjection.track)).toBe(otherKhassidaProjection);
  });

  it('should switch between libraries with a single active entry', () => {
    catalog.remember(khassidaProjection);
    catalog.remember(taissirProjection);

    expect(catalog.get(khassidaProjection.track)).toBeNull();
    expect(catalog.get(taissirProjection.track)).toBe(taissirProjection);
  });

  it('should clear the active entry', () => {
    catalog.remember(khassidaProjection);

    catalog.clear();

    expect(catalog.get(khassidaProjection.track)).toBeNull();
  });
});
