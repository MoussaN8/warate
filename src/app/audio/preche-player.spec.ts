import { TestBed } from '@angular/core/testing';

import { AudioTrack } from '../model/audio-track.model';
import { Preche } from '../model/preche.model';
import { AudioService } from '../services/audio';
import { toAudioTrack } from './adapters/preche.adapter';
import { PrechePlayer } from './preche-player';
import { PrecheTrackCatalog } from './preche-track-catalog';

const precheA: Preche = {
  id: 'preche-a',
  audioUrl: 'https://example.com/audio-a.mp3',
  duree: '10:00',
  imageUrl: 'https://example.com/image-a.jpg',
  oustaz: 'Oustaz A',
  theme: 'Theme A',
  titre: 'Preche A',
};

const precheB: Preche = {
  ...precheA,
  id: 'preche-b',
  audioUrl: 'https://example.com/audio-b.mp3',
  titre: 'Preche B',
};

class FakeAudioService {
  playTrack = vi.fn((_track: AudioTrack): void => undefined);
}

describe('PrechePlayer', () => {
  let player: PrechePlayer;
  let audio: FakeAudioService;
  let catalog: PrecheTrackCatalog;

  beforeEach(() => {
    audio = new FakeAudioService();

    TestBed.configureTestingModule({
      providers: [{ provide: AudioService, useValue: audio }],
    });

    player = TestBed.inject(PrechePlayer);
    catalog = TestBed.inject(PrecheTrackCatalog);
  });

  afterEach(() => {
    catalog.clear();
    vi.restoreAllMocks();
  });

  it('should project the preche and delegate playback to AudioService', () => {
    player.play(precheA);

    expect(audio.playTrack).toHaveBeenCalledTimes(1);
    expect(audio.playTrack).toHaveBeenCalledWith(toAudioTrack(precheA));
  });

  it('should remember the exact original Preche object', () => {
    player.play(precheA);

    const track = toAudioTrack(precheA);

    expect(catalog.get(track)).toBe(precheA);
    expect(catalog.get(track)?.theme).toBe('Theme A');
  });

  it('should remember the preche before starting playback', () => {
    const remember = vi.spyOn(catalog, 'remember');

    player.play(precheA);

    expect(remember.mock.invocationCallOrder[0]).toBeLessThan(
      audio.playTrack.mock.invocationCallOrder[0],
    );
  });

  it('should keep only the last preche in the single-slot catalog', () => {
    player.play(precheA);
    player.play(precheB);

    expect(catalog.get(toAudioTrack(precheA))).toBeNull();
    expect(catalog.get(toAudioTrack(precheB))).toBe(precheB);
  });

  it('should not clear the catalog right after playback starts', () => {
    player.play(precheA);

    expect(catalog.get(toAudioTrack(precheA))).toBe(precheA);
  });

  it('should play the same preche again through the audio service', () => {
    player.play(precheA);
    player.play(precheA);

    expect(audio.playTrack).toHaveBeenCalledTimes(2);
    expect(audio.playTrack).toHaveBeenLastCalledWith(toAudioTrack(precheA));
  });
});
