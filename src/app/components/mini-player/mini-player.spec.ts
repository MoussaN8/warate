import { computed, signal, WritableSignal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';

import { TrackActions, TrackActionsRegistry } from '../../audio/track-actions';
import { AudioTrack, audioTrackKey } from '../../model/audio-track.model';
import {
  createDownloadFailure,
  DownloadOutcome,
  DownloadOutcomeFailure,
} from '../../model/download-outcome.model';
import { AudioError, AudioService } from '../../services/audio';
import { MiniPlayerComponent } from './mini-player';

const trackA: AudioTrack = {
  id: 'preche-a',
  library: 'preches',
  audioUrl: 'https://example.com/audio-a.mp3',
  titre: 'Preche A',
  interprete: 'Oustaz A',
  imageUrl: 'https://example.com/image-a.jpg',
};

const trackB: AudioTrack = {
  ...trackA,
  id: 'preche-b',
  audioUrl: 'https://example.com/audio-b.mp3',
  titre: 'Preche B',
  interprete: 'Oustaz B',
};

/** Même identifiant que `trackA`, mais autre bibliothèque. */
const khassidaSameId: AudioTrack = {
  ...trackA,
  library: 'khassidas',
  audioUrl: 'https://example.com/khassida-a.mp3',
  titre: 'Khassida A',
  interprete: 'Ahmadou Ndiaye',
};

const taissirSameId: AudioTrack = {
  ...trackA,
  library: 'taissir',
  audioUrl: 'https://example.com/taissir-a.mp3',
  titre: 'Taissir A',
  interprete: 'Fatou Sow',
};

class FakeAudioService {
  currentTrack$ = new BehaviorSubject<AudioTrack | null>(null);
  isPlaying$ = new BehaviorSubject(false);
  currentTime$ = new BehaviorSubject(0);
  duration$ = new BehaviorSubject(0);
  error$ = new BehaviorSubject<AudioError | null>(null);

  togglePlayPause = vi.fn();
  stop = vi.fn();
  seekTo = vi.fn();
  retry = vi.fn();
  clearError = vi.fn();
}

function createActions(
  keys: WritableSignal<ReadonlySet<string>> = signal<ReadonlySet<string>>(new Set<string>()),
  favorites: WritableSignal<ReadonlySet<string>> = signal<ReadonlySet<string>>(new Set<string>()),
) {
  return {
    favorites,
    isFavorite: vi.fn((track: AudioTrack): boolean => favorites().has(audioTrackKey(track))),
    isFavoriteSignal: vi.fn((track: AudioTrack) =>
      computed(() => favorites().has(audioTrackKey(track))),
    ),
    toggleFavorite: vi.fn((_track: AudioTrack): void => undefined),
    isDownloaded: vi.fn((track: AudioTrack): boolean => keys().has(audioTrackKey(track))),
    isDownloadedSignal: vi.fn((track: AudioTrack) =>
      computed(() => keys().has(audioTrackKey(track))),
    ),
    download: vi.fn((track: AudioTrack): Promise<DownloadOutcome> =>
      Promise.resolve(completedOutcome(track)),
    ),
  };
}

function completedOutcome(track: AudioTrack): DownloadOutcome {
  return {
    status: 'completed',
    trackKey: audioTrackKey(track),
    audioUrl: track.audioUrl,
    loaded: 1,
    total: 1,
    bytes: 1,
  };
}

function failedOutcome(
  track: AudioTrack,
  code: DownloadOutcomeFailure['code'] = 'network',
  canRetry = true,
): DownloadOutcomeFailure {
  return createDownloadFailure(code, audioTrackKey(track), track.audioUrl, { canRetry });
}

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });

  return { promise, resolve };
}

class FakeTrackActionsRegistry {
  actions: TrackActions | null = null;
  for = vi.fn((_library: AudioTrack['library']): TrackActions | null => this.actions);
}

describe('MiniPlayerComponent', () => {
  let component: MiniPlayerComponent;
  let fixture: ComponentFixture<MiniPlayerComponent>;
  let audio: FakeAudioService;
  let registry: FakeTrackActionsRegistry;

  beforeEach(async () => {
    localStorage.clear();
    audio = new FakeAudioService();
    registry = new FakeTrackActionsRegistry();

    await TestBed.configureTestingModule({
      imports: [MiniPlayerComponent],
      providers: [
        { provide: AudioService, useValue: audio },
        { provide: TrackActionsRegistry, useValue: registry },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(MiniPlayerComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
  });

  afterEach(() => {
    localStorage.clear();
  });

  function root(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function errorBanner(): HTMLElement | null {
    return root().querySelector('[role="alert"]');
  }

  function retryButton(): HTMLButtonElement | null {
    return (
      Array.from(root().querySelectorAll('button')).find(
        (button) => button.textContent?.trim() === 'Réessayer',
      ) ?? null
    );
  }

  function closeErrorButton(): HTMLButtonElement | null {
    return root().querySelector('button[aria-label="Fermer le message d\'erreur"]');
  }

  function downloadErrorBanner(): HTMLElement | null {
    return (
      Array.from(root().querySelectorAll<HTMLElement>('[role="alert"]')).find(
        (banner) =>
          banner.querySelector(
            'button[aria-label="Fermer le message d\'erreur de téléchargement"]',
          ) !== null,
      ) ?? null
    );
  }

  function downloadRetryButton(): HTMLButtonElement | null {
    return (
      Array.from(downloadErrorBanner()?.querySelectorAll('button') ?? []).find(
        (button) => button.textContent?.trim() === 'Réessayer',
      ) ?? null
    );
  }

  function downloadCloseButton(): HTMLButtonElement | null {
    return root().querySelector(
      'button[aria-label="Fermer le message d\'erreur de téléchargement"]',
    );
  }

  function favoriteButton(): HTMLButtonElement | null {
    return root().querySelector('button[aria-label="Ajouter ou retirer des favoris"]');
  }

  function downloadButton(): HTMLButtonElement | null {
    return root().querySelector('button[aria-label="Téléchargement hors-ligne"]');
  }

  function mainPlayButton(): HTMLButtonElement {
    return root().querySelector(
      'button[aria-label="Lire"], button[aria-label="Mettre en pause"]',
    ) as HTMLButtonElement;
  }

  function closePlayerButton(): HTMLButtonElement {
    return root().querySelector('button[aria-label="Fermer le lecteur"]') as HTMLButtonElement;
  }

  function favoriteErrorCloseButton(): HTMLButtonElement | null {
    return root().querySelector('button[aria-label="Fermer le message d\'erreur des favoris"]');
  }

  function favoriteErrorBanner(): HTMLElement | null {
    return favoriteErrorCloseButton()?.closest('[role="alert"]') ?? null;
  }

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should not render the player when no track is selected', () => {
    expect(root().textContent?.trim()).toBe('');
  });

  it('should format durations', () => {
    expect(component.formatTime(0)).toBe('0:00');
    expect(component.formatTime(65)).toBe('1:05');
    expect(component.formatTime(Number.NaN)).toBe('0:00');
  });

  it('should display the generic track fields', () => {
    audio.currentTrack$.next(trackA);
    fixture.detectChanges();

    const text = root().textContent ?? '';

    expect(text).toContain('Preche A');
    expect(text).toContain('Oustaz A');
  });

  it('should display Khassidas and Taissir recitations with their playing state', () => {
    const khassida: AudioTrack = {
      id: 'khassida-rec-matin-studio',
      library: 'khassidas',
      workId: 'khassida-work-matin',
      audioUrl: 'https://example.com/khassida.mp3',
      titre: 'Le poème du matin',
      interprete: 'Ahmadou Ndiaye',
    };
    const taissir: AudioTrack = {
      id: 'taissir-rec-fatiha-1',
      library: 'taissir',
      workId: 'taissir-work-fatiha',
      audioUrl: 'https://example.com/taissir.mp3',
      titre: 'Tafsir de la sourate Al-Fatiha',
      interprete: 'Fatou Sow',
    };

    audio.currentTrack$.next(khassida);
    audio.isPlaying$.next(true);
    fixture.detectChanges();

    expect(root().textContent).toContain('Le poème du matin');
    expect(root().textContent).toContain('Ahmadou Ndiaye');
    // Ce faux registre ne fournit aucune action : les boutons restent masqués.
    expect(favoriteButton()).toBeNull();
    expect(downloadButton()).toBeNull();

    audio.currentTrack$.next(taissir);
    audio.isPlaying$.next(false);
    fixture.detectChanges();

    expect(root().textContent).toContain('Tafsir de la sourate Al-Fatiha');
    expect(root().textContent).toContain('Fatou Sow');
  });

  it('should use the track artwork when provided', () => {
    audio.currentTrack$.next(trackA);
    fixture.detectChanges();

    expect(root().querySelector('img')?.getAttribute('src')).toBe(trackA.imageUrl);
  });

  it('should fall back to /logo.png when the track has no artwork', () => {
    audio.currentTrack$.next({ ...trackA, imageUrl: undefined });
    fixture.detectChanges();

    expect(root().querySelector('img')?.getAttribute('src')).toBe('/logo.png');
  });

  describe('Actions par bibliothèque', () => {
    it('should resolve actions for the current library', () => {
      registry.actions = createActions();
      audio.currentTrack$.next(trackA);
      fixture.detectChanges();

      expect(registry.for).toHaveBeenCalledWith('preches');
      expect(favoriteButton()).not.toBeNull();
      expect(downloadButton()).not.toBeNull();
    });

    it('should hide favorite and download actions when none are available', () => {
      registry.actions = null;
      audio.currentTrack$.next(trackA);
      fixture.detectChanges();

      expect(favoriteButton()).toBeNull();
      expect(downloadButton()).toBeNull();
      expect(mainPlayButton()).not.toBeNull();
    });

    it('should delegate favorite toggling with the generic track', () => {
      const actions = createActions();
      registry.actions = actions;
      audio.currentTrack$.next(trackA);
      fixture.detectChanges();

      favoriteButton()?.click();

      expect(actions.toggleFavorite).toHaveBeenCalledTimes(1);
      expect(actions.toggleFavorite).toHaveBeenCalledWith(trackA);
    });

    it('should reflect the favorite state', () => {
      const actions = createActions();
      registry.actions = actions;
      actions.favorites.set(new Set([audioTrackKey(trackA)]));
      audio.currentTrack$.next(trackA);
      fixture.detectChanges();

      expect(component.isCurrentFavorite()).toBe(true);
      expect(favoriteButton()?.querySelector('i')?.className).toContain('pi-heart-fill');
      expect(favoriteButton()?.getAttribute('aria-pressed')).toBe('true');
    });

    it('should not be a favorite when the current track has no favorite', () => {
      const actions = createActions();
      registry.actions = actions;
      audio.currentTrack$.next(trackA);
      fixture.detectChanges();

      expect(component.isCurrentFavorite()).toBe(false);
      expect(favoriteButton()?.querySelector('i')?.className).toContain('pi-heart');
      expect(favoriteButton()?.getAttribute('aria-pressed')).toBe('false');
    });

    it('should delegate download with the generic track', () => {
      const actions = createActions();
      registry.actions = actions;
      audio.currentTrack$.next(trackA);
      fixture.detectChanges();

      downloadButton()?.click();

      expect(actions.download).toHaveBeenCalledTimes(1);
      expect(actions.download).toHaveBeenCalledWith(trackA);
    });

    it('should reflect an already downloaded track immediately', () => {
      const keys = signal<ReadonlySet<string>>(new Set([audioTrackKey(trackA)]));
      const actions = createActions(keys);
      registry.actions = actions;
      audio.currentTrack$.next(trackA);
      fixture.detectChanges();

      expect(downloadButton()?.querySelector('i')?.className).toContain('pi-check-circle');
      expect(downloadButton()?.title).toBe('Téléchargé hors-ligne');
    });

    it('should update the download icon when metadata changes without another event', () => {
      const keys = signal<ReadonlySet<string>>(new Set<string>());
      const actions = createActions(keys);
      registry.actions = actions;
      audio.currentTrack$.next(trackA);
      fixture.detectChanges();

      expect(downloadButton()?.querySelector('i')?.className).toContain('pi-download');

      keys.set(new Set([audioTrackKey(trackA)]));

      expect(component.isCurrentDownloaded()).toBe(true);
      fixture.detectChanges();

      expect(downloadButton()?.querySelector('i')?.className).toContain('pi-check-circle');
      expect(downloadButton()?.title).toBe('Téléchargé hors-ligne');
    });

    it('should revert the download icon after a successful removal', () => {
      const keys = signal<ReadonlySet<string>>(new Set([audioTrackKey(trackA)]));
      const actions = createActions(keys);
      registry.actions = actions;
      audio.currentTrack$.next(trackA);
      fixture.detectChanges();

      expect(downloadButton()?.querySelector('i')?.className).toContain('pi-check-circle');

      keys.set(new Set<string>());
      fixture.detectChanges();

      expect(downloadButton()?.querySelector('i')?.className).toContain('pi-download');
      expect(downloadButton()?.title).toBe("Télécharger pour l'écoute hors-ligne");
    });

    it('should keep downloaded states independent between tracks', () => {
      const keys = signal<ReadonlySet<string>>(new Set([audioTrackKey(trackA)]));
      const actions = createActions(keys);
      registry.actions = actions;
      audio.currentTrack$.next(trackA);
      fixture.detectChanges();

      expect(downloadButton()?.querySelector('i')?.className).toContain('pi-check-circle');

      audio.currentTrack$.next(trackB);
      fixture.detectChanges();

      expect(downloadButton()?.querySelector('i')?.className).toContain('pi-download');

      audio.currentTrack$.next(trackA);
      fixture.detectChanges();

      expect(downloadButton()?.querySelector('i')?.className).toContain('pi-check-circle');
    });
  });

  describe("Bandeau d'erreur (B7)", () => {
    it('should not render a banner without an error', () => {
      audio.currentTrack$.next(trackA);
      fixture.detectChanges();

      expect(errorBanner()).toBeNull();
    });

    it('should render the user message when an error is emitted', () => {
      audio.currentTrack$.next(trackA);
      audio.error$.next({
        code: 'network',
        message: 'Impossible de charger cet audio. Vérifiez votre connexion puis réessayez.',
        trackKey: audioTrackKey(trackA),
        canRetry: true,
      });
      fixture.detectChanges();

      const banner = errorBanner();

      expect(banner).not.toBeNull();
      expect(banner?.textContent).toContain(
        'Impossible de charger cet audio. Vérifiez votre connexion puis réessayez.',
      );
    });

    it('should expose accessibility attributes on the banner', () => {
      audio.currentTrack$.next(trackA);
      audio.error$.next({
        code: 'network',
        message: 'Erreur réseau.',
        trackKey: audioTrackKey(trackA),
        canRetry: true,
      });
      fixture.detectChanges();

      const banner = errorBanner();

      expect(banner?.getAttribute('role')).toBe('alert');
      expect(banner?.getAttribute('aria-live')).toBe('polite');
      expect(closeErrorButton()?.getAttribute('aria-label')).toBe("Fermer le message d'erreur");
    });

    it('should show the retry button for a retryable error', () => {
      audio.currentTrack$.next(trackA);
      audio.error$.next({
        code: 'network',
        message: 'Erreur réseau.',
        trackKey: audioTrackKey(trackA),
        canRetry: true,
      });
      fixture.detectChanges();

      expect(retryButton()).not.toBeNull();
    });

    it('should hide the retry button for a non-retryable error', () => {
      audio.currentTrack$.next(trackA);
      audio.error$.next({
        code: 'unsupported',
        message: "Ce format audio n'est pas pris en charge par votre navigateur.",
        trackKey: audioTrackKey(trackA),
        canRetry: false,
      });
      fixture.detectChanges();

      expect(errorBanner()).not.toBeNull();
      expect(retryButton()).toBeNull();
    });

    it('should call retry() when the retry button is clicked', () => {
      audio.currentTrack$.next(trackA);
      audio.error$.next({
        code: 'network',
        message: 'Erreur réseau.',
        trackKey: audioTrackKey(trackA),
        canRetry: true,
      });
      fixture.detectChanges();

      retryButton()?.click();

      expect(audio.retry).toHaveBeenCalledTimes(1);
    });

    it('should call clearError() when the close button is clicked', () => {
      audio.currentTrack$.next(trackA);
      audio.error$.next({
        code: 'network',
        message: 'Erreur réseau.',
        trackKey: audioTrackKey(trackA),
        canRetry: true,
      });
      fixture.detectChanges();

      closeErrorButton()?.click();

      expect(audio.clearError).toHaveBeenCalledTimes(1);
    });

    it('should not render a banner without a current track', () => {
      audio.error$.next({
        code: 'network',
        message: 'Erreur réseau.',
        trackKey: audioTrackKey(trackA),
        canRetry: true,
      });
      fixture.detectChanges();

      expect(errorBanner()).toBeNull();
      expect(root().textContent?.trim()).toBe('');
    });

    it('should hide an error that belongs to another track', () => {
      audio.currentTrack$.next(trackA);
      audio.error$.next({
        code: 'network',
        message: 'Erreur réseau.',
        trackKey: audioTrackKey(trackB),
        canRetry: true,
      });
      fixture.detectChanges();

      expect(errorBanner()).toBeNull();
    });

    it('should not confuse a track from another library with the same id', () => {
      audio.currentTrack$.next(trackA);
      audio.error$.next({
        code: 'network',
        message: 'Erreur réseau.',
        trackKey: audioTrackKey({ ...trackA, library: 'khassidas' }),
        canRetry: true,
      });
      fixture.detectChanges();

      expect(errorBanner()).toBeNull();
    });

    it('should not render technical details', () => {
      audio.currentTrack$.next(trackA);
      audio.error$.next({
        code: 'decode',
        message: 'Ce fichier audio est illisible ou endommagé.',
        trackKey: audioTrackKey(trackA),
        canRetry: false,
      });
      fixture.detectChanges();

      const text = errorBanner()?.textContent ?? '';

      expect(text).toContain('Ce fichier audio est illisible ou endommagé.');
      expect(text).not.toContain('MediaError');
      expect(text).not.toContain('NotReadableError');
    });
  });

  describe("Bandeau d'erreur de téléchargement (P8)", () => {
    function setupCurrentTrack(actions = createActions()) {
      registry.actions = actions;
      audio.currentTrack$.next(trackA);
      fixture.detectChanges();
      return actions;
    }

    it('should not render a download banner without an error', () => {
      setupCurrentTrack();

      expect(downloadErrorBanner()).toBeNull();
    });

    it('should render the typed failure message after a failed download', async () => {
      const actions = setupCurrentTrack();
      actions.download.mockResolvedValueOnce(failedOutcome(trackA, 'network'));

      await component.download(actions, trackA);
      fixture.detectChanges();

      expect(downloadErrorBanner()?.textContent).toContain(
        'La connexion a échoué pendant le téléchargement. Réessayez dans un instant.',
      );
    });

    it('should expose accessibility attributes on the download banner', async () => {
      const actions = setupCurrentTrack();
      actions.download.mockResolvedValueOnce(failedOutcome(trackA, 'timeout'));

      await component.download(actions, trackA);
      fixture.detectChanges();

      const banner = downloadErrorBanner();

      expect(banner?.getAttribute('role')).toBe('alert');
      expect(banner?.getAttribute('aria-live')).toBe('polite');
      expect(downloadCloseButton()?.getAttribute('aria-label')).toBe(
        "Fermer le message d'erreur de téléchargement",
      );
    });

    it('should clear the download banner when the close button is clicked', async () => {
      const actions = setupCurrentTrack();
      actions.download.mockResolvedValueOnce(failedOutcome(trackA));

      await component.download(actions, trackA);
      fixture.detectChanges();
      expect(downloadErrorBanner()).not.toBeNull();

      downloadCloseButton()?.click();
      fixture.detectChanges();

      expect(downloadErrorBanner()).toBeNull();
    });

    it('should hide a failure that belongs to another track', async () => {
      const actions = setupCurrentTrack();
      actions.download.mockResolvedValueOnce(failedOutcome(trackB));

      await component.download(actions, trackB);
      fixture.detectChanges();

      expect(downloadErrorBanner()).toBeNull();
    });

    it('should not confuse a track from another library with the same id', async () => {
      const actions = setupCurrentTrack();
      const otherLibrary = { ...trackA, library: 'khassidas' as const };
      actions.download.mockResolvedValueOnce(failedOutcome(otherLibrary));

      await component.download(actions, otherLibrary);
      fixture.detectChanges();

      expect(downloadErrorBanner()).toBeNull();
    });

    it('should clear the previous error when a new attempt starts', async () => {
      const actions = setupCurrentTrack();
      actions.download.mockResolvedValueOnce(failedOutcome(trackA));

      await component.download(actions, trackA);
      fixture.detectChanges();
      expect(downloadErrorBanner()).not.toBeNull();

      await component.download(actions, trackA);
      fixture.detectChanges();

      expect(downloadErrorBanner()).toBeNull();
    });

    it('should not render an error for a completed outcome', async () => {
      const actions = setupCurrentTrack();
      actions.download.mockResolvedValueOnce(completedOutcome(trackA));

      await component.download(actions, trackA);
      fixture.detectChanges();

      expect(downloadErrorBanner()).toBeNull();
    });

    it('should not render an error for a cancelled outcome', async () => {
      const actions = setupCurrentTrack();
      actions.download.mockResolvedValueOnce({
        status: 'cancelled',
        trackKey: audioTrackKey(trackA),
        audioUrl: trackA.audioUrl,
        loaded: 0,
        total: null,
      });

      await component.download(actions, trackA);
      fixture.detectChanges();

      expect(downloadErrorBanner()).toBeNull();
    });

    it('should catch an unexpected rejection and show a generic message', async () => {
      const actions = setupCurrentTrack();
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      actions.download.mockRejectedValueOnce(new Error('boom'));

      await component.download(actions, trackA);
      fixture.detectChanges();

      const text = downloadErrorBanner()?.textContent ?? '';

      expect(text).toContain('Le téléchargement a échoué. Réessayez dans un instant.');
      expect(text).not.toContain('boom');
      expect(consoleError).toHaveBeenCalledWith('Erreur de téléchargement :', expect.any(Error));
    });

    it('should show the retry button only for a retryable failure', async () => {
      const actions = setupCurrentTrack();
      actions.download.mockResolvedValueOnce(failedOutcome(trackA, 'network', true));

      await component.download(actions, trackA);
      fixture.detectChanges();

      expect(downloadRetryButton()).not.toBeNull();
    });

    it('should hide the retry button for a non-retryable failure', async () => {
      const actions = setupCurrentTrack();
      actions.download.mockResolvedValueOnce(failedOutcome(trackA, 'integrity', false));

      await component.download(actions, trackA);
      fixture.detectChanges();

      expect(downloadErrorBanner()).not.toBeNull();
      expect(downloadRetryButton()).toBeNull();
    });

    it('should retry the download, not the audio playback', async () => {
      const actions = setupCurrentTrack();
      actions.download.mockResolvedValueOnce(failedOutcome(trackA, 'network', true));

      await component.download(actions, trackA);
      fixture.detectChanges();

      downloadRetryButton()?.click();

      expect(actions.download).toHaveBeenCalledTimes(2);
      expect(actions.download).toHaveBeenLastCalledWith(trackA);
      expect(audio.retry).not.toHaveBeenCalled();
    });

    it('should keep the audio and download banners distinct', async () => {
      const actions = setupCurrentTrack();
      actions.download.mockResolvedValueOnce(failedOutcome(trackA, 'network'));

      audio.error$.next({
        code: 'decode',
        message: 'Ce fichier audio est illisible ou endommagé.',
        trackKey: audioTrackKey(trackA),
        canRetry: false,
      });
      await component.download(actions, trackA);
      fixture.detectChanges();

      const banners = root().querySelectorAll('[role="alert"]');

      expect(banners).toHaveLength(2);
      expect(errorBanner()?.textContent).toContain('Ce fichier audio est illisible ou endommagé.');
      expect(downloadErrorBanner()?.textContent).toContain(
        'La connexion a échoué pendant le téléchargement.',
      );

      downloadCloseButton()?.click();
      fixture.detectChanges();

      expect(downloadErrorBanner()).toBeNull();
      expect(errorBanner()?.textContent).toContain('Ce fichier audio est illisible ou endommagé.');
      expect(audio.clearError).not.toHaveBeenCalled();
    });

    it('should clear the current error when the track changes', async () => {
      const actions = setupCurrentTrack();
      actions.download.mockResolvedValueOnce(failedOutcome(trackA));

      await component.download(actions, trackA);
      fixture.detectChanges();
      expect(downloadErrorBanner()).not.toBeNull();

      audio.currentTrack$.next(trackB);
      fixture.detectChanges();

      expect(component.downloadError()).toBeNull();
      expect(downloadErrorBanner()).toBeNull();

      audio.currentTrack$.next(trackA);
      fixture.detectChanges();

      expect(downloadErrorBanner()).toBeNull();
    });

    it('should keep the current error when another track resolves later', async () => {
      const actions = setupCurrentTrack();
      const firstPending = deferred<DownloadOutcome>();
      const secondPending = deferred<DownloadOutcome>();
      actions.download
        .mockImplementationOnce(() => firstPending.promise)
        .mockImplementationOnce(() => secondPending.promise);

      const first = component.download(actions, trackA);
      audio.currentTrack$.next(trackB);
      fixture.detectChanges();
      const second = component.download(actions, trackB);

      secondPending.resolve(failedOutcome(trackB, 'timeout'));
      await second;
      fixture.detectChanges();
      expect(downloadErrorBanner()?.textContent).toContain(
        'Le téléchargement a pris trop de temps.',
      );

      firstPending.resolve(failedOutcome(trackA, 'network'));
      await first;
      fixture.detectChanges();

      const text = downloadErrorBanner()?.textContent ?? '';
      expect(text).toContain('Le téléchargement a pris trop de temps.');
      expect(text).not.toContain('La connexion a échoué');
    });

    it('should not display a failure that resolves after leaving its track', async () => {
      const actions = setupCurrentTrack();
      const pending = deferred<DownloadOutcome>();
      actions.download.mockReturnValueOnce(pending.promise);

      const running = component.download(actions, trackA);
      audio.currentTrack$.next(trackB);
      fixture.detectChanges();

      pending.resolve(failedOutcome(trackA));
      await running;
      fixture.detectChanges();

      expect(component.downloadError()).toBeNull();
      expect(downloadErrorBanner()).toBeNull();
      expect(component.isDownloading(trackA)).toBe(false);
    });

    it('should apply an in-flight failure to its own track after leaving and returning', async () => {
      const actions = setupCurrentTrack();
      const pending = deferred<DownloadOutcome>();
      actions.download.mockReturnValueOnce(pending.promise);

      const running = component.download(actions, trackA);
      audio.currentTrack$.next(trackB);
      fixture.detectChanges();
      audio.currentTrack$.next(trackA);
      fixture.detectChanges();

      expect(component.isDownloading(trackA)).toBe(true);

      pending.resolve(failedOutcome(trackA));
      await running;
      fixture.detectChanges();

      expect(downloadErrorBanner()?.textContent).toContain(
        'La connexion a échoué pendant le téléchargement.',
      );
    });

    it('should ignore a second download for the same track while pending', async () => {
      const actions = setupCurrentTrack();
      const pending = deferred<DownloadOutcome>();
      actions.download.mockReturnValueOnce(pending.promise);

      const first = component.download(actions, trackA);
      const second = component.download(actions, trackA);

      expect(actions.download).toHaveBeenCalledTimes(1);
      expect(component.isDownloading(trackA)).toBe(true);

      pending.resolve(completedOutcome(trackA));
      await Promise.all([first, second]);

      expect(component.isDownloading(trackA)).toBe(false);
    });

    it('should disable the download button while its request is pending', async () => {
      const actions = setupCurrentTrack();
      const pending = deferred<DownloadOutcome>();
      actions.download.mockReturnValueOnce(pending.promise);

      const running = component.download(actions, trackA);
      fixture.detectChanges();

      expect(downloadButton()?.disabled).toBe(true);
      expect(downloadButton()?.getAttribute('aria-busy')).toBe('true');

      pending.resolve(completedOutcome(trackA));
      await running;
      fixture.detectChanges();

      expect(downloadButton()?.disabled).toBe(false);
    });

    it('should keep other tracks downloadable while one request is pending', async () => {
      const actions = setupCurrentTrack();
      const firstPending = deferred<DownloadOutcome>();
      const secondPending = deferred<DownloadOutcome>();
      actions.download
        .mockImplementationOnce(() => firstPending.promise)
        .mockImplementationOnce(() => secondPending.promise);

      const first = component.download(actions, trackA);
      const second = component.download(actions, trackB);

      expect(actions.download).toHaveBeenCalledTimes(2);
      expect(component.isDownloading(trackA)).toBe(true);
      expect(component.isDownloading(trackB)).toBe(true);

      firstPending.resolve(completedOutcome(trackA));
      secondPending.resolve(completedOutcome(trackB));
      await Promise.all([first, second]);

      expect(component.isDownloading(trackA)).toBe(false);
      expect(component.isDownloading(trackB)).toBe(false);
    });

    it('should not reopen a dismissed banner when the in-flight attempt fails', async () => {
      const actions = setupCurrentTrack();
      const pending = deferred<DownloadOutcome>();
      actions.download.mockReturnValueOnce(pending.promise);

      const running = component.download(actions, trackA);
      component.clearDownloadError();

      pending.resolve(failedOutcome(trackA));
      await running;
      fixture.detectChanges();

      expect(downloadErrorBanner()).toBeNull();
    });

    it('should give distinct accessible names to both retry buttons', async () => {
      const actions = setupCurrentTrack();
      actions.download.mockResolvedValueOnce(failedOutcome(trackA));

      audio.error$.next({
        code: 'network',
        message: 'Erreur réseau.',
        trackKey: audioTrackKey(trackA),
        canRetry: true,
      });
      await component.download(actions, trackA);
      fixture.detectChanges();

      expect(retryButton()?.getAttribute('aria-label')).toBe('Réessayer la lecture audio');
      expect(downloadRetryButton()?.getAttribute('aria-label')).toBe('Réessayer le téléchargement');
    });
  });

  describe('Bouton principal avec une erreur (B7)', () => {
    it('should only delegate to togglePlayPause() for a non-retryable error', () => {
      audio.currentTrack$.next(trackA);
      audio.error$.next({
        code: 'unsupported',
        message: "Ce format audio n'est pas pris en charge par votre navigateur.",
        trackKey: audioTrackKey(trackA),
        canRetry: false,
      });
      fixture.detectChanges();

      mainPlayButton().click();

      expect(audio.togglePlayPause).toHaveBeenCalledTimes(1);
      expect(audio.retry).not.toHaveBeenCalled();
      expect(retryButton()).toBeNull();
    });

    it('should delegate to togglePlayPause() for a retryable error', () => {
      audio.currentTrack$.next(trackA);
      audio.error$.next({
        code: 'network',
        message: 'Erreur réseau.',
        trackKey: audioTrackKey(trackA),
        canRetry: true,
      });
      fixture.detectChanges();

      expect(retryButton()).not.toBeNull();

      mainPlayButton().click();

      expect(audio.togglePlayPause).toHaveBeenCalledTimes(1);
      // Le composant ne duplique pas la logique de retry : le service décide.
      expect(audio.retry).not.toHaveBeenCalled();
    });
  });

  describe('Favori réactif du MiniPlayer (P10.2 / P10.4.3-C)', () => {
    it('should become a favorite when the favorite signal is updated without changing the track', () => {
      const actions = createActions();
      registry.actions = actions;
      audio.currentTrack$.next(trackA);
      fixture.detectChanges();

      expect(component.isCurrentFavorite()).toBe(false);

      actions.favorites.set(new Set([audioTrackKey(trackA)]));
      fixture.detectChanges();

      expect(component.isCurrentFavorite()).toBe(true);
      expect(favoriteButton()?.querySelector('i')?.className).toContain('pi-heart-fill');
      expect(favoriteButton()?.getAttribute('aria-pressed')).toBe('true');
    });

    it('should stop being a favorite when the favorite is removed', () => {
      const actions = createActions();
      registry.actions = actions;
      actions.favorites.set(new Set([audioTrackKey(trackA)]));
      audio.currentTrack$.next(trackA);
      fixture.detectChanges();

      expect(component.isCurrentFavorite()).toBe(true);
      expect(favoriteButton()?.querySelector('i')?.className).toContain('pi-heart-fill');

      actions.favorites.set(new Set());
      fixture.detectChanges();

      expect(component.isCurrentFavorite()).toBe(false);
      expect(favoriteButton()?.querySelector('i')?.className).toContain('pi-heart');
      expect(favoriteButton()?.getAttribute('aria-pressed')).toBe('false');
    });

    it('should reflect the favorite state of a newly played track', () => {
      const actions = createActions();
      registry.actions = actions;
      actions.favorites.set(new Set([audioTrackKey(trackA)]));
      audio.currentTrack$.next(trackB);
      fixture.detectChanges();

      expect(component.isCurrentFavorite()).toBe(false);

      audio.currentTrack$.next(trackA);
      fixture.detectChanges();

      expect(component.isCurrentFavorite()).toBe(true);
    });

    it('should show the favorite and download actions for the three libraries', () => {
      const actions = createActions();
      registry.actions = actions;
      audio.currentTrack$.next(trackA);
      fixture.detectChanges();

      for (const track of [trackA, khassidaSameId, taissirSameId]) {
        audio.currentTrack$.next(track);
        fixture.detectChanges();

        expect(registry.for).toHaveBeenCalledWith(track.library);
        expect(favoriteButton()).not.toBeNull();
        expect(downloadButton()).not.toBeNull();
      }
    });

    it('should never confuse identical ids across libraries', () => {
      const actions = createActions();
      registry.actions = actions;
      actions.favorites.set(new Set([audioTrackKey(khassidaSameId)]));
      audio.currentTrack$.next(trackA);
      fixture.detectChanges();

      // Même id (`preche-a`), mais bibliothèque prêche : pas favori.
      expect(component.isCurrentFavorite()).toBe(false);

      audio.currentTrack$.next(khassidaSameId);
      fixture.detectChanges();

      expect(component.isCurrentFavorite()).toBe(true);
      expect(favoriteButton()?.getAttribute('aria-pressed')).toBe('true');
    });

    it('should hide the actions and report no favorite when the library provides none', () => {
      registry.actions = null;
      audio.currentTrack$.next(trackA);
      fixture.detectChanges();

      expect(favoriteButton()).toBeNull();
      expect(downloadButton()).toBeNull();
      expect(component.isCurrentFavorite()).toBe(false);
      expect(component.isCurrentDownloaded()).toBe(false);
    });
  });

  describe('Erreur de favori (P10.3)', () => {
    it('should keep the favorite state and report a storage error when toggling fails', () => {
      const actions = createActions();
      actions.toggleFavorite.mockImplementation(() => {
        throw new Error('read-only');
      });
      registry.actions = actions;
      audio.currentTrack$.next(trackA);
      fixture.detectChanges();

      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

      favoriteButton()?.click();
      fixture.detectChanges();

      expect(consoleError).toHaveBeenCalledWith(
        'Erreur lors de la mise à jour du favori :',
        expect.any(Error),
      );
      expect(component.isCurrentFavorite()).toBe(false);
      expect(favoriteButton()?.getAttribute('aria-pressed')).toBe('false');
      expect(favoriteErrorBanner()?.textContent).toContain(
        'Impossible de mettre à jour vos favoris',
      );

      favoriteErrorCloseButton()?.click();
      fixture.detectChanges();

      expect(favoriteErrorBanner()).toBeNull();

      consoleError.mockRestore();
    });
  });

  describe('Accessibilité du MiniPlayer (P10.2)', () => {
    it('should expose an accessible close label for the player', () => {
      audio.currentTrack$.next(trackA);
      fixture.detectChanges();

      const close = closePlayerButton();

      expect(close).not.toBeNull();
      expect(close?.getAttribute('aria-label')).toBe('Fermer le lecteur');
    });

    it('should expose an accessible label on the favorite button', () => {
      registry.actions = createActions();
      audio.currentTrack$.next(trackA);
      fixture.detectChanges();

      expect(favoriteButton()?.getAttribute('aria-label')).toBe('Ajouter ou retirer des favoris');
      expect(favoriteButton()?.getAttribute('aria-pressed')).toBe('false');
    });

    it('should give every visible player control a non-empty accessible name', () => {
      registry.actions = createActions();
      audio.currentTrack$.next(trackA);
      fixture.detectChanges();

      const buttons = Array.from(root().querySelectorAll('button'));

      // info (ouvre le lecteur) + favoris + téléchargement + lecture/pause + ouvrir + fermer
      expect(buttons).toHaveLength(6);

      for (const button of buttons) {
        expect(button.getAttribute('aria-label')?.trim()).toBeTruthy();
      }
    });

    it('should expose a state-accurate play/pause accessible name', () => {
      audio.currentTrack$.next(trackA);
      audio.isPlaying$.next(false);
      fixture.detectChanges();

      expect(mainPlayButton().getAttribute('aria-label')).toBe('Lire');

      audio.isPlaying$.next(true);
      fixture.detectChanges();

      expect(mainPlayButton().getAttribute('aria-label')).toBe('Mettre en pause');
    });

    it('should expose an accessible name and value text on the progress slider', () => {
      audio.currentTrack$.next(trackA);
      audio.currentTime$.next(65);
      fixture.detectChanges();

      const slider = root().querySelector<HTMLInputElement>('input[type="range"]');

      expect(slider).not.toBeNull();
      expect(slider?.getAttribute('aria-label')).toBe('Position de lecture');
      expect(slider?.getAttribute('aria-valuetext')).toBe('1:05');
    });
  });
});
