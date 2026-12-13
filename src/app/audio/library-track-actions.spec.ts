import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { AudioTrack, audioTrackKey } from '../model/audio-track.model';
import { DownloadOutcome } from '../model/download-outcome.model';
import { StoredTrackDisplay } from '../model/stored-track.model';
import { DownloadService } from '../services/download-service';
import { FavorisService } from '../services/favoris';
import { LibraryTrackProjection } from './adapters/library.adapter';
import { LibraryTrackActions } from './library-track-actions';
import { LibraryTrackCatalog } from './library-track-catalog';

const khassida: LibraryTrackProjection = {
  track: {
    id: 'rec-1',
    library: 'khassidas',
    workId: 'work-1',
    audioUrl: 'https://example.com/khassida-1.mp3',
    titre: 'Le poème du matin',
    interprete: 'Ahmadou Ndiaye',
  },
  display: {
    author: 'Cheikh Ahmadou Bamba',
    category: 'Panégyrique',
    duration: '10:00',
    recordingLabel: 'Version intégrale',
  },
};

/** Même identifiant, autre bibliothèque : l'identité doit rester composite. */
const taissirSameId: LibraryTrackProjection = {
  track: {
    id: 'rec-1',
    library: 'taissir',
    workId: 'work-2',
    audioUrl: 'https://example.com/taissir-1.mp3',
    titre: 'Tafsir de la sourate Al-Fatiha',
    interprete: 'Fatou Sow',
  },
  display: {
    author: 'Cheikh Abdoul Aziz Sy',
    category: 'Tafsir',
  },
};

/** Deuxième récitation de la même œuvre, avec un identifiant distinct. */
const otherKhassidaRecording: LibraryTrackProjection = {
  track: {
    ...khassida.track,
    id: 'rec-2',
    audioUrl: 'https://example.com/khassida-2.mp3',
  },
  display: khassida.display,
};

function completed(track: AudioTrack): DownloadOutcome {
  return {
    status: 'completed',
    trackKey: audioTrackKey(track),
    audioUrl: track.audioUrl,
    loaded: 1,
    total: 1,
    bytes: 1,
  };
}

function createFavorisMock() {
  const favoriteKeys = signal<ReadonlySet<string>>(new Set<string>());

  return {
    favoriteKeys,
    isTrackFavorite: vi.fn((track: Pick<AudioTrack, 'library' | 'id'>): boolean =>
      favoriteKeys().has(audioTrackKey(track)),
    ),
    toggleTrack: vi.fn((track: AudioTrack, display?: StoredTrackDisplay): void => {
      const key = audioTrackKey(track);
      const next = new Set(favoriteKeys());

      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }

      favoriteKeys.set(next);
      void display;
    }),
  };
}

function createDownloadsMock() {
  const downloadedKeys = signal<ReadonlySet<string>>(new Set<string>());

  return {
    downloadedKeys,
    isTrackDownloaded: vi.fn((track: Pick<AudioTrack, 'library' | 'id'>): boolean =>
      downloadedKeys().has(audioTrackKey(track)),
    ),
    downloadTrack: vi.fn((track: AudioTrack, _display?: StoredTrackDisplay) =>
      Promise.resolve(completed(track)),
    ),
  };
}

describe('LibraryTrackActions', () => {
  let actions: LibraryTrackActions;
  let catalog: LibraryTrackCatalog;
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

    actions = TestBed.inject(LibraryTrackActions);
    catalog = TestBed.inject(LibraryTrackCatalog);
  });

  afterEach(() => {
    catalog.clear();
    vi.restoreAllMocks();
  });

  describe('with the active projection in the catalog', () => {
    beforeEach(() => {
      catalog.remember(khassida);
    });

    it('should read the favorite state with the composite key', () => {
      expect(actions.isFavorite(khassida.track)).toBe(false);

      favoris.favoriteKeys.set(new Set([audioTrackKey(khassida.track)]));

      expect(actions.isFavorite(khassida.track)).toBe(true);
    });

    it('should delegate toggleFavorite with the projection track and display', () => {
      actions.toggleFavorite(khassida.track);

      expect(favoris.toggleTrack).toHaveBeenCalledTimes(1);
      expect(favoris.toggleTrack.mock.calls[0]?.[0]).toBe(khassida.track);
      expect(favoris.toggleTrack.mock.calls[0]?.[1]).toBe(khassida.display);
      expect(actions.isFavorite(khassida.track)).toBe(true);

      actions.toggleFavorite(khassida.track);

      expect(favoris.toggleTrack).toHaveBeenCalledTimes(2);
      expect(actions.isFavorite(khassida.track)).toBe(false);
    });

    it('should expose a reactive favorite signal', () => {
      const favorite = actions.isFavoriteSignal(khassida.track);

      expect(favorite()).toBe(false);

      favoris.favoriteKeys.set(new Set([audioTrackKey(khassida.track)]));

      expect(favorite()).toBe(true);

      favoris.favoriteKeys.set(new Set());

      expect(favorite()).toBe(false);
    });

    it('should read the downloaded state through DownloadService', () => {
      expect(actions.isDownloaded(khassida.track)).toBe(false);

      downloads.downloadedKeys.set(new Set([audioTrackKey(khassida.track)]));

      expect(actions.isDownloaded(khassida.track)).toBe(true);
      expect(downloads.isTrackDownloaded).toHaveBeenCalledWith(khassida.track);
    });

    it('should expose a reactive downloaded signal', () => {
      const downloaded = actions.isDownloadedSignal(khassida.track);

      expect(downloaded()).toBe(false);

      downloads.downloadedKeys.set(new Set([audioTrackKey(khassida.track)]));

      expect(downloaded()).toBe(true);
    });

    it('should delegate download with the projection track and display', async () => {
      const outcome = await actions.download(khassida.track);

      expect(downloads.downloadTrack).toHaveBeenCalledTimes(1);
      expect(downloads.downloadTrack.mock.calls[0]?.[0]).toBe(khassida.track);
      expect(downloads.downloadTrack.mock.calls[0]?.[1]).toBe(khassida.display);
      expect(outcome).toMatchObject({
        status: 'completed',
        trackKey: audioTrackKey(khassida.track),
      });
    });

    it('should return the promise produced by DownloadService', () => {
      const pending = Promise.resolve(completed(khassida.track));
      downloads.downloadTrack.mockReturnValueOnce(pending);

      expect(actions.download(khassida.track)).toBe(pending);
    });

    it('should not warn when the track is known', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

      actions.toggleFavorite(khassida.track);
      void actions.download(khassida.track);

      expect(warn).not.toHaveBeenCalled();
    });

    it('should keep two recordings of the same work independent', () => {
      const firstKey = audioTrackKey(khassida.track);
      const secondKey = audioTrackKey(otherKhassidaRecording.track);

      expect(firstKey).not.toBe(secondKey);
      favoris.favoriteKeys.set(new Set([firstKey]));

      // Seule la projection active est connue du catalogue : l'autre
      // récitation reste « inconnue » côté actions, sans jamais être confondue
      // avec la première.
      catalog.remember(otherKhassidaRecording);

      expect(actions.isFavorite(otherKhassidaRecording.track)).toBe(false);
      expect(actions.isFavoriteSignal(otherKhassidaRecording.track)()).toBe(false);
      expect(actions.isFavorite(khassida.track)).toBe(false);
      expect(actions.isFavoriteSignal(khassida.track)()).toBe(false);

      actions.toggleFavorite(otherKhassidaRecording.track);

      expect(actions.isFavorite(otherKhassidaRecording.track)).toBe(true);
      expect(actions.isFavoriteSignal(otherKhassidaRecording.track)()).toBe(true);

      catalog.remember(khassida);

      expect(actions.isFavorite(khassida.track)).toBe(true);
      expect(actions.isFavoriteSignal(khassida.track)()).toBe(true);
      expect(actions.isFavorite(otherKhassidaRecording.track)).toBe(false);
    });

    it('should never confuse the same id in another library', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      favoris.favoriteKeys.set(new Set([audioTrackKey(khassida.track)]));

      expect(actions.isFavorite(taissirSameId.track)).toBe(false);
      expect(actions.isFavoriteSignal(taissirSameId.track)()).toBe(false);
      expect(actions.isDownloaded(taissirSameId.track)).toBe(false);
      expect(actions.isDownloadedSignal(taissirSameId.track)()).toBe(false);

      actions.toggleFavorite(taissirSameId.track);

      expect(favoris.toggleTrack).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledTimes(1);
    });

    it('should serve Taissir through the same implementation', async () => {
      catalog.remember(taissirSameId);

      actions.toggleFavorite(taissirSameId.track);

      expect(favoris.toggleTrack).toHaveBeenCalledWith(taissirSameId.track, taissirSameId.display);
      expect(actions.isFavorite(taissirSameId.track)).toBe(true);

      await actions.download(taissirSameId.track);

      expect(downloads.downloadTrack).toHaveBeenCalledWith(
        taissirSameId.track,
        taissirSameId.display,
      );
    });
  });

  describe('without the active projection in the catalog', () => {
    it('should return false for isFavorite without calling the service', () => {
      expect(actions.isFavorite(khassida.track)).toBe(false);
      expect(favoris.isTrackFavorite).not.toHaveBeenCalled();
    });

    it('should return false for isDownloaded without calling the service', () => {
      expect(actions.isDownloaded(khassida.track)).toBe(false);
      expect(downloads.isTrackDownloaded).not.toHaveBeenCalled();
    });

    it('should keep the favorite signal false even if the key is stored', () => {
      favoris.favoriteKeys.set(new Set([audioTrackKey(khassida.track)]));

      expect(actions.isFavoriteSignal(khassida.track)()).toBe(false);
    });

    it('should keep the downloaded signal false even if the key is stored', () => {
      downloads.downloadedKeys.set(new Set([audioTrackKey(khassida.track)]));

      expect(actions.isDownloadedSignal(khassida.track)()).toBe(false);
    });

    it('should not write favorites and should warn', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

      expect(() => actions.toggleFavorite(khassida.track)).not.toThrow();
      expect(favoris.toggleTrack).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledTimes(1);
    });

    it('should return a typed missing-track failure without calling the service', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);

      await expect(actions.download(khassida.track)).resolves.toMatchObject({
        status: 'failed',
        code: 'missing-track',
        trackKey: audioTrackKey(khassida.track),
        audioUrl: khassida.track.audioUrl,
        canRetry: false,
      });
      expect(downloads.downloadTrack).not.toHaveBeenCalled();
    });

    it('should stay silent for reads', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

      actions.isFavorite(khassida.track);
      actions.isDownloaded(khassida.track);
      actions.isFavoriteSignal(khassida.track)();
      actions.isDownloadedSignal(khassida.track)();

      expect(warn).not.toHaveBeenCalled();
      expect(favoris.isTrackFavorite).not.toHaveBeenCalled();
      expect(downloads.isTrackDownloaded).not.toHaveBeenCalled();
    });
  });
});
