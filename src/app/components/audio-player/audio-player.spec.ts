import { ComponentFixture, TestBed } from '@angular/core/testing';
import { computed, signal, WritableSignal } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

import { TrackActions, TrackActionsRegistry } from '../../audio/track-actions';
import { PrecheTrackCatalog } from '../../audio/preche-track-catalog';
import { LibraryTrackCatalog } from '../../audio/library-track-catalog';
import { AudioTrack, audioTrackKey } from '../../model/audio-track.model';
import { DownloadState } from '../../model/download-state.model';
import {
  createDownloadFailure,
  DownloadOutcome,
  DownloadOutcomeFailure,
} from '../../model/download-outcome.model';
import { Preche } from '../../model/preche.model';
import { AudioService } from '../../services/audio';
import { DownloadService } from '../../services/download-service';
import { FullAudioPlayerService } from '../../services/full-audio-player.service';
import { AudioPlayerComponent } from './audio-player';

const track: AudioTrack = {
  id: 'preche-a',
  library: 'preches',
  audioUrl: 'https://example.com/audio-a.mp3',
  titre: 'Preche A',
  interprete: 'Oustaz A',
  imageUrl: 'https://example.com/image-a.jpg',
};

const preche: Preche = {
  id: track.id,
  audioUrl: track.audioUrl,
  duree: '20:18',
  imageUrl: track.imageUrl ?? '',
  oustaz: 'Oustaz A',
  theme: 'Le coeur',
  titre: track.titre,
};

class FakeAudioService {
  currentTrack$ = new BehaviorSubject<AudioTrack | null>(track);
  isPlaying$ = new BehaviorSubject(false);
  currentTime$ = new BehaviorSubject(0);
  duration$ = new BehaviorSubject(0);

  togglePlayPause = vi.fn();
  seekTo = vi.fn();
}

class FakeFullAudioPlayerService {
  private readonly open = signal(true);
  readonly isOpen = this.open.asReadonly();
  closePlayer = vi.fn(() => this.open.set(false));
}

class FakePrecheTrackCatalog {
  get = vi.fn((_track: AudioTrack): Preche | null => preche);
}

class FakeLibraryTrackCatalog {
  get = vi.fn((): null => null);
}

class FakeTrackActionsRegistry {
  actions: TrackActions | null = null;
  for = vi.fn((_library: AudioTrack['library']): TrackActions | null => this.actions);
}

function completedOutcome(): DownloadOutcome {
  return {
    status: 'completed',
    trackKey: audioTrackKey(track),
    audioUrl: track.audioUrl,
    loaded: 1,
    total: 1,
    bytes: 1,
  };
}

function failedOutcome(canRetry = true): DownloadOutcomeFailure {
  return createDownloadFailure('network', audioTrackKey(track), track.audioUrl, { canRetry });
}

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });

  return { promise, resolve };
}

function createActions(download: TrackActions['download']) {
  const downloadedKeys: WritableSignal<ReadonlySet<string>> = signal(new Set<string>());

  return {
    downloadedKeys,
    isFavorite: vi.fn((): boolean => false),
    isFavoriteSignal: vi.fn(() => computed(() => false)),
    toggleFavorite: vi.fn(),
    isDownloaded: vi.fn((item: AudioTrack): boolean => downloadedKeys().has(audioTrackKey(item))),
    isDownloadedSignal: vi.fn((item: AudioTrack) =>
      computed(() => downloadedKeys().has(audioTrackKey(item))),
    ),
    download,
  } satisfies TrackActions & { downloadedKeys: WritableSignal<ReadonlySet<string>> };
}

describe('AudioPlayerComponent', () => {
  let component: AudioPlayerComponent;
  let fixture: ComponentFixture<AudioPlayerComponent>;
  let registry: FakeTrackActionsRegistry;
  let downloadState: WritableSignal<DownloadState | null>;

  async function setup(actions: TrackActions): Promise<void> {
    registry = new FakeTrackActionsRegistry();
    registry.actions = actions;
    downloadState = signal<DownloadState | null>(null);

    const downloads = {
      downloadState: downloadState.asReadonly(),
    };

    await TestBed.configureTestingModule({
      imports: [AudioPlayerComponent],
      providers: [
        { provide: AudioService, useValue: new FakeAudioService() },
        { provide: FullAudioPlayerService, useValue: new FakeFullAudioPlayerService() },
        { provide: TrackActionsRegistry, useValue: registry },
        { provide: PrecheTrackCatalog, useValue: new FakePrecheTrackCatalog() },
        { provide: LibraryTrackCatalog, useValue: new FakeLibraryTrackCatalog() },
        { provide: DownloadService, useValue: downloads },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AudioPlayerComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function downloadButton(): HTMLButtonElement {
    const button = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('button'),
    ).find((item) =>
      /Télécharger|Téléchargement|Disponible/.test(item.getAttribute('aria-label') ?? ''),
    );

    if (button === undefined) {
      throw new Error('Bouton de téléchargement introuvable.');
    }

    return button as HTMLButtonElement;
  }

  function render(): void {
    fixture.detectChanges();
  }

  it('affiche un chargement visible et désactive le bouton pendant le transfert', async () => {
    const request = deferred<DownloadOutcome>();
    const actions = createActions(() => request.promise);
    await setup(actions);

    const button = downloadButton();
    expect(button.getAttribute('aria-busy')).toBe('false');
    expect(button.disabled).toBe(false);

    button.click();
    render();

    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.disabled).toBe(true);
    expect(button.textContent).toContain('Téléchargement…');

    request.resolve(completedOutcome());
    await fixture.whenStable();
    render();

    expect(button.getAttribute('aria-busy')).toBe('false');
    expect(button.disabled).toBe(false);
    expect(button.textContent).toContain('Hors-ligne');
  });

  it('affiche le pourcentage de progression publié par le moteur', async () => {
    const actions = createActions(() => deferred<DownloadOutcome>().promise);
    await setup(actions);

    downloadState.set({
      trackKey: audioTrackKey(track),
      audioUrl: track.audioUrl,
      phase: 'downloading',
      loaded: 50,
      total: 100,
    });
    render();

    expect(downloadButton().textContent).toContain('Téléchargement… 50 %');
    expect(downloadButton().getAttribute('aria-busy')).toBe('true');
  });

  it('affiche un message d’erreur et permet de réessayer', async () => {
    const download = vi.fn(() => Promise.resolve(failedOutcome()));
    await setup(createActions(download));

    downloadButton().click();
    await fixture.whenStable();
    render();

    const alert = (fixture.nativeElement as HTMLElement).querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('La connexion a échoué');

    const retry = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('button'),
    ).find((button) => button.textContent?.trim() === 'Réessayer');
    expect(retry).toBeDefined();

    retry?.click();
    render();
    expect(download).toHaveBeenCalledTimes(2);
  });

  it('ignore un double clic avant la fin du transfert', async () => {
    const request = deferred<DownloadOutcome>();
    const download = vi.fn(() => request.promise);
    await setup(createActions(download));

    downloadButton().click();
    render();
    downloadButton().click();

    expect(download).toHaveBeenCalledTimes(1);

    request.resolve(completedOutcome());
    await fixture.whenStable();
  });
});
