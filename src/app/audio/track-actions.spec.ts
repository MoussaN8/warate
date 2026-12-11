import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import type { AudioTrack } from '../model/audio-track.model';
import type { DownloadOutcome } from '../model/download-outcome.model';
import { DownloadService } from '../services/download-service';
import { FavorisService } from '../services/favoris';
import { LibraryTrackActions } from './library-track-actions';
import { PrecheTrackActions } from './preche-track-actions';
import { TrackActionsRegistry } from './track-actions';

function completed(track: AudioTrack): DownloadOutcome {
  return {
    status: 'completed',
    trackKey: `${track.library}:${track.id}`,
    audioUrl: track.audioUrl,
    loaded: 1,
    total: 1,
    bytes: 1,
  };
}

describe('TrackActionsRegistry', () => {
  let registry: TrackActionsRegistry;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: FavorisService,
          useValue: {
            favoriteKeys: signal<ReadonlySet<string>>(new Set<string>()),
            isFavoris: () => false,
            toggleFavoris: () => undefined,
            isTrackFavorite: () => false,
            toggleTrack: () => undefined,
          },
        },
        {
          provide: DownloadService,
          useValue: {
            downloadedKeys: signal<ReadonlySet<string>>(new Set<string>()),
            isDownloaded: () => false,
            downloadPreche: (): Promise<DownloadOutcome> =>
              Promise.resolve(
                completed({
                  library: 'preches',
                  id: 'preche-1',
                  audioUrl: 'https://example.com/audio.mp3',
                  titre: 'Preche',
                }),
              ),
            isTrackDownloaded: () => false,
            downloadTrack: (track: AudioTrack): Promise<DownloadOutcome> =>
              Promise.resolve(completed(track)),
          },
        },
      ],
    });

    registry = TestBed.inject(TrackActionsRegistry);
  });

  it('should return the Preche actions for the preches library', () => {
    const actions = registry.for('preches');

    expect(actions).toBeInstanceOf(PrecheTrackActions);
  });

  it('should return the library actions for khassidas', () => {
    const actions = registry.for('khassidas');

    expect(actions).toBeInstanceOf(LibraryTrackActions);
  });

  it('should return the library actions for taissir', () => {
    const actions = registry.for('taissir');

    expect(actions).toBeInstanceOf(LibraryTrackActions);
  });

  it('should share a single implementation between khassidas and taissir', () => {
    expect(registry.for('khassidas')).toBe(registry.for('taissir'));
  });

  it('should keep the Preche and library implementations distinct', () => {
    expect(registry.for('preches')).not.toBe(registry.for('khassidas'));
  });

  it('should return a stable instance for the same library', () => {
    expect(registry.for('preches')).toBe(registry.for('preches'));
    expect(registry.for('khassidas')).toBe(registry.for('khassidas'));
    expect(registry.for('taissir')).toBe(registry.for('taissir'));
  });

  it('should never throw for any known library', () => {
    expect(() => registry.for('preches')).not.toThrow();
    expect(() => registry.for('khassidas')).not.toThrow();
    expect(() => registry.for('taissir')).not.toThrow();
  });

  it('should return null for a library outside the closed union', () => {
    expect(registry.for('unknown' as AudioTrack['library'])).toBeNull();
  });
});
