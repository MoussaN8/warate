import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';

import { Preche } from '../../model/preche.model';
import { AudioError, AudioService } from '../../services/audio';
import { DownloadService } from '../../services/download-service';
import { FavorisService } from '../../services/favoris';
import { MiniPlayerComponent } from './mini-player';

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

class FakeAudioService {
  currentPreche$ = new BehaviorSubject<Preche | null>(null);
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

class FakeFavorisService {
  isFavoris = vi.fn((_preche: Preche): boolean => false);
  toggleFavoris = vi.fn((_preche: Preche): void => undefined);
}

class FakeDownloadService {
  isDownloaded = vi.fn((_preche: Preche): boolean => false);
  downloadPreche = vi.fn((_preche: Preche): Promise<void> => Promise.resolve());
}

describe('MiniPlayerComponent', () => {
  let component: MiniPlayerComponent;
  let fixture: ComponentFixture<MiniPlayerComponent>;
  let audio: FakeAudioService;
  let favoris: FakeFavorisService;
  let download: FakeDownloadService;

  beforeEach(async () => {
    localStorage.clear();
    audio = new FakeAudioService();
    favoris = new FakeFavorisService();
    download = new FakeDownloadService();

    await TestBed.configureTestingModule({
      imports: [MiniPlayerComponent],
      providers: [
        { provide: AudioService, useValue: audio },
        { provide: FavorisService, useValue: favoris },
        { provide: DownloadService, useValue: download },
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

  function mainPlayButton(): HTMLButtonElement {
    // Les boutons d'action précèdent le bandeau : favoris, lecture, téléchargement, fermeture.
    return root().querySelectorAll('button')[1] as HTMLButtonElement;
  }

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should not render the player when no preche is selected', () => {
    expect(root().textContent?.trim()).toBe('');
  });

  it('should format durations', () => {
    expect(component.formatTime(0)).toBe('0:00');
    expect(component.formatTime(65)).toBe('1:05');
    expect(component.formatTime(Number.NaN)).toBe('0:00');
  });

  describe("Bandeau d'erreur (B7)", () => {
    it('should not render a banner without an error', () => {
      audio.currentPreche$.next(precheA);
      fixture.detectChanges();

      expect(errorBanner()).toBeNull();
    });

    it('should render the user message when an error is emitted', () => {
      audio.currentPreche$.next(precheA);
      audio.error$.next({
        code: 'network',
        message: 'Impossible de charger ce prêche. Vérifiez votre connexion puis réessayez.',
        precheId: precheA.id,
        canRetry: true,
      });
      fixture.detectChanges();

      const banner = errorBanner();

      expect(banner).not.toBeNull();
      expect(banner?.textContent).toContain(
        'Impossible de charger ce prêche. Vérifiez votre connexion puis réessayez.',
      );
    });

    it('should expose accessibility attributes on the banner', () => {
      audio.currentPreche$.next(precheA);
      audio.error$.next({
        code: 'network',
        message: 'Erreur réseau.',
        precheId: precheA.id,
        canRetry: true,
      });
      fixture.detectChanges();

      const banner = errorBanner();

      expect(banner?.getAttribute('role')).toBe('alert');
      expect(banner?.getAttribute('aria-live')).toBe('polite');
      expect(closeErrorButton()?.getAttribute('aria-label')).toBe(
        "Fermer le message d'erreur",
      );
    });

    it('should show the retry button for a retryable error', () => {
      audio.currentPreche$.next(precheA);
      audio.error$.next({
        code: 'network',
        message: 'Erreur réseau.',
        precheId: precheA.id,
        canRetry: true,
      });
      fixture.detectChanges();

      expect(retryButton()).not.toBeNull();
    });

    it('should hide the retry button for a non-retryable error', () => {
      audio.currentPreche$.next(precheA);
      audio.error$.next({
        code: 'unsupported',
        message: "Ce format audio n'est pas pris en charge par votre navigateur.",
        precheId: precheA.id,
        canRetry: false,
      });
      fixture.detectChanges();

      expect(errorBanner()).not.toBeNull();
      expect(retryButton()).toBeNull();
    });

    it('should call retry() when the retry button is clicked', () => {
      audio.currentPreche$.next(precheA);
      audio.error$.next({
        code: 'network',
        message: 'Erreur réseau.',
        precheId: precheA.id,
        canRetry: true,
      });
      fixture.detectChanges();

      retryButton()?.click();

      expect(audio.retry).toHaveBeenCalledTimes(1);
    });

    it('should call clearError() when the close button is clicked', () => {
      audio.currentPreche$.next(precheA);
      audio.error$.next({
        code: 'network',
        message: 'Erreur réseau.',
        precheId: precheA.id,
        canRetry: true,
      });
      fixture.detectChanges();

      closeErrorButton()?.click();

      expect(audio.clearError).toHaveBeenCalledTimes(1);
    });

    it('should not render a banner without a current preche', () => {
      audio.error$.next({
        code: 'network',
        message: 'Erreur réseau.',
        precheId: precheA.id,
        canRetry: true,
      });
      fixture.detectChanges();

      expect(errorBanner()).toBeNull();
      expect(root().textContent?.trim()).toBe('');
    });

    it('should hide an error that belongs to another preche', () => {
      audio.currentPreche$.next(precheA);
      audio.error$.next({
        code: 'network',
        message: 'Erreur réseau.',
        precheId: precheB.id,
        canRetry: true,
      });
      fixture.detectChanges();

      expect(errorBanner()).toBeNull();
    });

    it('should not render technical details', () => {
      audio.currentPreche$.next(precheA);
      audio.error$.next({
        code: 'decode',
        message: 'Ce fichier audio est illisible ou endommagé.',
        precheId: precheA.id,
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
      audio.currentPreche$.next(precheA);
      audio.error$.next({
        code: 'unsupported',
        message: "Ce format audio n'est pas pris en charge par votre navigateur.",
        precheId: precheA.id,
        canRetry: false,
      });
      fixture.detectChanges();

      mainPlayButton().click();

      expect(audio.togglePlayPause).toHaveBeenCalledTimes(1);
      expect(audio.retry).not.toHaveBeenCalled();
      expect(retryButton()).toBeNull();
    });

    it('should delegate to togglePlayPause() for a retryable error', () => {
      audio.currentPreche$.next(precheA);
      audio.error$.next({
        code: 'network',
        message: 'Erreur réseau.',
        precheId: precheA.id,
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
