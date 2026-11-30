import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';

import { Preche } from '../model/preche.model';
import { AUDIO_ELEMENT, AudioService } from './audio';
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

  getCachedAudio = vi.fn(
    async (_preche: Preche): Promise<CachedAudioLookup> => ({ status: 'unavailable' }),
  );

  removeDownload = vi.fn(async (_preche: Preche): Promise<void> => undefined);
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

    it('should start without a current preche and not playing', async () => {
      expect(await firstValueFrom(service.currentPreche$)).toBeNull();
      expect(await firstValueFrom(service.isPlaying$)).toBe(false);
      expect(await firstValueFrom(service.currentTime$)).toBe(0);
      expect(await firstValueFrom(service.duration$)).toBe(0);
    });

    it('should initialize the audio element and Media Session on playPreche', async () => {
      service.playPreche(precheA);

      expect(service.getCurrentpreche()).toBe(precheA);
      expect(audio.src).toBe(precheA.audioUrl);
      expect(audio.load).toHaveBeenCalledTimes(1);
      expect(audio.play).toHaveBeenCalledTimes(1);
      expect(mediaSession.metadata).toMatchObject({
        title: precheA.titre,
        artist: precheA.oustaz,
        album: 'Waraté',
      });
      expect(mediaSession.handlers.has('play')).toBe(true);
      expect(mediaSession.handlers.has('pause')).toBe(true);

      await flushPromises();

      expect(await firstValueFrom(service.isPlaying$)).toBe(true);
    });

    it('should toggle playback when the same preche is selected again', async () => {
      service.playPreche(precheA);
      await flushPromises();

      service.playPreche(precheA);

      expect(audio.play).toHaveBeenCalledTimes(1);
      expect(audio.pause).toHaveBeenCalledTimes(1);
      expect(audio.src).toBe(precheA.audioUrl);
      expect(await firstValueFrom(service.isPlaying$)).toBe(false);
    });

    it('should replace the source when another preche is selected', () => {
      service.playPreche(precheA);
      audio.currentTime = 50;
      audio.duration = 120;
      audio.emit('timeupdate');
      audio.emit('loadedmetadata');

      service.playPreche(precheB);

      expect(service.getCurrentpreche()).toBe(precheB);
      expect(audio.src).toBe(precheB.audioUrl);
      expect(audio.load).toHaveBeenCalledTimes(2);
      expect(mediaSession.metadata).toMatchObject({ title: precheB.titre });
    });

    it('should set isPlaying to true when play resolves', async () => {
      service.playPreche(precheA);
      await flushPromises();

      expect(await firstValueFrom(service.isPlaying$)).toBe(true);
    });

    it('should keep the current preche when play is rejected', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const play = audio.queuePlayPromise();

      service.playPreche(precheA);
      play.reject(new Error('play blocked'));
      await flushPromises();

      expect(service.getCurrentpreche()).toBe(precheA);
      expect(await firstValueFrom(service.isPlaying$)).toBe(false);
      expect(consoleError).toHaveBeenCalled();
    });

    it('should reset the playback state on stop', async () => {
      service.playPreche(precheA);
      await flushPromises();

      service.stop();

      expect(audio.pause).toHaveBeenCalled();
      expect(service.getCurrentpreche()).toBeNull();
      expect(await firstValueFrom(service.isPlaying$)).toBe(false);
      expect(await firstValueFrom(service.currentTime$)).toBe(0);
      expect(await firstValueFrom(service.duration$)).toBe(0);
      expect(audio.currentTime).toBe(0);
    });

    it('should set isPlaying to false on ended', async () => {
      service.playPreche(precheA);
      await flushPromises();
      expect(await firstValueFrom(service.isPlaying$)).toBe(true);

      audio.emit('ended');

      expect(await firstValueFrom(service.isPlaying$)).toBe(false);
    });

    it('should handle audio errors by stopping the playing state', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      service.playPreche(precheA);
      await flushPromises();

      audio.error = { code: 2, message: 'Network error' } as MediaError;
      audio.emit('error');

      expect(await firstValueFrom(service.isPlaying$)).toBe(false);
      expect(service.getCurrentpreche()).toBe(precheA);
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
      service.playPreche(precheA);
      audio.currentTime = 50;
      audio.duration = 120;
      audio.emit('timeupdate');
      audio.emit('loadedmetadata');

      service.playPreche(precheB);

      // Nouveau comportement (B5) : la progression repart de zéro.
      expect(await firstValueFrom(service.currentTime$)).toBe(0);
      expect(await firstValueFrom(service.duration$)).toBe(0);
    });

    it('should not throw when Media Session is unavailable', () => {
      Reflect.deleteProperty(navigator, 'mediaSession');

      expect('mediaSession' in navigator).toBe(false);
      expect(() => service.playPreche(precheA)).not.toThrow();
    });

    it('should clear the source and Media Session after stop', async () => {
      service.playPreche(precheA);
      await flushPromises();

      service.stop();

      // Nouveau comportement (B2) : stop() purge la source et Media Session.
      expect(audio.src).toBe('');
      expect(mediaSession.metadata).toBeNull();
      expect(mediaSession.handlers.size).toBe(0);
      expect(mediaSession.playbackState).toBe('none');
    });

    it('should set isPlaying false when Media Session pauses', async () => {
      service.playPreche(precheA);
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

      service.playPreche(precheA);
      await flushPromises();

      expect(downloadService.getCachedAudio).toHaveBeenCalledWith(precheA);
      expect(objectUrl.create).toHaveBeenCalledWith(blob);
      expect(audio.src).toBe('blob:warate-1');
      expect(audio.load).toHaveBeenCalledTimes(1);
      expect(audio.play).toHaveBeenCalledTimes(1);
      expect(objectUrl.revoke).not.toHaveBeenCalled();
    });

    it('should use the remote URL when the preche is not downloaded', () => {
      downloadService.isDownloaded.mockReturnValue(false);

      service.playPreche(precheA);

      expect(downloadService.getCachedAudio).not.toHaveBeenCalled();
      expect(objectUrl.create).not.toHaveBeenCalled();
      expect(audio.src).toBe(precheA.audioUrl);
    });

    it('should fall back to remote and purge stale metadata when the cache entry is missing', async () => {
      downloadService.isDownloaded.mockReturnValue(true);
      downloadService.getCachedAudio.mockResolvedValue({ status: 'missing' });

      service.playPreche(precheA);
      await flushPromises();

      expect(objectUrl.create).not.toHaveBeenCalled();
      expect(audio.src).toBe(precheA.audioUrl);
      expect(downloadService.removeDownload).toHaveBeenCalledWith(precheA);
    });

    it('should revoke the previous Blob URL when switching tracks', async () => {
      downloadService.isDownloaded.mockImplementation((preche) => preche.id === precheA.id);
      downloadService.getCachedAudio.mockResolvedValue({
        status: 'found',
        blob: new Blob(['audio-a']),
      });

      service.playPreche(precheA);
      await flushPromises();
      expect(audio.src).toBe('blob:warate-1');

      service.playPreche(precheB);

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

      service.playPreche(precheA);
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

      service.playPreche(precheA);
      service.playPreche(precheB);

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

      service.playPreche(precheA);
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

      service.playPreche(precheA);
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

      service.playPreche(precheA);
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
      service.playPreche(precheA);
      await flushPromises();
      audio.paused = true;

      audio.emit('pause');

      expect(await firstValueFrom(service.isPlaying$)).toBe(false);
    });

    it('[B1] should synchronize isPlaying when Media Session pauses', async () => {
      service.playPreche(precheA);
      await flushPromises();

      mediaSession.handlers.get('pause')?.({ action: 'pause' } as MediaSessionActionDetails);

      expect(await firstValueFrom(service.isPlaying$)).toBe(false);
    });

    it('[B1] should synchronize isPlaying when Media Session plays', async () => {
      service.playPreche(precheA);
      await flushPromises();

      // Mettre en pause sans appeler stop(), afin que le handler média reste actif.
      service.playPreche(precheA);
      expect(await firstValueFrom(service.isPlaying$)).toBe(false);

      audio.play.mockClear();

      mediaSession.handlers.get('play')?.({ action: 'play' } as MediaSessionActionDetails);
      await flushPromises();

      expect(audio.play).toHaveBeenCalled();
      expect(await firstValueFrom(service.isPlaying$)).toBe(true);
    });

    it('[B2] should clear the audio source on stop', () => {
      service.playPreche(precheA);

      service.stop();

      expect(audio.src).toBe('');
    });

    it('[B2] should clear Media Session metadata and handlers on stop', () => {
      service.playPreche(precheA);

      service.stop();

      expect(mediaSession.metadata).toBeNull();
      expect(mediaSession.handlers.size).toBe(0);
      expect(mediaSession.playbackState).toBe('none');
    });

    it('[B2] should not restart the old source from a stale Media Session handler', () => {
      service.playPreche(precheA);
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

      service.playPreche(precheA);
      service.playPreche(precheB);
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

      service.playPreche(precheA);
      service.playPreche(precheB);
      playB.reject(new Error('current playback failed'));
      await flushPromises();
      expect(await firstValueFrom(service.isPlaying$)).toBe(false);

      playA.resolve();
      await flushPromises();

      expect(await firstValueFrom(service.isPlaying$)).toBe(false);
    });

    it('[B5] should reset currentTime and duration when starting another track', async () => {
      service.playPreche(precheA);
      await flushPromises();
      audio.currentTime = 50;
      audio.duration = 120;
      audio.emit('timeupdate');
      audio.emit('loadedmetadata');

      service.playPreche(precheB);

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
  });
});
