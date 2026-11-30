import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';

import { Preche } from '../model/preche.model';
import { AUDIO_ELEMENT, AudioService } from './audio';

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
  await Promise.resolve();
  await Promise.resolve();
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

  beforeEach(() => {
    audio = new FakeAudioElement();
    mediaSession = installMediaSession();

    TestBed.configureTestingModule({
      providers: [{ provide: AUDIO_ELEMENT, useValue: audio }],
    });
    service = TestBed.inject(AudioService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    restoreMediaSession();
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
