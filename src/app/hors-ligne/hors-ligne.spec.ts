import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';

import { AudioOfflineSources } from '../audio/audio-offline-sources';
import { toAudioTrack } from '../audio/adapters/preche.adapter';
import { PrechePlayer } from '../audio/preche-player';
import { AudioTrack } from '../model/audio-track.model';
import { Preche } from '../model/preche.model';
import { AUDIO_ELEMENT, AudioService } from '../services/audio';
import { DownloadService } from '../services/download-service';
import { HorsLigne } from './hors-ligne';

const preche: Preche = {
  id: 'preche-1',
  audioUrl: 'https://example.com/audio-1.mp3',
  duree: '10:00',
  imageUrl: 'https://example.com/image-1.jpg',
  oustaz: 'Oustaz A',
  theme: 'Theme A',
  titre: 'Le preche du matin',
};

/**
 * Faux élément audio : suffisant pour créer l'AudioService sans lecture réelle.
 */
function createAudioElement(): HTMLAudioElement {
  return {
    src: '',
    currentTime: 0,
    duration: Number.NaN,
    paused: true,
    error: null,
    load: vi.fn(),
    play: vi.fn(() => Promise.resolve()),
    pause: vi.fn(),
    removeAttribute: vi.fn(),
    onplay: null,
    onplaying: null,
    onpause: null,
    onwaiting: null,
    onended: null,
    onerror: null,
    ontimeupdate: null,
    onloadedmetadata: null,
    ondurationchange: null,
  } as unknown as HTMLAudioElement;
}

class FakeDownloadService {
  downloadedPreche$ = new BehaviorSubject<Preche[]>([]);
  storageStatus = { availability: 'available' };
}

describe('HorsLigne', () => {
  let component: HorsLigne;
  let fixture: ComponentFixture<HorsLigne>;
  let prechePlayer: PrechePlayer;
  let audioService: AudioService;
  let downloadService: FakeDownloadService;

  beforeEach(async () => {
    localStorage.clear();
    downloadService = new FakeDownloadService();
    await TestBed.configureTestingModule({
      imports: [HorsLigne],
      providers: [
        provideRouter([]),
        { provide: AUDIO_ELEMENT, useValue: createAudioElement() },
        { provide: AudioOfflineSources, useValue: { for: () => null } },
        { provide: DownloadService, useValue: downloadService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(HorsLigne);
    component = fixture.componentInstance;
    prechePlayer = TestBed.inject(PrechePlayer);
    audioService = TestBed.inject(AudioService);
    fixture.detectChanges();
    await fixture.whenStable();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should display the empty state when nothing is downloaded', () => {
    const compiled = fixture.nativeElement as HTMLElement;

    expect(compiled.textContent).toContain('Aucun prêche téléchargé');
  });

  it('should delegate playback to the preche player with the exact preche', () => {
    const playSpy = vi.spyOn(prechePlayer, 'play').mockImplementation(() => undefined);

    component.play(preche);

    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(playSpy).toHaveBeenCalledWith(preche);
  });

  it('should start playback when a downloaded card is activated with the Enter key', () => {
    const playSpy = vi.spyOn(prechePlayer, 'play').mockImplementation(() => undefined);

    downloadService.downloadedPreche$.next([preche]);
    fixture.detectChanges();

    const card = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
      '[tabindex="0"]',
    );

    expect(card).not.toBeNull();
    expect(card?.getAttribute('role')).toBe('button');
    expect(card?.getAttribute('tabindex')).toBe('0');

    card?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(playSpy).toHaveBeenCalledWith(preche);
  });

  it('should start playback when a downloaded card is activated with the Space key', () => {
    const playSpy = vi.spyOn(prechePlayer, 'play').mockImplementation(() => undefined);

    downloadService.downloadedPreche$.next([preche]);
    fixture.detectChanges();

    const card = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
      '[tabindex="0"]',
    );

    expect(card).not.toBeNull();

    const event = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    card?.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(playSpy).toHaveBeenCalledWith(preche);
  });

  it('should not start playback when a nested control is activated on a downloaded card', () => {
    const playSpy = vi.spyOn(prechePlayer, 'play').mockImplementation(() => undefined);

    downloadService.downloadedPreche$.next([preche]);
    fixture.detectChanges();

    const card = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
      '[tabindex="0"]',
    );
    const removeButton = card?.querySelector('button');

    expect(card).not.toBeNull();
    expect(removeButton).not.toBeNull();

    removeButton?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    expect(playSpy).not.toHaveBeenCalled();
  });

  it('should identify the current track with the projected preche track', () => {
    const isCurrentTrackSpy = vi.spyOn(audioService, 'isCurrentTrack').mockReturnValue(true);

    expect(component.isCurrentPlaying(preche)).toBe(true);
    expect(isCurrentTrackSpy).toHaveBeenCalledWith(toAudioTrack(preche));
  });

  it('should not confuse another library sharing the same id', () => {
    const khassida: AudioTrack = { ...toAudioTrack(preche), library: 'khassidas' };

    audioService.playTrack(toAudioTrack(preche));
    expect(component.isCurrentPlaying(preche)).toBe(true);

    audioService.playTrack(khassida);
    expect(component.isCurrentPlaying(preche)).toBe(false);
  });

  it('should display the storage unavailable state instead of the empty list', async () => {
    TestBed.resetTestingModule();
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('access denied');
    });

    await TestBed.configureTestingModule({
      imports: [HorsLigne],
      providers: [
        provideRouter([]),
        { provide: AUDIO_ELEMENT, useValue: createAudioElement() },
        { provide: AudioOfflineSources, useValue: { for: () => null } },
      ],
    }).compileComponents();

    const unavailableFixture = TestBed.createComponent(HorsLigne);
    unavailableFixture.detectChanges();
    await unavailableFixture.whenStable();

    const compiled = unavailableFixture.nativeElement as HTMLElement;

    expect(unavailableFixture.componentInstance.isStorageUnavailable).toBe(true);
    expect(compiled.textContent).toContain('indisponibles');
    expect(compiled.textContent).not.toContain('Aucun prêche téléchargé');
  });
});
