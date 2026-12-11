import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ChangeDetectorRef, signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';

import { AudioOfflineSources } from '../audio/audio-offline-sources';
import { LibraryTrackCatalog } from '../audio/library-track-catalog';
import { LibraryPlayer } from '../audio/library-player';
import { LibraryTrackProjection } from '../audio/adapters/library.adapter';
import { PrechePlayer } from '../audio/preche-player';
import { toAudioTrack } from '../audio/adapters/preche.adapter';
import { AudioLibrary, AudioTrack, audioTrackKey } from '../model/audio-track.model';
import { Preche } from '../model/preche.model';
import { StoredTrack, StoredTrackDisplay } from '../model/stored-track.model';
import { toStoredTrackFromPreche } from '../storage/stored-track.mapper';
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

const khassida: AudioTrack = {
  id: 'rec-1',
  library: 'khassidas',
  workId: 'work-1',
  audioUrl: 'https://example.com/khassida-1.mp3',
  titre: 'Le poème du matin',
  interprete: 'Ahmadou Ndiaye',
};

const khassidaDisplay: StoredTrackDisplay = {
  author: 'Cheikh Ahmadou Bamba',
  category: 'Panégyrique',
  duration: '10:00',
};

const khassidaStored: StoredTrack = {
  track: khassida,
  display: khassidaDisplay,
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
  favoriteKeys = signal<ReadonlySet<string>>(new Set<string>());
  listFavoriteTracks = vi.fn((_library?: AudioLibrary): StoredTrack[] => []);
  toggleFavoris = vi.fn((preche: Preche) => {
    const key = `preches:${preche.id}`;
    const current = new Set(this.favoriteKeys());
    current.delete(key);
    this.favoriteKeys.set(current);
  });
  toggleTrack = vi.fn((_track: AudioTrack, _display?: StoredTrackDisplay) => {
    const current = new Set(this.favoriteKeys());
    current.delete(audioTrackKey(_track));
    this.favoriteKeys.set(current);
  });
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

  it('should display favorites of the three libraries with their source information', () => {
    favoris.listFavoriteTracks.mockReturnValue([toStoredTrackFromPreche(preche), khassidaStored]);
    favoris.favoriteKeys.set(
      new Set([audioTrackKey(toStoredTrackFromPreche(preche).track), audioTrackKey(khassida)]),
    );
    component.isLoading = false;
    detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;

    expect(component.favorites()).toHaveLength(2);
    expect(compiled.textContent).toContain('Le preche du matin');
    expect(compiled.textContent).toContain('Khassidas');
    expect(compiled.textContent).toContain('Le poème du matin');
    expect(compiled.textContent).toContain('Cheikh Ahmadou Bamba');
  });

  it('should delegate playback of a preches favorite to the preche player with the exact preche', () => {
    const playSpy = vi.spyOn(prechePlayer, 'play').mockImplementation(() => undefined);
    const stored = toStoredTrackFromPreche(preche);

    component.play(stored);

    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(playSpy).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'preche-1', titre: 'Le preche du matin' }),
    );
  });

  it('should delegate playback of a khassida favorite to the library player with the projection', () => {
    const catalog = TestBed.inject(LibraryTrackCatalog);
    const libraryPlayer = TestBed.inject(LibraryPlayer);
    const projection: LibraryTrackProjection = {
      track: khassidaStored.track,
      display: khassidaDisplay,
    };
    const playSpy = vi.spyOn(libraryPlayer, 'play');
    const getSpy = vi.spyOn(catalog, 'get').mockReturnValue(projection);

    component.play(khassidaStored);

    expect(getSpy).toHaveBeenCalledWith(khassidaStored.track);
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(playSpy).toHaveBeenCalledWith(projection);
  });

  it('should ignore playback when the library favorite has no projection', () => {
    const libraryPlayer = TestBed.inject(LibraryPlayer);
    const playSpy = vi.spyOn(libraryPlayer, 'play');
    const catalog = TestBed.inject(LibraryTrackCatalog);
    const getSpy = vi.spyOn(catalog, 'get').mockReturnValue(null);

    component.play(khassidaStored);

    expect(getSpy).toHaveBeenCalledWith(khassidaStored.track);
    expect(playSpy).not.toHaveBeenCalled();
  });

  it('should start playback when a favorite card is activated with the Enter key', () => {
    const playSpy = vi.spyOn(prechePlayer, 'play').mockImplementation(() => undefined);

    favoris.listFavoriteTracks.mockReturnValue([toStoredTrackFromPreche(preche)]);
    favoris.favoriteKeys.set(new Set([audioTrackKey(toStoredTrackFromPreche(preche).track)]));
    component.isLoading = false;
    detectChanges();

    const card = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
      '[tabindex="0"]',
    );

    expect(card).not.toBeNull();
    card?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(playSpy).toHaveBeenCalledWith(expect.objectContaining({ id: 'preche-1' }));
  });

  it('should not start playback when a nested control is activated on a favorite card', () => {
    const playSpy = vi.spyOn(prechePlayer, 'play').mockImplementation(() => undefined);

    favoris.listFavoriteTracks.mockReturnValue([toStoredTrackFromPreche(preche)]);
    favoris.favoriteKeys.set(new Set([audioTrackKey(toStoredTrackFromPreche(preche).track)]));
    component.isLoading = false;
    detectChanges();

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
    favoris.listFavoriteTracks.mockReturnValue([toStoredTrackFromPreche(preche)]);
    favoris.favoriteKeys.set(new Set([audioTrackKey(toStoredTrackFromPreche(preche).track)]));
    component.isLoading = false;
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
    expect(favoris.toggleFavoris).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'preche-1', titre: 'Le preche du matin' }),
    );
    expect(compiled.textContent).toContain('Aucun favori pour le moment');
  });

  it('should remove a library favorite through the generic track toggle', () => {
    favoris.listFavoriteTracks.mockReturnValue([khassidaStored]);
    favoris.favoriteKeys.set(new Set([audioTrackKey(khassida)]));
    component.isLoading = false;
    detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const removeButton = compiled.querySelector<HTMLButtonElement>(
      'button[title="Retirer des favoris"]',
    );

    expect(removeButton).not.toBeNull();

    removeButton?.click();
    detectChanges();

    expect(favoris.toggleTrack).toHaveBeenCalledTimes(1);
    expect(favoris.toggleTrack).toHaveBeenCalledWith(khassida, khassidaDisplay);
  });

  it('should not start playback when the remove button is clicked', () => {
    const playSpy = vi.spyOn(prechePlayer, 'play').mockImplementation(() => undefined);

    favoris.listFavoriteTracks.mockReturnValue([toStoredTrackFromPreche(preche)]);
    favoris.favoriteKeys.set(new Set([audioTrackKey(toStoredTrackFromPreche(preche).track)]));
    component.isLoading = false;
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

    favoris.listFavoriteTracks.mockReturnValue([toStoredTrackFromPreche(preche)]);
    favoris.favoriteKeys.set(new Set([audioTrackKey(toStoredTrackFromPreche(preche).track)]));
    favoris.toggleFavoris.mockImplementation(() => {
      favoris.readOnly = true;
      throw new Error('read-only');
    });
    component.isLoading = false;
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

  it('should display the normal empty state when storage is read-only and no favorite is loaded', () => {
    favoris.readOnly = true;
    favoris.listFavoriteTracks.mockReturnValue([]);
    favoris.favoriteKeys.set(new Set<string>());
    component.isLoading = false;
    detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;

    expect(component.favorisReadOnly).toBe(true);
    expect(compiled.textContent).toContain('Aucun favori pour le moment');
    expect(compiled.textContent).not.toContain('indisponibles');
  });

  it('should keep showing favorites in read-only mode instead of hiding them', () => {
    favoris.readOnly = true;
    favoris.listFavoriteTracks.mockReturnValue([toStoredTrackFromPreche(preche)]);
    favoris.favoriteKeys.set(new Set([audioTrackKey(toStoredTrackFromPreche(preche).track)]));
    component.isLoading = false;
    detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;

    expect(component.favorisReadOnly).toBe(true);
    expect(compiled.textContent).toContain(preche.titre);
    expect(compiled.textContent).toContain('restent consultables');
    expect(compiled.textContent).not.toContain('Vos favoris sont indisponibles');
  });

  it('should reflect an external favorites update without reloading', () => {
    favoris.listFavoriteTracks.mockReturnValue([toStoredTrackFromPreche(preche)]);
    favoris.favoriteKeys.set(new Set([audioTrackKey(toStoredTrackFromPreche(preche).track)]));
    component.isLoading = false;
    detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;

    expect(compiled.textContent).toContain(preche.titre);

    favoris.favoriteKeys.set(new Set<string>());
    detectChanges();

    expect(compiled.textContent).toContain('Aucun favori pour le moment');
  });

  it('should identify the current track with the projected track', () => {
    const isCurrentTrackSpy = vi.spyOn(audioService, 'isCurrentTrack').mockReturnValue(true);

    expect(component.isCurrentPlaying(toStoredTrackFromPreche(preche))).toBe(true);
    expect(isCurrentTrackSpy).toHaveBeenCalledWith(expect.objectContaining({ id: 'preche-1' }));
  });

  it('should not confuse another library sharing the same id', () => {
    const khassidaEntry: StoredTrack = {
      track: { ...khassida, library: 'khassidas' },
      display: khassidaStored.display,
    };

    audioService.playTrack(toAudioTrack(preche));
    expect(component.isCurrentPlaying(toStoredTrackFromPreche(preche))).toBe(true);

    audioService.playTrack(khassidaEntry.track);
    expect(component.isCurrentPlaying(toStoredTrackFromPreche(preche))).toBe(false);
  });

  describe('with the real FavorisService', () => {
    let realFixture: ComponentFixture<Favoris>;
    let service: FavorisService;

    beforeEach(async () => {
      TestBed.resetTestingModule();
      localStorage.clear();
      await TestBed.configureTestingModule({
        imports: [Favoris],
        providers: [
          provideRouter([]),
          { provide: AUDIO_ELEMENT, useValue: createAudioElement() },
          { provide: AudioOfflineSources, useValue: { for: () => null } },
        ],
      }).compileComponents();

      realFixture = TestBed.createComponent(Favoris);
      service = TestBed.inject(FavorisService);
      realFixture.detectChanges();
      await realFixture.whenStable();
    });

    it('should react to a real toggle of a library favorite', () => {
      const realComponent = realFixture.componentInstance;

      expect(realComponent.favorites()).toHaveLength(0);

      service.toggleTrack(khassida, khassidaDisplay);
      realFixture.detectChanges();

      expect(realComponent.favorites()).toHaveLength(1);
      expect(realComponent.favorites()[0].track.id).toBe(khassida.id);
      expect((realFixture.nativeElement as HTMLElement).textContent).toContain('Khassidas');

      service.toggleTrack(khassida, khassidaDisplay);
      realFixture.detectChanges();

      expect(realComponent.favorites()).toHaveLength(0);
      expect((realFixture.nativeElement as HTMLElement).textContent).toContain(
        'Aucun favori pour le moment',
      );
    });

    it('should react to an external favorites change through the real service', () => {
      const realComponent = realFixture.componentInstance;

      service.toggleTrack(khassida, khassidaDisplay);
      realFixture.detectChanges();
      expect(realComponent.favorites()).toHaveLength(1);

      localStorage.setItem(
        'warate_favoris',
        JSON.stringify({ version: 2, items: [toStoredTrackFromPreche(preche)] }),
      );

      expect(service.syncFromExternalStorage()).toBe(true);
      realFixture.detectChanges();

      expect(realComponent.favorites()).toHaveLength(1);
      expect(realComponent.favorites()[0].track.id).toBe(preche.id);
      expect((realFixture.nativeElement as HTMLElement).textContent).toContain(
        'Le preche du matin',
      );
    });
  });
});
