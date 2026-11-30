import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';

import { Preche } from '../model/preche.model';
import { DownloadService } from './download-service';

const preche: Preche = {
  id: 'preche-1',
  audioUrl: 'https://example.com/audio.mp3',
  duree: '10:00',
  imageUrl: 'https://example.com/image.jpg',
  oustaz: 'Oustaz Test',
  theme: 'Theme Test',
  titre: 'Preche Test',
};

const precheB: Preche = {
  id: 'preche-2',
  audioUrl: 'https://example.com/audio-2.mp3',
  duree: '20:00',
  imageUrl: 'https://example.com/image-2.jpg',
  oustaz: 'Oustaz Test 2',
  theme: 'Theme Test 2',
  titre: 'Preche Test 2',
};

const cachedBlob = { size: 11, type: 'audio/mpeg' } as Blob;

function responseFor(blob: Blob): Response {
  return { blob: async () => blob } as unknown as Response;
}

class FakeCache {
  entries = new Map<string, Blob>();

  constructor(private readonly blob: Blob) {}

  add = vi.fn(async (request: RequestInfo | URL) => {
    this.entries.set(String(request), this.blob);
  });

  match = vi.fn(async (request: RequestInfo | URL) => {
    const blob = this.entries.get(String(request));
    return blob ? responseFor(blob) : undefined;
  });

  delete = vi.fn(async (request: RequestInfo | URL) => this.entries.delete(String(request)));
}

describe('DownloadService', () => {
  let service: DownloadService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
    service = TestBed.inject(DownloadService);
  });

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('should start with an empty downloads list', () => {
    expect(service.listPrecheDownloaded()).toEqual([]);
  });

  it('should load downloads from local storage', () => {
    localStorage.setItem('warate_downloads', JSON.stringify([preche]));

    const newService = new DownloadService();

    expect(newService.listPrecheDownloaded()).toEqual([preche]);
    expect(newService.isDownloaded(preche)).toBe(true);
  });

  it('should ignore corrupted local storage data', () => {
    localStorage.setItem('warate_downloads', '{not-json');

    const newService = new DownloadService();

    expect(newService.listPrecheDownloaded()).toEqual([]);
    expect(newService.isDownloaded(preche)).toBe(false);
  });

  it('should remove a download from local storage', async () => {
    localStorage.setItem('warate_downloads', JSON.stringify([preche]));
    const newService = new DownloadService();

    await newService.removeDownload(preche);

    expect(newService.isDownloaded(preche)).toBe(false);
    expect(JSON.parse(localStorage.getItem('warate_downloads') ?? '[]')).toEqual([]);
  });

  describe('avec Cache API', () => {
    let cache: FakeCache;
    let open: ReturnType<typeof vi.fn>;

    beforeEach(() => {
      cache = new FakeCache(cachedBlob);
      open = vi.fn(async (_name: string) => cache as unknown as Cache);

      vi.stubGlobal('caches', { open });
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('should store the audio in cache and update the local state on success', async () => {
      await service.downloadPreche(preche);

      expect(open).toHaveBeenCalledWith('audio-preches-cache');
      expect(cache.add).toHaveBeenCalledWith(preche.audioUrl);
      expect(cache.entries.has(preche.audioUrl)).toBe(true);
      expect(service.isDownloaded(preche)).toBe(true);
      expect(service.listPrecheDownloaded()).toEqual([preche]);
      expect(JSON.parse(localStorage.getItem('warate_downloads') ?? '[]')).toEqual([preche]);
    });

    it('should not re-download a file already present in the cache', async () => {
      await service.downloadPreche(preche);
      cache.add.mockClear();

      await service.downloadPreche(preche);

      expect(cache.add).not.toHaveBeenCalled();
      expect(service.isDownloaded(preche)).toBe(true);
      expect(service.listPrecheDownloaded()).toEqual([preche]);
    });

    it('should not mark the preche as downloaded when the cache download fails', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      cache.add.mockRejectedValueOnce(new Error('network failure'));

      await service.downloadPreche(preche);

      expect(service.isDownloaded(preche)).toBe(false);
      expect(service.listPrecheDownloaded()).toEqual([]);
      expect(localStorage.getItem('warate_downloads')).toBeNull();
      expect(consoleError).toHaveBeenCalled();
    });

    it('should remove a stale local entry when a re-download fails', async () => {
      localStorage.setItem('warate_downloads', JSON.stringify([preche]));
      const newService = new DownloadService();
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      cache.add.mockRejectedValueOnce(new Error('network failure'));

      await newService.downloadPreche(preche);

      expect(newService.isDownloaded(preche)).toBe(false);
      expect(consoleError).toHaveBeenCalled();
    });

    it('should return the cached blob when the file exists', async () => {
      cache.entries.set(preche.audioUrl, cachedBlob);

      await expect(service.getCachedAudio(preche)).resolves.toEqual({
        status: 'found',
        blob: cachedBlob,
      });
    });

    it('should report a missing entry when the file is absent from cache', async () => {
      await expect(service.getCachedAudio(preche)).resolves.toEqual({ status: 'missing' });
    });

    it('should report unavailable when the cache cannot be read', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      open.mockRejectedValueOnce(new Error('cache error'));

      await expect(service.getCachedAudio(preche)).resolves.toEqual({ status: 'unavailable' });
      expect(consoleError).toHaveBeenCalled();
    });

    it('should report unavailable when the response blob cannot be read', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      cache.match.mockResolvedValueOnce({
        blob: async () => {
          throw new Error('blob failure');
        },
      } as unknown as Response);

      await expect(service.getCachedAudio(preche)).resolves.toEqual({ status: 'unavailable' });
      expect(consoleError).toHaveBeenCalled();
    });

    it('should remove the cached file and the local entry', async () => {
      await service.downloadPreche(preche);
      expect(cache.entries.has(preche.audioUrl)).toBe(true);

      await service.removeDownload(preche);

      expect(cache.delete).toHaveBeenCalledWith(preche.audioUrl);
      expect(cache.entries.has(preche.audioUrl)).toBe(false);
      expect(service.isDownloaded(preche)).toBe(false);
      expect(service.listPrecheDownloaded()).toEqual([]);
    });

    it('should not announce a download when localStorage.setItem fails', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('quota exceeded');
      });

      await expect(service.downloadPreche(preche)).resolves.toBeUndefined();

      expect(service.isDownloaded(preche)).toBe(false);
      expect(await firstValueFrom(service.downloadedPreche$)).toEqual([]);
      // Le fichier orphelin est retiré du cache pour rester cohérent.
      expect(cache.entries.has(preche.audioUrl)).toBe(false);
      expect(cache.delete).toHaveBeenCalledWith(preche.audioUrl);
      expect(consoleError).toHaveBeenCalled();
    });

    it('should keep the existing downloads coherent when setItem fails for a new one', async () => {
      localStorage.setItem('warate_downloads', JSON.stringify([preche]));
      const newService = new DownloadService();
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('quota exceeded');
      });

      await expect(newService.downloadPreche(precheB)).resolves.toBeUndefined();

      expect(newService.isDownloaded(preche)).toBe(true);
      expect(newService.isDownloaded(precheB)).toBe(false);
      expect(await firstValueFrom(newService.downloadedPreche$)).toEqual([preche]);
      expect(cache.entries.has(precheB.audioUrl)).toBe(false);
      expect(consoleError).toHaveBeenCalled();
    });

    it('should remove the download from memory and cache when setItem fails', async () => {
      await service.downloadPreche(preche);
      expect(service.isDownloaded(preche)).toBe(true);

      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('quota exceeded');
      });

      await expect(service.removeDownload(preche)).resolves.toBeUndefined();

      expect(cache.entries.has(preche.audioUrl)).toBe(false);
      expect(service.isDownloaded(preche)).toBe(false);
      expect(await firstValueFrom(service.downloadedPreche$)).toEqual([]);
      expect(consoleError).toHaveBeenCalled();
    });

    it('should not reject when cleanup after a cache failure also fails to persist', async () => {
      localStorage.setItem('warate_downloads', JSON.stringify([preche]));
      const newService = new DownloadService();
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      cache.add.mockRejectedValueOnce(new Error('network failure'));
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('quota exceeded');
      });

      await expect(newService.downloadPreche(preche)).resolves.toBeUndefined();

      expect(newService.isDownloaded(preche)).toBe(false);
      expect(await firstValueFrom(newService.downloadedPreche$)).toEqual([]);
      expect(consoleError).toHaveBeenCalled();
    });

    it('should handle a localStorage read failure without throwing', () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('access denied');
      });

      const newService = new DownloadService();

      expect(newService.listPrecheDownloaded()).toEqual([]);
      expect(newService.isDownloaded(preche)).toBe(false);
      expect(consoleError).toHaveBeenCalled();
    });
  });
});
