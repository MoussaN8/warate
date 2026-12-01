import { TestBed } from '@angular/core/testing';

import { AudioTrack } from '../model/audio-track.model';
import { Preche } from '../model/preche.model';
import { toAudioTrack } from './adapters/preche.adapter';
import { PrecheTrackCatalog } from './preche-track-catalog';

const preche: Preche = {
  id: 'preche-1',
  audioUrl: 'https://example.com/audio-1.mp3',
  duree: '10:00',
  imageUrl: 'https://example.com/image-1.jpg',
  oustaz: 'Oustaz A',
  theme: 'Theme A',
  titre: 'Le preche du matin',
};

const otherPreche: Preche = {
  ...preche,
  id: 'preche-2',
  audioUrl: 'https://example.com/audio-2.mp3',
  titre: 'Le preche du soir',
};

describe('PrecheTrackCatalog', () => {
  let catalog: PrecheTrackCatalog;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    catalog = TestBed.inject(PrecheTrackCatalog);
  });

  afterEach(() => {
    catalog.clear();
  });

  it('should start empty', () => {
    expect(catalog.get(toAudioTrack(preche))).toBeNull();
  });

  it('should return the exact original Preche object', () => {
    catalog.remember(preche);

    const found = catalog.get(toAudioTrack(preche));

    expect(found).toBe(preche);
    expect(found?.theme).toBe('Theme A');
    expect(found?.duree).toBe('10:00');
  });

  it('should match on the composite key, not on the id alone', () => {
    catalog.remember(preche);

    const khassida: AudioTrack = {
      id: preche.id,
      library: 'khassidas',
      audioUrl: preche.audioUrl,
      titre: preche.titre,
    };

    expect(catalog.get(khassida)).toBeNull();
  });

  it('should return null for a different preche', () => {
    catalog.remember(preche);

    expect(catalog.get(toAudioTrack(otherPreche))).toBeNull();
  });

  it('should replace the active entry when another preche is remembered', () => {
    catalog.remember(preche);
    catalog.remember(otherPreche);

    expect(catalog.get(toAudioTrack(preche))).toBeNull();
    expect(catalog.get(toAudioTrack(otherPreche))).toBe(otherPreche);
  });

  it('should keep a single active entry', () => {
    catalog.remember(preche);
    catalog.remember(otherPreche);
    catalog.remember(preche);

    expect(catalog.get(toAudioTrack(preche))).toBe(preche);
    expect(catalog.get(toAudioTrack(otherPreche))).toBeNull();
  });

  it('should clear the active entry', () => {
    catalog.remember(preche);

    catalog.clear();

    expect(catalog.get(toAudioTrack(preche))).toBeNull();
  });
});
