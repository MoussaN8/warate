import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ChangeDetectorRef } from '@angular/core';
import { provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';

import { AudioOfflineSources } from '../audio/audio-offline-sources';
import { toAudioTrack } from '../audio/adapters/preche.adapter';
import { PrechePlayer } from '../audio/preche-player';
import { AudioTrack } from '../model/audio-track.model';
import { Preche } from '../model/preche.model';
import { AUDIO_ELEMENT, AudioService } from '../services/audio';
import { FavorisService } from '../services/favoris';
import { Favoris } from './favoris';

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

class FakeFavorisService {
  favorisWarate$ = new BehaviorSubject<Preche[]>([]);
  readOnly = false;
  get isReadOnly(): boolean {
    return this.readOnly;
  }
  toggleFavoris = vi.fn();
}

describe('Favoris', () => {
  let component: Favoris;
  let fixture: ComponentFixture<Favoris>;
  let prechePlayer: PrechePlayer;
  let audioService: AudioService;
  let favoris: FakeFavorisService;

  /** Évite le double contrôle zoneless lors d'une mutation de flux. */
  function detectChanges(): void {
    fixture.componentRef.injector.get(ChangeDetectorRef).detectChanges();
  }

  beforeEach(async () => {
    localStorage.clear();
    favoris = new FakeFavorisService();
    await TestBed.configureTestingModule({
      imports: [Favoris],
      providers: [
        provideRouter([]),
        { provide: AUDIO_ELEMENT, useValue: createAudioElement() },
        { provide: AudioOfflineSources, useValue: { for: () => null } },
        { provide: FavorisService, useValue: favoris },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(Favoris);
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

  it('should display the empty state when there is no favorite', () => {
    const compiled = fixture.nativeElement as HTMLElement;

    expect(compiled.textContent).toContain('Aucun favori pour le moment');
  });

  it('should delegate playback to the preche player with the exact preche', () => {
    const playSpy = vi.spyOn(prechePlayer, 'play').mockImplementation(() => undefined);

    component.play(preche);

    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(playSpy).toHaveBeenCalledWith(preche);
  });

  it('should start playback when a favorite card is activated with the Enter key', () => {
    const playSpy = vi.spyOn(prechePlayer, 'play').mockImplementation(() => undefined);

    component.precheFavoris = [preche];
    component.isLoading = false;
    fixture.componentRef.injector.get(ChangeDetectorRef).detectChanges();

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

  it('should start playback when a favorite card is activated with the Space key', () => {
    const playSpy = vi.spyOn(prechePlayer, 'play').mockImplementation(() => undefined);

    component.precheFavoris = [preche];
    component.isLoading = false;
    fixture.componentRef.injector.get(ChangeDetectorRef).detectChanges();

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

  it('should not start playback when a nested control is activated on a favorite card', () => {
    const playSpy = vi.spyOn(prechePlayer, 'play').mockImplementation(() => undefined);

    component.precheFavoris = [preche];
    component.isLoading = false;
    fixture.componentRef.injector.get(ChangeDetectorRef).detectChanges();

    const card = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
      '[tabindex="0"]',
    );
    const removeButton = card?.querySelector('button');

    expect(card).not.toBeNull();
    expect(removeButton).not.toBeNull();

    removeButton?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    expect(playSpy).not.toHaveBeenCalled();
  });

  it('should remove a favorite and update the list immediately', () => {
    favoris.favorisWarate$.next([preche]);
    favoris.toggleFavoris.mockImplementation(() => favoris.favorisWarate$.next([]));
    detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const removeButton = compiled.querySelector<HTMLButtonElement>(
      'button[title="Retirer des favoris"]',
    );

    expect(removeButton).not.toBeNull();
    expect(removeButton?.getAttribute('aria-label')).toBe(`Retirer ${preche.titre} des favoris`);

    removeButton?.click();
    detectChanges();

    expect(favoris.toggleFavoris).toHaveBeenCalledTimes(1);
    expect(favoris.toggleFavoris).toHaveBeenCalledWith(preche);
    expect(compiled.textContent).toContain('Aucun favori pour le moment');
  });

  it('should not start playback when the remove button is clicked', () => {
    const playSpy = vi.spyOn(prechePlayer, 'play').mockImplementation(() => undefined);

    favoris.favorisWarate$.next([preche]);
    detectChanges();

    const removeButton = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      'button[title="Retirer des favoris"]',
    );

    removeButton?.click();
    detectChanges();

    expect(playSpy).not.toHaveBeenCalled();
  });

  it('should keep the favorite visible and report a storage error when removal fails', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    favoris.favorisWarate$.next([preche]);
    favoris.toggleFavoris.mockImplementation(() => {
      favoris.readOnly = true;
      throw new Error('read-only');
    });
    detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    compiled.querySelector<HTMLButtonElement>('button[title="Retirer des favoris"]')?.click();
    detectChanges();

    expect(consoleError).toHaveBeenCalledWith(
      'Erreur lors du retrait du favori :',
      expect.any(Error),
    );
    expect(compiled.textContent).toContain('Impossible de retirer ce favori');
    expect(compiled.textContent).toContain(preche.titre);

    compiled
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Fermer le message d\'erreur des favoris"]',
      )
      ?.click();
    detectChanges();

    expect(compiled.textContent).not.toContain('Impossible de retirer ce favori');
    expect(compiled.textContent).toContain('restent consultables');

    consoleError.mockRestore();
  });

  it('should display the normal empty state when the list is empty and storage is read-only', () => {
    favoris.readOnly = true;
    favoris.favorisWarate$.next([]);
    detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;

    expect(component.favorisReadOnly).toBe(true);
    expect(compiled.textContent).toContain('Aucun favori pour le moment');
    expect(compiled.textContent).not.toContain('indisponibles');
  });

  it('should keep showing favorites in read-only mode instead of hiding them', () => {
    favoris.readOnly = true;
    favoris.favorisWarate$.next([preche]);
    detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;

    expect(component.favorisReadOnly).toBe(true);
    expect(compiled.textContent).toContain(preche.titre);
    expect(compiled.textContent).toContain('restent consultables');
    expect(compiled.textContent).not.toContain('Vos favoris sont indisponibles');
  });

  it('should reflect an external favorites update without reloading', () => {
    const compiled = fixture.nativeElement as HTMLElement;

    favoris.favorisWarate$.next([preche]);
    detectChanges();

    expect(compiled.textContent).toContain(preche.titre);

    favoris.favorisWarate$.next([]);
    detectChanges();

    expect(compiled.textContent).toContain('Aucun favori pour le moment');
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

  it('should display the normal empty state when storage is read-only and no favorite is loaded', async () => {
    TestBed.resetTestingModule();
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('access denied');
    });

    await TestBed.configureTestingModule({
      imports: [Favoris],
      providers: [
        provideRouter([]),
        { provide: AUDIO_ELEMENT, useValue: createAudioElement() },
        { provide: AudioOfflineSources, useValue: { for: () => null } },
      ],
    }).compileComponents();

    const readOnlyFixture = TestBed.createComponent(Favoris);
    readOnlyFixture.detectChanges();
    await readOnlyFixture.whenStable();

    const compiled = readOnlyFixture.nativeElement as HTMLElement;

    // isReadOnly ne prouve pas l'échec de lecture : une liste vide reste vide.
    expect(readOnlyFixture.componentInstance.favorisReadOnly).toBe(true);
    expect(compiled.textContent).toContain('Aucun favori pour le moment');
    expect(compiled.textContent).not.toContain('Vos favoris sont indisponibles');
  });
});
