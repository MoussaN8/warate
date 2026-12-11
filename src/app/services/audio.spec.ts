import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';

import { Preche } from '../model/preche.model';
import { AudioTrack, audioTrackKey } from '../model/audio-track.model';
import { toAudioTrack } from '../audio/adapters/preche.adapter';
import { AudioOfflineLookup, AudioOfflineSource } from '../audio/audio-offline-source';
import { AudioOfflineSources } from '../audio/audio-offline-sources';
import { AUDIO_ELEMENT, AudioError, AudioService } from './audio';
import { CachedAudioLookup, DownloadService } from './download-service';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return { promise, resolve, reject };
}

async function flushPromises(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await Promise.resolve();
  }
}

/**
 * Remplace HTMLAudioElement dans les tests.
 *
 * jsdom n'implémente ni play(), ni pause(), ni load(), et n'émet aucun
 * événement média. Ce fake contrôle explicitement les promesses et les
 * événements, tout en appelant les handlers `on...` comme le ferait le
 * navigateur.
 */
class FakeAudioElement extends EventTarget {
  src = '';
  currentTime = 0;
  duration = Number.NaN;
  paused = true;
  ended = false;
  error: MediaError | null = null;

  private pendingPlayPromises: Deferred<void>[] = [];

  load = vi.fn();

  play = vi.fn(() => {
    this.paused = false;
    const pending = this.pendingPlayPromises.shift();
    return pending ? pending.promise : Promise.resolve();
  });

  pause = vi.fn(() => {
    this.paused = true;
  });

  removeAttribute = vi.fn((name: string) => {
    if (name === 'src') {
      this.src = '';
    }
  });

  onplay: ((event: Event) => void) | null = null;
  onplaying: ((event: Event) => void) | null = null;
  onpause: ((event: Event) => void) | null = null;
  onwaiting: ((event: Event) => void) | null = null;
  onended: ((event: Event) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  ontimeupdate: ((event: Event) => void) | null = null;
  onloadedmetadata: ((event: Event) => void) | null = null;
  ondurationchange: ((event: Event) => void) | null = null;

  queuePlayPromise(): Deferred<void> {
    const deferred = createDeferred<void>();
    this.pendingPlayPromises.push(deferred);
    return deferred;
  }

  emit(type: string): void {
    const event = new Event(type);
    const handler = (this as unknown as Record<string, unknown>)[`on${type}`];

    if (typeof handler === 'function') {
      (handler as (event: Event) => void).call(this, event);
    }

    this.dispatchEvent(event);
  }
}

class FakeMediaMetadata {
  title = '';
  artist = '';
  album = '';
  artwork: MediaImage[] = [];

  constructor(init: MediaMetadataInit = {}) {
    Object.assign(this, init);
  }
}

type MediaHandler = ((details: MediaSessionActionDetails) => void) | null;

class FakeMediaSession {
  metadata: FakeMediaMetadata | null = null;
  playbackState: MediaSessionPlaybackState = 'none';
  handlers = new Map<MediaSessionAction, MediaHandler>();

  setActionHandler = vi.fn((action: MediaSessionAction, handler: MediaHandler) => {
    // Comme le navigateur, passer null retire le handler.
    if (handler === null) {
      this.handlers.delete(action);
    } else {
      this.handlers.set(action, handler);
    }
  });

  setPositionState = vi.fn();
}

let originalMediaSessionDescriptor: PropertyDescriptor | undefined;

function installMediaSession(): FakeMediaSession {
  const mediaSession = new FakeMediaSession();
  originalMediaSessionDescriptor = Object.getOwnPropertyDescriptor(navigator, 'mediaSession');

  Object.defineProperty(navigator, 'mediaSession', {
    configurable: true,
    value: mediaSession,
  });
  vi.stubGlobal('MediaMetadata', FakeMediaMetadata);

  return mediaSession;
}

function restoreMediaSession(): void {
  if (originalMediaSessionDescriptor) {
    Object.defineProperty(navigator, 'mediaSession', originalMediaSessionDescriptor);
  } else {
    Reflect.deleteProperty(navigator, 'mediaSession');
  }

  originalMediaSessionDescriptor = undefined;
  vi.unstubAllGlobals();
}

class FakeDownloadService {
  isDownloaded = vi.fn((_preche: Preche): boolean => false);

  isTrackDownloaded = vi.fn((_track: Pick<AudioTrack, 'library' | 'id'>): boolean => false);

  getCachedAudio = vi.fn(async (_preche: Preche): Promise<CachedAudioLookup> => ({
    status: 'unavailable',
  }));

  removeDownload = vi.fn(async (_preche: Preche): Promise<void> => undefined);

  removeTrack = vi.fn(async (_track: AudioTrack): Promise<void> => undefined);
}

let originalCreateObjectUrl: PropertyDescriptor | undefined;
let originalRevokeObjectUrl: PropertyDescriptor | undefined;

function installObjectUrlSupport(): {
  create: ReturnType<typeof vi.fn>;
  revoke: ReturnType<typeof vi.fn>;
} {
  originalCreateObjectUrl = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
  originalRevokeObjectUrl = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');

  let counter = 0;
  const create = vi.fn(() => `blob:warate-${++counter}`);
  const revoke = vi.fn();

  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    writable: true,
    value: create,
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    writable: true,
    value: revoke,
  });

  return { create, revoke };
}

function restoreObjectUrlSupport(): void {
  if (originalCreateObjectUrl) {
    Object.defineProperty(URL, 'createObjectURL', originalCreateObjectUrl);
  } else {
    Reflect.deleteProperty(URL, 'createObjectURL');
  }

  if (originalRevokeObjectUrl) {
    Object.defineProperty(URL, 'revokeObjectURL', originalRevokeObjectUrl);
  } else {
    Reflect.deleteProperty(URL, 'revokeObjectURL');
  }

  originalCreateObjectUrl = undefined;
  originalRevokeObjectUrl = undefined;
}

const precheA: Preche = {
  id: 'preche-a',
  audioUrl: 'https://example.com/audio-a.mp3',
  duree: '10:00',
  imageUrl: 'https://example.com/image-a.jpg',
  oustaz: 'Oustaz A',
  theme: 'Theme A',
  titre: 'Preche A',
};

const precheB: Preche = {
  id: 'preche-b',
  audioUrl: 'https://example.com/audio-b.mp3',
  duree: '20:00',
  imageUrl: 'https://example.com/image-b.jpg',
  oustaz: 'Oustaz B',
  theme: 'Theme B',
  titre: 'Preche B',
};

const trackA: AudioTrack = toAudioTrack(precheA);
const trackB: AudioTrack = toAudioTrack(precheB);

describe('AudioService', () => {
  let service: AudioService;
  let audio: FakeAudioElement;
  let mediaSession: FakeMediaSession;
  let downloadService: FakeDownloadService;
  let objectUrl: { create: ReturnType<typeof vi.fn>; revoke: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    localStorage.clear();
    audio = new FakeAudioElement();
    mediaSession = installMediaSession();
    downloadService = new FakeDownloadService();
    objectUrl = installObjectUrlSupport();

    TestBed.configureTestingModule({
      providers: [
        { provide: AUDIO_ELEMENT, useValue: audio },
        { provide: DownloadService, useValue: downloadService },
      ],
    });
    service = TestBed.inject(AudioService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    restoreObjectUrlSupport();
    restoreMediaSession();
    localStorage.clear();
  });

  describe('Tests de caractérisation du comportement actuel', () => {
    it('should be created', () => {
      expect(service).toBeTruthy();
    });

    it('should start without a current track and not playing', async () => {
      expect(await firstValueFrom(service.currentTrack$)).toBeNull();
      expect(await firstValueFrom(service.isPlaying$)).toBe(false);
      expect(await firstValueFrom(service.currentTime$)).toBe(0);
      expect(await firstValueFrom(service.duration$)).toBe(0);
    });

    it('should initialize the audio element and Media Session on playTrack', async () => {
      service.playTrack(trackA);

      expect(service.getCurrentTrack()).toBe(trackA);
      expect(audio.src).toBe(precheA.audioUrl);
      expect(audio.load).toHaveBeenCalledTimes(1);
      expect(audio.play).toHaveBeenCalledTimes(1);
      expect(mediaSession.metadata).toMatchObject({
        title: trackA.titre,
        artist: trackA.interprete,
        album: 'Prêches',
      });
      expect(mediaSession.handlers.has('play')).toBe(true);
      expect(mediaSession.handlers.has('pause')).toBe(true);

      await flushPromises();

      expect(await firstValueFrom(service.isPlaying$)).toBe(true);
    });

    it('should toggle playback when the same track is selected again', async () => {
      service.playTrack(trackA);
      await flushPromises();

      service.playTrack(trackA);

      expect(audio.play).toHaveBeenCalledTimes(1);
      expect(audio.pause).toHaveBeenCalledTimes(1);
      expect(audio.src).toBe(precheA.audioUrl);
      expect(await firstValueFrom(service.isPlaying$)).toBe(false);
    });

    it('should use the track artwork without guessing its size or type', () => {
      service.playTrack(trackA);

      expect(mediaSession.metadata?.artwork).toEqual([{ src: trackA.imageUrl }]);
    });

    it('should use /logo.png as Media Session artwork fallback', () => {
      service.playTrack({ ...trackA, imageUrl: undefined });

      expect(mediaSession.metadata?.artwork).toEqual([
        { src: '/logo.png', sizes: '1248x864', type: 'image/png' },
      ]);
    });

    it('should replace the source when another track is selected', () => {
      service.playTrack(trackA);
      audio.currentTime = 50;
      audio.duration = 120;
      audio.emit('timeupdate');
      audio.emit('loadedmetadata');

      service.playTrack(trackB);

      expect(service.getCurrentTrack()).toBe(trackB);
      expect(audio.src).toBe(precheB.audioUrl);
      expect(audio.load).toHaveBeenCalledTimes(2);
      expect(mediaSession.metadata).toMatchObject({ title: precheB.titre });
    });

    describe('Identité générique de la piste', () => {
      it('should expose isCurrentTrack() for the current track', () => {
        service.playTrack(trackA);

        expect(service.isCurrentTrack(trackA)).toBe(true);
        expect(service.isCurrentTrack(trackB)).toBe(false);
      });

      it('should return false when no track is loaded', () => {
        expect(service.isCurrentTrack(trackA)).toBe(false);
      });

      it('should return false after stop()', () => {
        service.playTrack(trackA);
        service.stop();

        expect(service.isCurrentTrack(trackA)).toBe(false);
      });

      it('should distinguish two libraries sharing the same id', () => {
        const khassida: AudioTrack = { ...trackA, library: 'khassidas' };

        service.playTrack(trackA);

        expect(service.isCurrentTrack(khassida)).toBe(false);
      });

      it('should start a new track instead of toggling when only the id matches', () => {
        const khassida: AudioTrack = { ...trackA, library: 'khassidas' };

        service.playTrack(trackA);
        service.playTrack(khassida);

        expect(service.getCurrentTrack()).toBe(khassida);
        expect(audio.play).toHaveBeenCalledTimes(2);
        expect(audio.pause).toHaveBeenCalledTimes(1);
      });

      it('should set the Media Session album according to the library', () => {
        service.playTrack({ ...trackA, library: 'khassidas' });
        expect(mediaSession.metadata).toMatchObject({ album: 'Khassidas' });

        service.playTrack({ ...trackA, library: 'taissir' });
        expect(mediaSession.metadata).toMatchObject({ album: 'Taissir' });
      });

      it('should use the remote URL when the library track is not downloaded', () => {
        const khassida: AudioTrack = { ...trackA, library: 'khassidas' };

        service.playTrack(khassida);

        expect(audio.src).toBe(khassida.audioUrl);
        expect(downloadService.isTrackDownloaded).toHaveBeenCalledWith(khassida);
        expect(downloadService.getCachedAudio).not.toHaveBeenCalled();
        expect(objectUrl.create).not.toHaveBeenCalled();
      });
    });

    it('should set isPlaying to true when play resolves', async () => {
      service.playTrack(trackA);
      await flushPromises();

      expect(await firstValueFrom(service.isPlaying$)).toBe(true);
    });

    it('should keep the current track when play is rejected', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const play = audio.queuePlayPromise();

      service.playTrack(trackA);
      play.reject(new Error('play blocked'));
      await flushPromises();

      expect(service.getCurrentTrack()).toBe(trackA);
      expect(await firstValueFrom(service.isPlaying$)).toBe(false);
      expect(consoleError).toHaveBeenCalled();
    });

    it('should reset the playback state on stop', async () => {
      service.playTrack(trackA);
      await flushPromises();

      service.stop();

      expect(audio.pause).toHaveBeenCalled();
      expect(service.getCurrentTrack()).toBeNull();
      expect(await firstValueFrom(service.isPlaying$)).toBe(false);
      expect(await firstValueFrom(service.currentTime$)).toBe(0);
      expect(await firstValueFrom(service.duration$)).toBe(0);
      expect(audio.currentTime).toBe(0);
    });

    it('should set isPlaying to false on ended', async () => {
      service.playTrack(trackA);
      await flushPromises();
      expect(await firstValueFrom(service.isPlaying$)).toBe(true);

      audio.emit('ended');

      expect(await firstValueFrom(service.isPlaying$)).toBe(false);
    });

    it('should handle audio errors by stopping the playing state', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      service.playTrack(trackA);
      await flushPromises();

      audio.error = { code: 2, message: 'Network error' } as MediaError;
      audio.emit('error');

      expect(await firstValueFrom(service.isPlaying$)).toBe(false);
      expect(service.getCurrentTrack()).toBe(trackA);
      expect(consoleError).toHaveBeenCalled();
    });

    it('should update current time on timeupdate and duration on loadedmetadata', async () => {
      audio.currentTime = 42;
      audio.emit('timeupdate');

      expect(await firstValueFrom(service.currentTime$)).toBe(42);

      audio.duration = 180;
      audio.emit('loadedmetadata');

      expect(await firstValueFrom(service.duration$)).toBe(180);
    });

    it('should seek with seekTo', () => {
      service.seekTo(42);

      expect(audio.currentTime).toBe(42);
    });

    it('should reset time and duration when switching tracks', async () => {
      service.playTrack(trackA);
      audio.currentTime = 50;
      audio.duration = 120;
      audio.emit('timeupdate');
      audio.emit('loadedmetadata');

      service.playTrack(trackB);

      // Nouveau comportement (B5) : la progression repart de zéro.
      expect(await firstValueFrom(service.currentTime$)).toBe(0);
      expect(await firstValueFrom(service.duration$)).toBe(0);
    });

    it('should not throw when Media Session is unavailable', () => {
      Reflect.deleteProperty(navigator, 'mediaSession');

      expect('mediaSession' in navigator).toBe(false);
      expect(() => service.playTrack(trackA)).not.toThrow();
    });

    it('should clear the source and Media Session after stop', async () => {
      service.playTrack(trackA);
      await flushPromises();

      service.stop();

      // Nouveau comportement (B2) : stop() purge la source et Media Session.
      expect(audio.src).toBe('');
      expect(mediaSession.metadata).toBeNull();
      expect(mediaSession.handlers.size).toBe(0);
      expect(mediaSession.playbackState).toBe('none');
    });

    it('should set isPlaying false when Media Session pauses', async () => {
      service.playTrack(trackA);
      await flushPromises();
      expect(await firstValueFrom(service.isPlaying$)).toBe(true);

      mediaSession.handlers.get('pause')?.({ action: 'pause' } as MediaSessionActionDetails);

      expect(audio.pause).toHaveBeenCalled();
      // Nouveau comportement (B1) : le handler synchronise isPlaying$.
      expect(await firstValueFrom(service.isPlaying$)).toBe(false);
    });
  });

  describe('Lecture hors ligne (B6)', () => {
    it('should use a local Blob source when the downloaded preche exists in cache', async () => {
      const blob = new Blob(['audio-a']);
      downloadService.isDownloaded.mockReturnValue(true);
      downloadService.getCachedAudio.mockResolvedValue({ status: 'found', blob });

      service.playTrack(trackA);
      await flushPromises();

      expect(downloadService.getCachedAudio).toHaveBeenCalledWith(
        expect.objectContaining({ id: precheA.id, audioUrl: precheA.audioUrl }),
      );
      expect(objectUrl.create).toHaveBeenCalledWith(blob);
      expect(audio.src).toBe('blob:warate-1');
      expect(audio.load).toHaveBeenCalledTimes(1);
      expect(audio.play).toHaveBeenCalledTimes(1);
      expect(objectUrl.revoke).not.toHaveBeenCalled();
    });

    it('should use the remote URL when the preche is not downloaded', () => {
      downloadService.isDownloaded.mockReturnValue(false);

      service.playTrack(trackA);

      expect(downloadService.getCachedAudio).not.toHaveBeenCalled();
      expect(objectUrl.create).not.toHaveBeenCalled();
      expect(audio.src).toBe(precheA.audioUrl);
    });

    it('should fall back to remote and purge stale metadata when the cache entry is missing', async () => {
      downloadService.isDownloaded.mockReturnValue(true);
      downloadService.getCachedAudio.mockResolvedValue({ status: 'missing' });

      service.playTrack(trackA);
      await flushPromises();

      expect(objectUrl.create).not.toHaveBeenCalled();
      expect(audio.src).toBe(precheA.audioUrl);
      expect(downloadService.removeDownload).toHaveBeenCalledWith(
        expect.objectContaining({ id: precheA.id, audioUrl: precheA.audioUrl }),
      );
    });

    it('should fall back to remote without purging when the cache entry is invalid', async () => {
      downloadService.isDownloaded.mockReturnValue(true);
      downloadService.getCachedAudio.mockResolvedValue({ status: 'invalid' });

      service.playTrack(trackA);
      await flushPromises();

      expect(objectUrl.create).not.toHaveBeenCalled();
      expect(audio.src).toBe(precheA.audioUrl);
      expect(downloadService.removeDownload).not.toHaveBeenCalled();
    });

    it('should revoke the previous Blob URL when switching tracks', async () => {
      downloadService.isDownloaded.mockImplementation((preche) => preche.id === precheA.id);
      downloadService.getCachedAudio.mockResolvedValue({
        status: 'found',
        blob: new Blob(['audio-a']),
      });

      service.playTrack(trackA);
      await flushPromises();
      expect(audio.src).toBe('blob:warate-1');

      service.playTrack(trackB);

      expect(audio.src).toBe(precheB.audioUrl);
      expect(objectUrl.revoke).toHaveBeenCalledTimes(1);
      expect(objectUrl.revoke).toHaveBeenCalledWith('blob:warate-1');
    });

    it('should revoke the Blob URL on stop', async () => {
      downloadService.isDownloaded.mockReturnValue(true);
      downloadService.getCachedAudio.mockResolvedValue({
        status: 'found',
        blob: new Blob(['audio-a']),
      });

      service.playTrack(trackA);
      await flushPromises();
      expect(audio.src).toBe('blob:warate-1');

      service.stop();

      expect(audio.src).toBe('');
      expect(objectUrl.revoke).toHaveBeenCalledTimes(1);
      expect(objectUrl.revoke).toHaveBeenCalledWith('blob:warate-1');
    });

    it('should ignore a late local resolution from a previous track', async () => {
      const lookupA = createDeferred<CachedAudioLookup>();
      const lookupB = createDeferred<CachedAudioLookup>();

      downloadService.isDownloaded.mockReturnValue(true);
      downloadService.getCachedAudio.mockImplementation((preche) =>
        preche.id === precheA.id ? lookupA.promise : lookupB.promise,
      );

      service.playTrack(trackA);
      service.playTrack(trackB);

      lookupB.resolve({ status: 'found', blob: new Blob(['audio-b']) });
      await flushPromises();
      const sourceB = audio.src;
      expect(sourceB).toBe('blob:warate-1');

      lookupA.resolve({ status: 'found', blob: new Blob(['audio-a']) });
      await flushPromises();

      expect(audio.src).toBe(sourceB);
      expect(objectUrl.create).toHaveBeenCalledTimes(1);
      expect(objectUrl.revoke).not.toHaveBeenCalled();
    });

    it('should not apply a late local resolution after stop', async () => {
      const lookup = createDeferred<CachedAudioLookup>();
      downloadService.isDownloaded.mockReturnValue(true);
      downloadService.getCachedAudio.mockReturnValue(lookup.promise);

      service.playTrack(trackA);
      service.stop();

      lookup.resolve({ status: 'found', blob: new Blob(['audio-a']) });
      await flushPromises();

      expect(audio.src).toBe('');
      expect(objectUrl.create).not.toHaveBeenCalled();
    });

    it('should fall back to remote when the cache lookup fails', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      downloadService.isDownloaded.mockReturnValue(true);
      downloadService.getCachedAudio.mockRejectedValue(new Error('cache failure'));

      service.playTrack(trackA);
      await flushPromises();

      expect(objectUrl.create).not.toHaveBeenCalled();
      expect(audio.src).toBe(precheA.audioUrl);
      expect(consoleError).toHaveBeenCalled();
    });

    it('should fall back to remote when object URLs are unavailable', async () => {
      Reflect.deleteProperty(URL, 'createObjectURL');
      downloadService.isDownloaded.mockReturnValue(true);
      downloadService.getCachedAudio.mockResolvedValue({
        status: 'found',
        blob: new Blob(['audio-a']),
      });

      service.playTrack(trackA);
      await flushPromises();

      expect(audio.src).toBe(precheA.audioUrl);
      expect(audio.play).toHaveBeenCalled();
    });
  });

  describe('Tests cibles B1-B5', () => {
    it('[B1] should set isPlaying to true when the audio emits play', async () => {
      audio.emit('play');

      expect(await firstValueFrom(service.isPlaying$)).toBe(true);
    });

    it('[B1] should set isPlaying to false when the audio emits pause', async () => {
      service.playTrack(trackA);
      await flushPromises();
      audio.paused = true;

      audio.emit('pause');

      expect(await firstValueFrom(service.isPlaying$)).toBe(false);
    });

    it('[B1] should synchronize isPlaying when Media Session pauses', async () => {
      service.playTrack(trackA);
      await flushPromises();

      mediaSession.handlers.get('pause')?.({ action: 'pause' } as MediaSessionActionDetails);

      expect(await firstValueFrom(service.isPlaying$)).toBe(false);
    });

    it('[B1] should synchronize isPlaying when Media Session plays', async () => {
      service.playTrack(trackA);
      await flushPromises();

      // Mettre en pause sans appeler stop(), afin que le handler média reste actif.
      service.playTrack(trackA);
      expect(await firstValueFrom(service.isPlaying$)).toBe(false);

      audio.play.mockClear();

      mediaSession.handlers.get('play')?.({ action: 'play' } as MediaSessionActionDetails);
      await flushPromises();

      expect(audio.play).toHaveBeenCalled();
      expect(await firstValueFrom(service.isPlaying$)).toBe(true);
    });

    it('[B2] should clear the audio source on stop', () => {
      service.playTrack(trackA);

      service.stop();

      expect(audio.src).toBe('');
    });

    it('[B2] should clear Media Session metadata and handlers on stop', () => {
      service.playTrack(trackA);

      service.stop();

      expect(mediaSession.metadata).toBeNull();
      expect(mediaSession.handlers.size).toBe(0);
      expect(mediaSession.playbackState).toBe('none');
    });

    it('[B2] should not restart the old source from a stale Media Session handler', () => {
      service.playTrack(trackA);
      const playHandler = mediaSession.handlers.get('play');
      service.stop();
      audio.play.mockClear();

      playHandler?.({ action: 'play' } as MediaSessionActionDetails);

      expect(audio.play).not.toHaveBeenCalled();
    });

    it('[B3] should not announce playback while play is pending', async () => {
      audio.src = precheA.audioUrl;
      audio.paused = true;
      const play = audio.queuePlayPromise();

      service.togglePlayPause();

      expect(await firstValueFrom(service.isPlaying$)).toBe(false);

      play.resolve();
      await flushPromises();
    });

    it('[B3] should stay paused when play rejects from togglePlayPause', async () => {
      audio.src = precheA.audioUrl;
      audio.paused = true;
      const play = audio.queuePlayPromise();
      const handledRejection = play.promise.catch(() => undefined);

      service.togglePlayPause();
      play.reject(new Error('play blocked'));
      await handledRejection;
      await flushPromises();

      expect(await firstValueFrom(service.isPlaying$)).toBe(false);
    });

    it('[B4] should ignore a late rejection from a previous track', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const playA = audio.queuePlayPromise();
      const playB = audio.queuePlayPromise();

      service.playTrack(trackA);
      service.playTrack(trackB);
      playB.resolve();
      await flushPromises();
      expect(await firstValueFrom(service.isPlaying$)).toBe(true);

      playA.reject(new Error('previous playback aborted'));
      await flushPromises();

      expect(await firstValueFrom(service.isPlaying$)).toBe(true);
    });

    it('[B4] should ignore a late resolution from a previous track after the new one fails', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const playA = audio.queuePlayPromise();
      const playB = audio.queuePlayPromise();

      service.playTrack(trackA);
      service.playTrack(trackB);
      playB.reject(new Error('current playback failed'));
      await flushPromises();
      expect(await firstValueFrom(service.isPlaying$)).toBe(false);

      playA.resolve();
      await flushPromises();

      expect(await firstValueFrom(service.isPlaying$)).toBe(false);
    });

    it('[B5] should reset currentTime and duration when starting another track', async () => {
      service.playTrack(trackA);
      await flushPromises();
      audio.currentTime = 50;
      audio.duration = 120;
      audio.emit('timeupdate');
      audio.emit('loadedmetadata');

      service.playTrack(trackB);

      expect(await firstValueFrom(service.currentTime$)).toBe(0);
      expect(await firstValueFrom(service.duration$)).toBe(0);
    });

    it('[B5] should update duration on durationchange', async () => {
      audio.duration = 300;
      audio.emit('durationchange');

      expect(await firstValueFrom(service.duration$)).toBe(300);
    });

    it('[B5] should clamp seekTo to the media duration', () => {
      audio.duration = 120;

      service.seekTo(999);

      expect(audio.currentTime).toBe(120);
    });

    it('[B5] should clamp a negative seek to 0 when the duration is known', async () => {
      audio.duration = 120;

      service.seekTo(-5);

      expect(audio.currentTime).toBe(0);
      expect(await firstValueFrom(service.currentTime$)).toBe(0);
    });

    it('[B5] should clamp a negative seek to 0 when the duration is unknown', async () => {
      audio.duration = Number.NaN;

      service.seekTo(-5);

      expect(audio.currentTime).toBe(0);
      expect(await firstValueFrom(service.currentTime$)).toBe(0);
    });

    it.each([0, Number.NaN, Infinity])(
      '[B5] should accept a positive seek when the duration is unknown (%s)',
      async (duration) => {
        audio.duration = duration;

        service.seekTo(42);

        expect(audio.currentTime).toBe(42);
        expect(await firstValueFrom(service.currentTime$)).toBe(42);
      },
    );

    it.each([Number.NaN, Infinity, -Infinity])(
      '[B5] should ignore a non-finite seek (%s) without changing the position',
      async (value) => {
        audio.currentTime = 30;
        audio.emit('timeupdate');

        service.seekTo(value);

        expect(audio.currentTime).toBe(30);
        expect(await firstValueFrom(service.currentTime$)).toBe(30);
      },
    );
  });

  describe('Gestion des erreurs audio (B7)', () => {
    function mediaError(code: number, message = 'raw browser message'): MediaError {
      return { code, message } as MediaError;
    }

    function namedError(name: string, message = 'raw failure'): Error {
      return Object.assign(new Error(message), { name });
    }

    function forceError(error: AudioError | null): void {
      const internals = service as unknown as {
        errorSubject: { next: (value: AudioError | null) => void };
      };
      internals.errorSubject.next(error);
    }

    describe('État et mapping des erreurs natives', () => {
      it('should start without an audio error', async () => {
        expect(await firstValueFrom(service.error$)).toBeNull();
      });

      it('should expose a network error for MediaError code 2', async () => {
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        service.playTrack(trackA);
        await flushPromises();

        audio.error = mediaError(2, 'Network error');
        audio.emit('error');

        const error = await firstValueFrom(service.error$);

        expect(error).toEqual({
          code: 'network',
          message: 'Impossible de charger cet audio. Vérifiez votre connexion puis réessayez.',
          trackKey: audioTrackKey(trackA),
          canRetry: true,
        });
        expect(await firstValueFrom(service.isPlaying$)).toBe(false);
        expect(error?.message).not.toContain('Network error');
        expect(error?.message).not.toContain('MediaError');
        expect(consoleError).toHaveBeenCalled();
      });

      it('should expose a decode error for MediaError code 3', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        service.playTrack(trackA);
        await flushPromises();

        audio.error = mediaError(3);
        audio.emit('error');

        expect(await firstValueFrom(service.error$)).toMatchObject({
          code: 'decode',
          trackKey: audioTrackKey(trackA),
          canRetry: false,
        });
      });

      it('should expose an unsupported error for MediaError code 4', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        service.playTrack(trackA);
        await flushPromises();

        audio.error = mediaError(4);
        audio.emit('error');

        expect(await firstValueFrom(service.error$)).toMatchObject({
          code: 'unsupported',
          trackKey: audioTrackKey(trackA),
          canRetry: false,
        });
      });

      it('should ignore MediaError code 1 (aborted)', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        service.playTrack(trackA);
        await flushPromises();

        audio.error = mediaError(1);
        audio.emit('error');

        expect(await firstValueFrom(service.error$)).toBeNull();
      });

      it('should ignore an error event without a MediaError', async () => {
        service.playTrack(trackA);
        await flushPromises();

        audio.error = null;
        audio.emit('error');

        expect(await firstValueFrom(service.error$)).toBeNull();
      });

      it('should ignore a native error during an asynchronous source resolution', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const lookup = createDeferred<CachedAudioLookup>();
        downloadService.isDownloaded.mockReturnValue(true);
        downloadService.getCachedAudio.mockReturnValue(lookup.promise);

        service.playTrack(trackA);

        audio.error = mediaError(2);
        audio.emit('error');

        expect(await firstValueFrom(service.error$)).toBeNull();

        lookup.resolve({ status: 'unavailable' });
        await flushPromises();
      });

      it('should ignore a late native error from the previous source after switching tracks', async () => {
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        service.playTrack(trackA);
        await flushPromises();

        // L'ancienne source est déjà en erreur, mais son événement `error`
        // n'a pas encore été délivré.
        audio.error = mediaError(2);

        // L'utilisateur change de piste avant la livraison de l'événement.
        service.playTrack(trackB);
        expect(await firstValueFrom(service.error$)).toBeNull();

        // L'événement tardif de l'ancienne source arrive maintenant.
        audio.emit('error');

        expect(await firstValueFrom(service.error$)).toBeNull();
        expect(consoleError).not.toHaveBeenCalled();
      });

      it('should still report a genuine error from the new source', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        service.playTrack(trackA);
        await flushPromises();

        audio.error = mediaError(2);
        service.playTrack(trackB);
        await flushPromises();

        // Nouvelle source, nouvelle erreur : elle doit être attribuée à B.
        audio.error = mediaError(3);
        audio.emit('error');

        expect(await firstValueFrom(service.error$)).toMatchObject({
          code: 'decode',
          trackKey: audioTrackKey(trackB),
          canRetry: false,
        });
      });

      it('should not expose an error after stop', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        service.playTrack(trackA);
        await flushPromises();

        audio.error = mediaError(2);
        audio.emit('error');
        expect(await firstValueFrom(service.error$)).not.toBeNull();

        service.stop();

        expect(await firstValueFrom(service.error$)).toBeNull();

        audio.error = mediaError(2);
        audio.emit('error');

        expect(await firstValueFrom(service.error$)).toBeNull();
      });
    });

    describe('Mapping des rejets de play()', () => {
      it('should map NotAllowedError to an autoplay error', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const play = audio.queuePlayPromise();

        service.playTrack(trackA);
        play.reject(namedError('NotAllowedError', 'blocked by policy'));
        await flushPromises();

        const error = await firstValueFrom(service.error$);

        expect(error).toMatchObject({
          code: 'autoplay',
          trackKey: audioTrackKey(trackA),
          canRetry: true,
        });
        expect(error?.message).toContain('bloquée par le navigateur');
        expect(error?.message).not.toContain('blocked by policy');
      });

      it('should map NotSupportedError to an unsupported error', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const play = audio.queuePlayPromise();

        service.playTrack(trackA);
        play.reject(namedError('NotSupportedError'));
        await flushPromises();

        expect(await firstValueFrom(service.error$)).toMatchObject({
          code: 'unsupported',
          canRetry: false,
        });
      });

      it('should map NotReadableError to a decode error', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const play = audio.queuePlayPromise();

        service.playTrack(trackA);
        play.reject(namedError('NotReadableError'));
        await flushPromises();

        expect(await firstValueFrom(service.error$)).toMatchObject({
          code: 'decode',
          canRetry: false,
        });
      });

      it('should ignore an AbortError', async () => {
        const play = audio.queuePlayPromise();

        service.playTrack(trackA);
        play.reject(namedError('AbortError'));
        await flushPromises();

        expect(await firstValueFrom(service.error$)).toBeNull();
      });

      it('should not expose a late rejection from a previous track', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const playA = audio.queuePlayPromise();
        const playB = audio.queuePlayPromise();

        service.playTrack(trackA);
        service.playTrack(trackB);
        playB.resolve();
        await flushPromises();

        playA.reject(namedError('NotAllowedError'));
        await flushPromises();

        expect(await firstValueFrom(service.error$)).toBeNull();
      });
    });

    describe("Cycle de vie de l'erreur", () => {
      it('should clear the error when a new track starts', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        service.playTrack(trackA);
        await flushPromises();

        audio.error = mediaError(2);
        audio.emit('error');
        expect(await firstValueFrom(service.error$)).not.toBeNull();

        service.playTrack(trackB);

        expect(await firstValueFrom(service.error$)).toBeNull();
      });

      it('should clear the error when playback succeeds', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        service.playTrack(trackA);
        await flushPromises();

        audio.error = mediaError(2);
        audio.emit('error');
        expect(await firstValueFrom(service.error$)).not.toBeNull();

        audio.emit('playing');

        expect(await firstValueFrom(service.error$)).toBeNull();
      });

      it('should clear the error on stop', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        service.playTrack(trackA);
        await flushPromises();

        audio.error = mediaError(2);
        audio.emit('error');

        service.stop();

        expect(await firstValueFrom(service.error$)).toBeNull();
      });

      it('should clear the error with clearError()', async () => {
        forceError({
          code: 'unknown',
          message: 'Erreur',
          trackKey: audioTrackKey(trackA),
          canRetry: true,
        });

        service.clearError();

        expect(await firstValueFrom(service.error$)).toBeNull();
      });

      it('should keep a single error and replace it with a new one', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        service.playTrack(trackA);
        await flushPromises();

        audio.error = mediaError(2);
        audio.emit('error');
        const first = await firstValueFrom(service.error$);

        audio.error = mediaError(3);
        audio.emit('error');
        const second = await firstValueFrom(service.error$);

        expect(first?.code).toBe('network');
        expect(second?.code).toBe('decode');
      });
    });

    describe('retry()', () => {
      it('should do nothing without a current track', () => {
        service.retry();

        expect(audio.load).not.toHaveBeenCalled();
        expect(audio.play).not.toHaveBeenCalled();
      });

      it('should do nothing without an available source', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        service.playTrack(trackA);
        await flushPromises();

        audio.error = mediaError(2);
        audio.emit('error');
        audio.src = '';
        audio.load.mockClear();
        audio.play.mockClear();

        service.retry();

        expect(audio.load).not.toHaveBeenCalled();
        expect(audio.play).not.toHaveBeenCalled();
        expect(await firstValueFrom(service.error$)).toMatchObject({ code: 'network' });
      });

      it('should do nothing without an active error', async () => {
        service.playTrack(trackA);
        await flushPromises();
        audio.load.mockClear();
        audio.play.mockClear();

        service.retry();

        expect(audio.load).not.toHaveBeenCalled();
        expect(audio.play).not.toHaveBeenCalled();
        expect(await firstValueFrom(service.error$)).toBeNull();
      });

      it('should do nothing for a non-retryable error', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        service.playTrack(trackA);
        await flushPromises();

        audio.error = mediaError(3);
        audio.emit('error');
        audio.load.mockClear();
        audio.play.mockClear();

        service.retry();

        expect(audio.load).not.toHaveBeenCalled();
        expect(audio.play).not.toHaveBeenCalled();
        expect(await firstValueFrom(service.error$)).toMatchObject({
          code: 'decode',
          canRetry: false,
        });
      });

      it('should do nothing for an error that belongs to another track', async () => {
        service.playTrack(trackA);
        await flushPromises();

        forceError({
          code: 'network',
          message: 'Erreur',
          trackKey: audioTrackKey(trackB),
          canRetry: true,
        });
        audio.load.mockClear();
        audio.play.mockClear();

        service.retry();

        expect(audio.load).not.toHaveBeenCalled();
        expect(audio.play).not.toHaveBeenCalled();
        expect(await firstValueFrom(service.error$)).not.toBeNull();
      });

      it('should reload and restart a retryable source', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        service.playTrack(trackA);
        await flushPromises();

        audio.error = mediaError(2);
        audio.emit('error');
        audio.load.mockClear();
        audio.play.mockClear();

        service.retry();

        expect(await firstValueFrom(service.error$)).toBeNull();
        expect(audio.load).toHaveBeenCalledTimes(1);
        expect(audio.play).toHaveBeenCalledTimes(1);
        expect(await firstValueFrom(service.currentTime$)).toBe(0);
        expect(await firstValueFrom(service.duration$)).toBe(0);
      });

      it('should expose a new error when retry fails', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        service.playTrack(trackA);
        await flushPromises();

        audio.error = mediaError(2);
        audio.emit('error');

        const play = audio.queuePlayPromise();
        service.retry();
        play.reject(namedError('NotAllowedError'));
        await flushPromises();

        expect(await firstValueFrom(service.error$)).toMatchObject({
          code: 'autoplay',
          canRetry: true,
        });
      });
    });

    describe('togglePlayPause() avec une erreur', () => {
      it('should retry a retryable error instead of pausing', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        service.playTrack(trackA);
        await flushPromises();

        audio.error = mediaError(2);
        audio.emit('error');
        audio.load.mockClear();
        audio.play.mockClear();
        audio.pause.mockClear();

        service.togglePlayPause();

        expect(audio.load).toHaveBeenCalledTimes(1);
        expect(audio.play).toHaveBeenCalledTimes(1);
        expect(audio.pause).not.toHaveBeenCalled();
      });

      it('should do nothing for a non-retryable error', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        service.playTrack(trackA);
        await flushPromises();

        audio.error = mediaError(4);
        audio.emit('error');
        audio.load.mockClear();
        audio.play.mockClear();
        audio.pause.mockClear();

        service.togglePlayPause();

        expect(audio.load).not.toHaveBeenCalled();
        expect(audio.play).not.toHaveBeenCalled();
        expect(audio.pause).not.toHaveBeenCalled();
        expect(await firstValueFrom(service.error$)).toMatchObject({
          code: 'unsupported',
          canRetry: false,
        });
      });

      it('should keep the normal play/pause behaviour without an error', async () => {
        audio.src = precheA.audioUrl;
        audio.paused = true;

        service.togglePlayPause();
        expect(audio.play).toHaveBeenCalledTimes(1);

        await flushPromises();
        audio.paused = false;

        service.togglePlayPause();
        expect(audio.pause).toHaveBeenCalledTimes(1);
      });
    });
  });
});

describe('AudioService — sources hors ligne génériques (Phase 3C)', () => {
  let service: AudioService;
  let audio: FakeAudioElement;
  let objectUrl: { create: ReturnType<typeof vi.fn>; revoke: ReturnType<typeof vi.fn> };
  let offlineSources: { for: ReturnType<typeof vi.fn> };

  function createSource(overrides: Partial<AudioOfflineSource> = {}): AudioOfflineSource {
    return {
      library: 'preches',
      supports: () => true,
      isDownloaded: () => false,
      getCachedAudio: async () => ({ status: 'unavailable' }),
      removeStaleDownload: async () => undefined,
      ...overrides,
    };
  }

  beforeEach(() => {
    localStorage.clear();
    audio = new FakeAudioElement();
    installMediaSession();
    objectUrl = installObjectUrlSupport();
    offlineSources = { for: vi.fn(() => null) };

    TestBed.configureTestingModule({
      providers: [
        { provide: AUDIO_ELEMENT, useValue: audio },
        { provide: AudioOfflineSources, useValue: offlineSources },
      ],
    });
    service = TestBed.inject(AudioService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    restoreObjectUrlSupport();
    restoreMediaSession();
    localStorage.clear();
  });

  it('should use the remote URL when the library has no offline source', () => {
    service.playTrack(trackA);

    expect(offlineSources.for).toHaveBeenCalledWith('preches');
    expect(objectUrl.create).not.toHaveBeenCalled();
    expect(audio.src).toBe(precheA.audioUrl);
  });

  it('should use the remote URL when the download check throws', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const getCachedAudio = vi.fn(async (): Promise<AudioOfflineLookup> => ({
      status: 'unavailable',
    }));

    offlineSources.for.mockReturnValue(
      createSource({
        isDownloaded: () => {
          throw new Error('storage failure');
        },
        getCachedAudio,
      }),
    );

    service.playTrack(trackA);

    expect(getCachedAudio).not.toHaveBeenCalled();
    expect(audio.src).toBe(precheA.audioUrl);
    expect(consoleError).toHaveBeenCalled();
  });

  it('should fall back to remote when stale download removal rejects', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const getCachedAudio = vi.fn(async (): Promise<AudioOfflineLookup> => ({ status: 'missing' }));
    const removeStaleDownload = vi.fn(async (): Promise<void> => {
      throw new Error('remove failure');
    });

    offlineSources.for.mockReturnValue(
      createSource({
        isDownloaded: () => true,
        getCachedAudio,
        removeStaleDownload,
      }),
    );

    service.playTrack(trackA);
    await flushPromises();

    expect(getCachedAudio).toHaveBeenCalledWith(
      expect.objectContaining({ library: 'preches', id: precheA.id }),
    );
    expect(removeStaleDownload).toHaveBeenCalledTimes(1);
    expect(objectUrl.create).not.toHaveBeenCalled();
    expect(audio.src).toBe(precheA.audioUrl);
    expect(consoleError).toHaveBeenCalled();
  });

  it('should play a local Blob when the offline source returns it', async () => {
    const blob = new Blob(['audio-a']);

    offlineSources.for.mockReturnValue(
      createSource({
        isDownloaded: () => true,
        getCachedAudio: async () => ({ status: 'found', blob }),
      }),
    );

    service.playTrack(trackA);
    await flushPromises();

    expect(objectUrl.create).toHaveBeenCalledWith(blob);
    expect(audio.src).toBe('blob:warate-1');
  });
});
