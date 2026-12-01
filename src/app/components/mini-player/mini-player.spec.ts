import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';

import { TrackActions, TrackActionsRegistry } from '../../audio/track-actions';
import { AudioTrack, audioTrackKey } from '../../model/audio-track.model';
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

function createActions(): TrackActions & {
  isFavorite: ReturnType<typeof vi.fn>;
  toggleFavorite: ReturnType<typeof vi.fn>;
  isDownloaded: ReturnType<typeof vi.fn>;
  download: ReturnType<typeof vi.fn>;
} {
  return {
    isFavorite: vi.fn((_track: AudioTrack): boolean => false),
    toggleFavorite: vi.fn((_track: AudioTrack): void => undefined),
    isDownloaded: vi.fn((_track: AudioTrack): boolean => false),
    download: vi.fn((_track: AudioTrack): Promise<void> => Promise.resolve()),
  };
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

  function favoriteButton(): HTMLButtonElement | null {
    return root().querySelector('button[aria-label="Ajouter ou retirer des favoris"]');
  }

  function downloadButton(): HTMLButtonElement | null {
    return root().querySelector('button[aria-label="Téléchargement hors-ligne"]');
  }

  function mainPlayButton(): HTMLButtonElement {
    return root().querySelector('button[aria-label="Lecture ou pause"]') as HTMLButtonElement;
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
      actions.isFavorite.mockReturnValue(true);
      registry.actions = actions;
      audio.currentTrack$.next(trackA);
      fixture.detectChanges();

      expect(favoriteButton()?.querySelector('i')?.className).toContain('pi-heart-fill');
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

    it('should reflect the downloaded state', () => {
      const actions = createActions();
      actions.isDownloaded.mockReturnValue(true);
      registry.actions = actions;
      audio.currentTrack$.next(trackA);
      fixture.detectChanges();

      expect(downloadButton()?.querySelector('i')?.className).toContain('pi-check-circle');
      expect(downloadButton()?.title).toBe('Téléchargé hors-ligne');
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
});
