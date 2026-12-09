import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import type { DownloadOutcome } from '../model/download-outcome.model';
import { DownloadService } from '../services/download-service';
import { FavorisService } from '../services/favoris';
import { PrecheTrackActions } from './preche-track-actions';
import { TrackActionsRegistry } from './track-actions';

describe('TrackActionsRegistry', () => {
  let registry: TrackActionsRegistry;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: FavorisService,
          useValue: { isFavoris: () => false, toggleFavoris: () => undefined },
        },
        {
          provide: DownloadService,
          useValue: {
            downloadedKeys: signal<ReadonlySet<string>>(new Set<string>()),
            isDownloaded: () => false,
            downloadPreche: (): Promise<DownloadOutcome> =>
              Promise.resolve({
                status: 'completed',
                trackKey: 'preches:preche-1',
                audioUrl: 'https://example.com/audio.mp3',
                loaded: 1,
                total: 1,
                bytes: 1,
              }),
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

  it('should return null for khassidas', () => {
    expect(registry.for('khassidas')).toBeNull();
  });

  it('should return null for taissir', () => {
    expect(registry.for('taissir')).toBeNull();
  });

  it('should return a stable instance for the same library', () => {
    expect(registry.for('preches')).toBe(registry.for('preches'));
  });

  it('should never throw for any known library', () => {
    expect(() => registry.for('preches')).not.toThrow();
    expect(() => registry.for('khassidas')).not.toThrow();
    expect(() => registry.for('taissir')).not.toThrow();
  });
});
