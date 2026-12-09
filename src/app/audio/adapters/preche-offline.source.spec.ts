import { TestBed } from '@angular/core/testing';

import { AudioTrack, audioTrackKey } from '../../model/audio-track.model';
import type { DownloadOutcome } from '../../model/download-outcome.model';
import { Preche } from '../../model/preche.model';
import { CachedAudioLookup, DownloadService } from '../../services/download-service';
import { PrecheOfflineSource } from './preche-offline.source';

const track: AudioTrack = {
  id: 'preche-1',
  library: 'preches',
  audioUrl: 'https://example.com/audio-1.mp3',
  titre: 'Le preche du matin',
  interprete: 'Oustaz A',
  imageUrl: 'https://example.com/image-1.jpg',
};

const audioBlob = new Blob(['fake-audio-bytes'], { type: 'audio/mpeg' });

function createDownloadServiceMock() {
  return {
    getCachedAudio: vi.fn(async (_preche: Preche): Promise<CachedAudioLookup> => ({
      status: 'missing',
    })),
    downloadPreche: vi.fn(async (_preche: Preche): Promise<DownloadOutcome> => ({
      status: 'completed',
      trackKey: audioTrackKey(track),
      audioUrl: track.audioUrl,
      loaded: 1,
      total: 1,
      bytes: 1,
    })),
    removeDownload: vi.fn(async (_preche: Preche): Promise<void> => undefined),
    isDownloaded: vi.fn((_preche: Preche): boolean => true),
  };
}

describe('PrecheOfflineSource', () => {
  let source: PrecheOfflineSource;
  let downloadService: ReturnType<typeof createDownloadServiceMock>;

  beforeEach(() => {
    downloadService = createDownloadServiceMock();

    TestBed.configureTestingModule({
      providers: [{ provide: DownloadService, useValue: downloadService }],
    });

    source = TestBed.inject(PrecheOfflineSource);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should be created and serve the preches library', () => {
    expect(source).toBeTruthy();
    expect(source.library).toBe('preches');
  });

  it('should support preches tracks only', () => {
    expect(source.supports({ library: 'preches' })).toBe(true);
    expect(source.supports({ library: 'khassidas' })).toBe(false);
    expect(source.supports({ library: 'taissir' })).toBe(false);
  });

  describe('preches track', () => {
    it('should delegate to DownloadService.getCachedAudio exactly once', async () => {
      await source.getCachedAudio(track);

      expect(downloadService.getCachedAudio).toHaveBeenCalledTimes(1);
    });

    it('should look up the cache with the track audio url and id', async () => {
      await source.getCachedAudio(track);

      const lookupKey = downloadService.getCachedAudio.mock.calls[0]?.[0];

      expect(lookupKey?.audioUrl).toBe(track.audioUrl);
      expect(lookupKey?.id).toBe(track.id);
    });

    it('should preserve the exact Blob when the cache returns found', async () => {
      downloadService.getCachedAudio.mockResolvedValueOnce({ status: 'found', blob: audioBlob });

      const result = await source.getCachedAudio(track);

      expect(result.status).toBe('found');
      if (result.status === 'found') {
        expect(result.blob).toBe(audioBlob);
      }
    });

    it('should transmit missing unchanged', async () => {
      downloadService.getCachedAudio.mockResolvedValueOnce({ status: 'missing' });

      await expect(source.getCachedAudio(track)).resolves.toEqual({ status: 'missing' });
    });

    it('should transmit unavailable unchanged', async () => {
      downloadService.getCachedAudio.mockResolvedValueOnce({ status: 'unavailable' });

      await expect(source.getCachedAudio(track)).resolves.toEqual({ status: 'unavailable' });
    });

    it('should transmit invalid unchanged', async () => {
      downloadService.getCachedAudio.mockResolvedValueOnce({ status: 'invalid' });

      await expect(source.getCachedAudio(track)).resolves.toEqual({ status: 'invalid' });
    });

    it('should not trigger downloads, removals or download-state checks', async () => {
      await source.getCachedAudio(track);

      expect(downloadService.downloadPreche).not.toHaveBeenCalled();
      expect(downloadService.removeDownload).not.toHaveBeenCalled();
      expect(downloadService.isDownloaded).not.toHaveBeenCalled();
    });
  });

  describe('other libraries', () => {
    it.each(['khassidas', 'taissir'] as const)(
      'should not read the preches cache for %s tracks',
      async (library) => {
        const foreignTrack: AudioTrack = { ...track, library, id: 'preche-1' };

        const result = await source.getCachedAudio(foreignTrack);

        expect(downloadService.getCachedAudio).not.toHaveBeenCalled();
        expect(downloadService.removeDownload).not.toHaveBeenCalled();
        expect(result).toEqual({ status: 'unavailable' });
      },
    );

    it('should never report missing for a foreign track, to avoid purging a preche with the same id', async () => {
      const khassida: AudioTrack = { ...track, library: 'khassidas' };

      const result = await source.getCachedAudio(khassida);

      expect(result.status).not.toBe('missing');
    });
  });

  describe('download state', () => {
    it('should delegate isDownloaded to DownloadService with the track identity', () => {
      downloadService.isDownloaded.mockReturnValueOnce(true);

      expect(source.isDownloaded(track)).toBe(true);

      const lookupKey = downloadService.isDownloaded.mock.calls[0]?.[0];
      expect(lookupKey?.id).toBe(track.id);
      expect(lookupKey?.audioUrl).toBe(track.audioUrl);
    });

    it.each(['khassidas', 'taissir'] as const)(
      'should report false without touching the preches cache for %s tracks',
      (library) => {
        const foreignTrack: AudioTrack = { ...track, library };

        expect(source.isDownloaded(foreignTrack)).toBe(false);
        expect(downloadService.isDownloaded).not.toHaveBeenCalled();
      },
    );

    it('should delegate removeStaleDownload and return its promise', () => {
      const pending = Promise.resolve();
      downloadService.removeDownload.mockReturnValueOnce(pending);

      const result = source.removeStaleDownload(track);

      expect(result).toBe(pending);
      const lookupKey = downloadService.removeDownload.mock.calls[0]?.[0];
      expect(lookupKey?.id).toBe(track.id);
      expect(lookupKey?.audioUrl).toBe(track.audioUrl);
    });

    it('should propagate a removal failure to the caller', async () => {
      downloadService.removeDownload.mockRejectedValueOnce(new Error('remove failed'));

      await expect(source.removeStaleDownload(track)).rejects.toThrow('remove failed');
    });

    it.each(['khassidas', 'taissir'] as const)(
      'should not remove anything for %s tracks',
      async (library) => {
        const foreignTrack: AudioTrack = { ...track, library };

        await expect(source.removeStaleDownload(foreignTrack)).resolves.toBeUndefined();
        expect(downloadService.removeDownload).not.toHaveBeenCalled();
      },
    );
  });

  describe('unexpected failures', () => {
    it('should resolve to unavailable instead of rejecting when the cache read throws', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      downloadService.getCachedAudio.mockRejectedValueOnce(new Error('cache exploded'));

      const result = await source.getCachedAudio(track);

      expect(result).toEqual({ status: 'unavailable' });
      expect(consoleError).toHaveBeenCalled();
    });

    it('should not reject even if the error is not an Error instance', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      downloadService.getCachedAudio.mockRejectedValueOnce('boom');

      await expect(source.getCachedAudio(track)).resolves.toEqual({ status: 'unavailable' });
    });
  });
});
