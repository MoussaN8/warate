import { TestBed } from '@angular/core/testing';

import { AudioTrack } from '../model/audio-track.model';
import { Preche } from '../model/preche.model';
import { DownloadService } from '../services/download-service';
import { FavorisService } from '../services/favoris';
import { toAudioTrack } from './adapters/preche.adapter';
import { PrecheTrackActions } from './preche-track-actions';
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

const track = toAudioTrack(preche);

function createFavorisMock() {
  return {
    isFavoris: vi.fn((_preche: Preche): boolean => true),
    toggleFavoris: vi.fn((_preche: Preche): void => undefined),
  };
}

function createDownloadsMock() {
  return {
    isDownloaded: vi.fn((_preche: Preche): boolean => true),
    downloadPreche: vi.fn((_preche: Preche): Promise<void> => Promise.resolve()),
  };
}

describe('PrecheTrackActions', () => {
  let actions: PrecheTrackActions;
  let catalog: PrecheTrackCatalog;
  let favoris: ReturnType<typeof createFavorisMock>;
  let downloads: ReturnType<typeof createDownloadsMock>;

  beforeEach(() => {
    favoris = createFavorisMock();
    downloads = createDownloadsMock();

    TestBed.configureTestingModule({
      providers: [
        { provide: FavorisService, useValue: favoris },
        { provide: DownloadService, useValue: downloads },
      ],
    });

    actions = TestBed.inject(PrecheTrackActions);
    catalog = TestBed.inject(PrecheTrackCatalog);
  });

  afterEach(() => {
    catalog.clear();
    vi.restoreAllMocks();
  });

  describe('with the active preche in the catalog', () => {
    beforeEach(() => {
      catalog.remember(preche);
    });

    it('should delegate isFavorite with the original Preche object', () => {
      expect(actions.isFavorite(track)).toBe(true);
      expect(favoris.isFavoris).toHaveBeenCalledWith(preche);
      expect(favoris.isFavoris.mock.calls[0]?.[0]).toBe(preche);
    });

    it('should delegate toggleFavorite with the original Preche object', () => {
      actions.toggleFavorite(track);

      expect(favoris.toggleFavoris).toHaveBeenCalledTimes(1);
      expect(favoris.toggleFavoris.mock.calls[0]?.[0]).toBe(preche);
    });

    it('should delegate isDownloaded with the original Preche object', () => {
      expect(actions.isDownloaded(track)).toBe(true);
      expect(downloads.isDownloaded.mock.calls[0]?.[0]).toBe(preche);
    });

    it('should delegate download with the original Preche object', () => {
      actions.download(track);

      expect(downloads.downloadPreche).toHaveBeenCalledTimes(1);
      expect(downloads.downloadPreche.mock.calls[0]?.[0]).toBe(preche);
    });

    it('should return the promise produced by DownloadService', () => {
      const pending = Promise.resolve();
      downloads.downloadPreche.mockReturnValueOnce(pending);

      expect(actions.download(track)).toBe(pending);
    });

    it('should not warn when the track is known', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

      actions.toggleFavorite(track);
      actions.download(track);

      expect(warn).not.toHaveBeenCalled();
    });
  });

  describe('without the active preche in the catalog', () => {
    it('should return false for isFavorite without calling the service', () => {
      expect(actions.isFavorite(track)).toBe(false);
      expect(favoris.isFavoris).not.toHaveBeenCalled();
    });

    it('should return false for isDownloaded without calling the service', () => {
      expect(actions.isDownloaded(track)).toBe(false);
      expect(downloads.isDownloaded).not.toHaveBeenCalled();
    });

    it('should not write favorites and should warn', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

      expect(() => actions.toggleFavorite(track)).not.toThrow();
      expect(favoris.toggleFavoris).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledTimes(1);
    });

    it('should resolve download without calling the service', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);

      await expect(actions.download(track)).resolves.toBeUndefined();
      expect(downloads.downloadPreche).not.toHaveBeenCalled();
    });

    it('should stay silent for reads (called on every render)', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

      actions.isFavorite(track);
      actions.isDownloaded(track);

      expect(warn).not.toHaveBeenCalled();
      expect(favoris.isFavoris).not.toHaveBeenCalled();
      expect(downloads.isDownloaded).not.toHaveBeenCalled();
    });
  });

  it('should ignore a track from another library with the same id', () => {
    catalog.remember(preche);
    const khassida: AudioTrack = { ...track, library: 'khassidas' };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    expect(actions.isFavorite(khassida)).toBe(false);
    actions.toggleFavorite(khassida);

    expect(favoris.toggleFavoris).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
