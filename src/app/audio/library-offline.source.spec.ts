import { TestBed } from '@angular/core/testing';

import { AudioTrack, audioTrackKey } from '../model/audio-track.model';
import { CachedAudioLookup, DownloadService } from '../services/download-service';
import {
  KHASSIDAS_OFFLINE_SOURCE,
  LibraryOfflineSource,
  TAISSIR_OFFLINE_SOURCE,
} from './library-offline.source';

const khassida: AudioTrack = {
  id: 'rec-1',
  library: 'khassidas',
  workId: 'work-1',
  audioUrl: 'https://example.invalid/khassida-1.mp3',
  titre: 'Le poème du matin',
  interprete: 'Ahmadou Ndiaye',
};

/** Même identifiant que `khassida`, autre bibliothèque. */
const taissir: AudioTrack = {
  ...khassida,
  library: 'taissir',
  audioUrl: 'https://example.invalid/taissir-1.mp3',
  titre: 'Tafsir de la sourate Al-Fatiha',
  interprete: 'Fatou Sow',
};

const preche: AudioTrack = {
  ...khassida,
  library: 'preches',
  audioUrl: 'https://example.invalid/preche-1.mp3',
};

const audioBlob = new Blob(['fake-audio-bytes'], { type: 'audio/mpeg' });

function createDownloadServiceMock() {
  const downloadedKeys = new Set<string>();

  return {
    downloadedKeys,
    isTrackDownloaded: vi.fn((track: Pick<AudioTrack, 'library' | 'id'>): boolean =>
      downloadedKeys.has(audioTrackKey(track)),
    ),
    getCachedAudio: vi.fn(async (_track: AudioTrack): Promise<CachedAudioLookup> => ({
      status: 'missing',
    })),
    removeTrack: vi.fn(async (_track: AudioTrack): Promise<void> => undefined),
    // Méthodes qui ne doivent jamais être appelées par une source de lecture.
    downloadTrack: vi.fn(),
    removeDownload: vi.fn(),
  };
}

type DownloadServiceMock = ReturnType<typeof createDownloadServiceMock>;

function createSource(
  library: 'khassidas' | 'taissir',
  downloads: DownloadServiceMock,
): LibraryOfflineSource {
  return new LibraryOfflineSource(library, downloads as unknown as DownloadService);
}

describe('LibraryOfflineSource', () => {
  let downloads: DownloadServiceMock;
  let khassidasSource: LibraryOfflineSource;
  let taissirSource: LibraryOfflineSource;

  beforeEach(() => {
    downloads = createDownloadServiceMock();
    khassidasSource = createSource('khassidas', downloads);
    taissirSource = createSource('taissir', downloads);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('identité de bibliothèque', () => {
    it('should expose the exact library of each instance', () => {
      expect(khassidasSource.library).toBe('khassidas');
      expect(taissirSource.library).toBe('taissir');
    });

    it('should support only its own library', () => {
      expect(khassidasSource.supports({ library: 'khassidas' })).toBe(true);
      expect(khassidasSource.supports({ library: 'taissir' })).toBe(false);
      expect(khassidasSource.supports({ library: 'preches' })).toBe(false);

      expect(taissirSource.supports({ library: 'taissir' })).toBe(true);
      expect(taissirSource.supports({ library: 'khassidas' })).toBe(false);
      expect(taissirSource.supports({ library: 'preches' })).toBe(false);
    });
  });

  describe('état de téléchargement', () => {
    it('should delegate to DownloadService with the exact track identity', () => {
      downloads.downloadedKeys.add(audioTrackKey(khassida));

      expect(khassidasSource.isDownloaded(khassida)).toBe(true);

      expect(downloads.isTrackDownloaded).toHaveBeenCalledTimes(1);
      expect(downloads.isTrackDownloaded.mock.calls[0]?.[0]).toBe(khassida);
    });

    it('should report false for a Khassida that is not downloaded', () => {
      expect(khassidasSource.isDownloaded(khassida)).toBe(false);
    });

    it('should report false without touching DownloadService for another library', () => {
      expect(khassidasSource.isDownloaded(taissir)).toBe(false);
      expect(khassidasSource.isDownloaded(preche)).toBe(false);
      expect(taissirSource.isDownloaded(khassida)).toBe(false);

      expect(downloads.isTrackDownloaded).not.toHaveBeenCalled();
    });

    it('should keep the same id in two libraries independent', () => {
      expect(audioTrackKey(khassida)).not.toBe(audioTrackKey(taissir));

      downloads.downloadedKeys.add(audioTrackKey(khassida));

      expect(khassidasSource.isDownloaded(khassida)).toBe(true);
      expect(taissirSource.isDownloaded(taissir)).toBe(false);

      downloads.downloadedKeys.add(audioTrackKey(taissir));

      expect(taissirSource.isDownloaded(taissir)).toBe(true);
      expect(khassidasSource.isDownloaded(khassida)).toBe(true);

      downloads.downloadedKeys.delete(audioTrackKey(khassida));

      expect(khassidasSource.isDownloaded(khassida)).toBe(false);
      expect(taissirSource.isDownloaded(taissir)).toBe(true);
    });
  });

  describe('lecture du cache', () => {
    it('should delegate to DownloadService.getCachedAudio exactly once with the track', async () => {
      await khassidasSource.getCachedAudio(khassida);

      expect(downloads.getCachedAudio).toHaveBeenCalledTimes(1);
      expect(downloads.getCachedAudio.mock.calls[0]?.[0]).toBe(khassida);
    });

    it('should preserve the exact Blob when the cache returns found', async () => {
      downloads.getCachedAudio.mockResolvedValueOnce({ status: 'found', blob: audioBlob });

      const result = await khassidasSource.getCachedAudio(khassida);

      expect(result.status).toBe('found');
      if (result.status === 'found') {
        expect(result.blob).toBe(audioBlob);
      }
    });

    it('should resolve a downloaded Khassida from the cache', async () => {
      downloads.downloadedKeys.add(audioTrackKey(khassida));
      downloads.getCachedAudio.mockResolvedValueOnce({ status: 'found', blob: audioBlob });

      expect(khassidasSource.isDownloaded(khassida)).toBe(true);
      await expect(khassidasSource.getCachedAudio(khassida)).resolves.toEqual({
        status: 'found',
        blob: audioBlob,
      });
    });

    it('should resolve a downloaded Taissir from the cache', async () => {
      downloads.downloadedKeys.add(audioTrackKey(taissir));
      downloads.getCachedAudio.mockResolvedValueOnce({ status: 'found', blob: audioBlob });

      expect(taissirSource.isDownloaded(taissir)).toBe(true);
      await expect(taissirSource.getCachedAudio(taissir)).resolves.toEqual({
        status: 'found',
        blob: audioBlob,
      });
    });

    it('should transmit missing unchanged for an absent cache entry', async () => {
      downloads.getCachedAudio.mockResolvedValueOnce({ status: 'missing' });

      await expect(khassidasSource.getCachedAudio(khassida)).resolves.toEqual({
        status: 'missing',
      });
    });

    it('should transmit unavailable unchanged for a technical failure', async () => {
      downloads.getCachedAudio.mockResolvedValueOnce({ status: 'unavailable' });

      await expect(khassidasSource.getCachedAudio(khassida)).resolves.toEqual({
        status: 'unavailable',
      });
    });

    it('should distinguish an absent cache entry from an unavailable source', async () => {
      downloads.getCachedAudio.mockResolvedValueOnce({ status: 'missing' });
      const missing = await khassidasSource.getCachedAudio(khassida);

      downloads.getCachedAudio.mockResolvedValueOnce({ status: 'unavailable' });
      const unavailable = await khassidasSource.getCachedAudio(khassida);

      expect(missing.status).toBe('missing');
      expect(unavailable.status).toBe('unavailable');
      expect(missing).not.toEqual(unavailable);
    });

    it('should transmit invalid unchanged without removing the entry', async () => {
      downloads.getCachedAudio.mockResolvedValueOnce({ status: 'invalid' });

      await expect(khassidasSource.getCachedAudio(khassida)).resolves.toEqual({
        status: 'invalid',
      });

      expect(downloads.removeTrack).not.toHaveBeenCalled();
      expect(downloads.removeDownload).not.toHaveBeenCalled();
    });

    it('should not read the cache for another library and never return missing', async () => {
      const foreignResults = await Promise.all([
        khassidasSource.getCachedAudio(taissir),
        khassidasSource.getCachedAudio(preche),
        taissirSource.getCachedAudio(khassida),
      ]);

      expect(downloads.getCachedAudio).not.toHaveBeenCalled();
      for (const result of foreignResults) {
        expect(result).toEqual({ status: 'unavailable' });
      }
    });

    it('should never trigger a download or a removal during a lookup', async () => {
      await khassidasSource.getCachedAudio(khassida);

      expect(downloads.downloadTrack).not.toHaveBeenCalled();
      expect(downloads.removeTrack).not.toHaveBeenCalled();
      expect(downloads.removeDownload).not.toHaveBeenCalled();
      expect(downloads.isTrackDownloaded).not.toHaveBeenCalled();
    });
  });

  describe('nettoyage des métadonnées obsolètes', () => {
    it('should delegate removeStaleDownload with the exact track and return its promise', () => {
      const pending = Promise.resolve();
      downloads.removeTrack.mockReturnValueOnce(pending);

      const result = khassidasSource.removeStaleDownload(khassida);

      expect(result).toBe(pending);
      expect(downloads.removeTrack).toHaveBeenCalledTimes(1);
      expect(downloads.removeTrack.mock.calls[0]?.[0]).toBe(khassida);
    });

    it('should propagate a removal failure to the caller', async () => {
      downloads.removeTrack.mockRejectedValueOnce(new Error('remove failed'));

      await expect(khassidasSource.removeStaleDownload(khassida)).rejects.toThrow('remove failed');
    });

    it('should not remove anything for another library', async () => {
      await expect(khassidasSource.removeStaleDownload(taissir)).resolves.toBeUndefined();
      await expect(khassidasSource.removeStaleDownload(preche)).resolves.toBeUndefined();
      await expect(taissirSource.removeStaleDownload(khassida)).resolves.toBeUndefined();

      expect(downloads.removeTrack).not.toHaveBeenCalled();
    });
  });

  describe('échecs inattendus', () => {
    it('should resolve to unavailable instead of rejecting when the cache read throws', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      downloads.getCachedAudio.mockRejectedValueOnce(new Error('cache exploded'));

      const result = await khassidasSource.getCachedAudio(khassida);

      expect(result).toEqual({ status: 'unavailable' });
      expect(consoleError).toHaveBeenCalled();
      expect(downloads.removeTrack).not.toHaveBeenCalled();
    });

    it('should not reject even if the error is not an Error instance', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      downloads.getCachedAudio.mockRejectedValueOnce('boom');

      await expect(khassidasSource.getCachedAudio(khassida)).resolves.toEqual({
        status: 'unavailable',
      });
    });
  });

  describe('injection', () => {
    it('should provide one exact instance per library through the root tokens', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: DownloadService, useValue: downloads }],
      });

      const khassidas = TestBed.inject(KHASSIDAS_OFFLINE_SOURCE);
      const taissir = TestBed.inject(TAISSIR_OFFLINE_SOURCE);

      expect(khassidas).toBeInstanceOf(LibraryOfflineSource);
      expect(taissir).toBeInstanceOf(LibraryOfflineSource);
      expect(khassidas.library).toBe('khassidas');
      expect(taissir.library).toBe('taissir');
      expect(khassidas).not.toBe(taissir);
      expect(khassidas.supports({ library: 'taissir' })).toBe(false);
      expect(taissir.supports({ library: 'khassidas' })).toBe(false);
      expect(TestBed.inject(KHASSIDAS_OFFLINE_SOURCE)).toBe(khassidas);
      expect(TestBed.inject(TAISSIR_OFFLINE_SOURCE)).toBe(taissir);
    });
  });
});
