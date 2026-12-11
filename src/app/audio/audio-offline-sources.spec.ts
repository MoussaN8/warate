import { TestBed } from '@angular/core/testing';

import { AudioLibrary } from '../model/audio-track.model';
import { DownloadService } from '../services/download-service';
import { PrecheOfflineSource } from './adapters/preche-offline.source';
import { AudioOfflineSources } from './audio-offline-sources';
import { LibraryOfflineSource } from './library-offline.source';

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
            isTrackDownloaded: () => false,
            removeTrack: async () => undefined,
          },
        },
      ],
    });

    sources = TestBed.inject(AudioOfflineSources);
  });

  it('should return the Preche source for the preches library', () => {
    const source = sources.for('preches');

    expect(source).toBeInstanceOf(PrecheOfflineSource);
    expect(source?.library).toBe('preches');
  });

  it('should return the library source for khassidas', () => {
    const source = sources.for('khassidas');

    expect(source).toBeInstanceOf(LibraryOfflineSource);
    expect(source?.library).toBe('khassidas');
    expect(source?.supports({ library: 'khassidas' })).toBe(true);
  });

  it('should return the library source for taissir', () => {
    const source = sources.for('taissir');

    expect(source).toBeInstanceOf(LibraryOfflineSource);
    expect(source?.library).toBe('taissir');
    expect(source?.supports({ library: 'taissir' })).toBe(true);
  });

  it('should use a single implementation for khassidas and taissir', () => {
    const khassidas = sources.for('khassidas');
    const taissir = sources.for('taissir');

    expect(khassidas).toBeInstanceOf(LibraryOfflineSource);
    expect(taissir).toBeInstanceOf(LibraryOfflineSource);
    // Une instance par bibliothèque, pour que `library` reste exact.
    expect(khassidas).not.toBe(taissir);
  });

  it('should keep the three libraries isolated', () => {
    expect(sources.for('khassidas')?.supports({ library: 'taissir' })).toBe(false);
    expect(sources.for('taissir')?.supports({ library: 'khassidas' })).toBe(false);
    expect(sources.for('preches')?.supports({ library: 'khassidas' })).toBe(false);
    expect(sources.for('khassidas')?.supports({ library: 'preches' })).toBe(false);
  });

  it('should return a stable instance for the same library', () => {
    expect(sources.for('preches')).toBe(sources.for('preches'));
    expect(sources.for('khassidas')).toBe(sources.for('khassidas'));
    expect(sources.for('taissir')).toBe(sources.for('taissir'));
  });

  it('should never throw for any known library', () => {
    expect(() => sources.for('preches')).not.toThrow();
    expect(() => sources.for('khassidas')).not.toThrow();
    expect(() => sources.for('taissir')).not.toThrow();
  });

  it('should keep the fallback for a library outside the closed union', () => {
    expect(sources.for('unknown' as AudioLibrary)).toBeNull();
  });
});
