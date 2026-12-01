import { TestBed } from '@angular/core/testing';

import { DownloadService } from '../services/download-service';
import { PrecheOfflineSource } from './adapters/preche-offline.source';
import { AudioOfflineSources } from './audio-offline-sources';

describe('AudioOfflineSources', () => {
  let sources: AudioOfflineSources;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: DownloadService,
          useValue: {
            isDownloaded: () => false,
            getCachedAudio: async () => ({ status: 'unavailable' }),
            removeDownload: async () => undefined,
          },
        },
      ],
    });

    sources = TestBed.inject(AudioOfflineSources);
  });

  it('should return the Preche source for the preches library', () => {
    expect(sources.for('preches')).toBeInstanceOf(PrecheOfflineSource);
  });

  it('should return null for khassidas', () => {
    expect(sources.for('khassidas')).toBeNull();
  });

  it('should return null for taissir', () => {
    expect(sources.for('taissir')).toBeNull();
  });

  it('should return a stable instance for the same library', () => {
    expect(sources.for('preches')).toBe(sources.for('preches'));
  });

  it('should never throw for any known library', () => {
    expect(() => sources.for('preches')).not.toThrow();
    expect(() => sources.for('khassidas')).not.toThrow();
    expect(() => sources.for('taissir')).not.toThrow();
  });
});
