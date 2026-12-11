import { TestBed } from '@angular/core/testing';

import { AudioTrack } from '../model/audio-track.model';
import { AudioService } from '../services/audio';
import { LibraryTrackProjection } from './adapters/library.adapter';
import { LibraryPlayer } from './library-player';
import { LibraryTrackCatalog } from './library-track-catalog';

function projectionOf(
  library: 'khassidas' | 'taissir',
  id: string,
  audioUrl: string,
): LibraryTrackProjection {
  return {
    track: {
      id,
      library,
      workId: `work-${id}`,
      audioUrl,
      titre: `Titre ${id}`,
      interprete: 'Récitant',
    },
    display: {
      author: 'Auteur',
      category: 'Catégorie',
      duration: '05:00',
    },
  };
}

class FakeAudioService {
  playTrack = vi.fn((_track: AudioTrack): void => undefined);
}

describe('LibraryPlayer', () => {
  let player: LibraryPlayer;
  let audio: FakeAudioService;
  let catalog: LibraryTrackCatalog;

  beforeEach(() => {
    audio = new FakeAudioService();

    TestBed.configureTestingModule({
      providers: [{ provide: AudioService, useValue: audio }],
    });

    player = TestBed.inject(LibraryPlayer);
    catalog = TestBed.inject(LibraryTrackCatalog);
  });

  afterEach(() => {
    catalog.clear();
    vi.restoreAllMocks();
  });

  it('should delegate playback to AudioService with the projection track', () => {
    const projection = projectionOf('khassidas', 'recording-1', 'https://example.com/a.mp3');

    player.play(projection);

    expect(audio.playTrack).toHaveBeenCalledTimes(1);
    expect(audio.playTrack).toHaveBeenCalledWith(projection.track);
  });

  it('should remember the exact projection', () => {
    const projection = projectionOf('khassidas', 'recording-1', 'https://example.com/a.mp3');

    player.play(projection);

    expect(catalog.get(projection.track)).toBe(projection);
    expect(catalog.get(projection.track)?.display.author).toBe('Auteur');
  });

  it('should remember the projection before starting playback', () => {
    const projection = projectionOf('khassidas', 'recording-1', 'https://example.com/a.mp3');
    const remember = vi.spyOn(catalog, 'remember');

    player.play(projection);

    expect(remember.mock.invocationCallOrder[0]).toBeLessThan(
      audio.playTrack.mock.invocationCallOrder[0],
    );
  });

  it('should serve Khassidas and Taissir through the same path', () => {
    const khassida = projectionOf('khassidas', 'recording-1', 'https://example.com/a.mp3');
    const taissir = projectionOf('taissir', 'recording-1', 'https://example.com/b.mp3');

    player.play(khassida);
    player.play(taissir);

    expect(audio.playTrack).toHaveBeenNthCalledWith(1, khassida.track);
    expect(audio.playTrack).toHaveBeenNthCalledWith(2, taissir.track);
    expect(catalog.get(khassida.track)).toBeNull();
    expect(catalog.get(taissir.track)).toBe(taissir);
  });

  it('should keep only the last projection in the single-slot catalog', () => {
    const first = projectionOf('khassidas', 'recording-1', 'https://example.com/a.mp3');
    const second = projectionOf('khassidas', 'recording-2', 'https://example.com/b.mp3');

    player.play(first);
    player.play(second);

    expect(catalog.get(first.track)).toBeNull();
    expect(catalog.get(second.track)).toBe(second);
  });

  it('should not clear the catalog right after playback starts', () => {
    const projection = projectionOf('taissir', 'recording-1', 'https://example.com/a.mp3');

    player.play(projection);

    expect(catalog.get(projection.track)).toBe(projection);
  });

  it('should play the same projection again through the audio service', () => {
    const projection = projectionOf('khassidas', 'recording-1', 'https://example.com/a.mp3');

    player.play(projection);
    player.play(projection);

    expect(audio.playTrack).toHaveBeenCalledTimes(2);
    expect(audio.playTrack).toHaveBeenLastCalledWith(projection.track);
  });
});
