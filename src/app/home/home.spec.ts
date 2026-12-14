import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError, Subject } from 'rxjs';

import { AudioOfflineSources } from '../audio/audio-offline-sources';
import { toAudioTrack } from '../audio/adapters/preche.adapter';
import { PrechePlayer } from '../audio/preche-player';
import { AudioTrack } from '../model/audio-track.model';
import { Preche } from '../model/preche.model';
import { AUDIO_ELEMENT, AudioService } from '../services/audio';
import { PRECHE_SOURCE } from '../services/preche-source';
import { LibraryCatalogService, LibraryWorkTrack } from '../services/library-catalog.service';
import { WorkLibrary } from '../model/audio-track.model';
import { Home } from './home';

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

const preches: Preche[] = [
  {
    id: 'preche-1',
    audioUrl: 'https://example.com/audio-1.mp3',
    duree: '10:00',
    imageUrl: 'https://example.com/image-1.jpg',
    oustaz: 'Oustaz A',
    theme: 'Theme A',
    titre: 'Le preche du matin',
  },
  {
    id: 'preche-2',
    audioUrl: 'https://example.com/audio-2.mp3',
    duree: '20:00',
    imageUrl: 'https://example.com/image-2.jpg',
    oustaz: 'Oustaz B',
    theme: 'Theme B',
    titre: 'Le preche du soir',
  },
];

describe('Home', () => {
  let component: Home;
  let fixture: ComponentFixture<Home>;
  let prechePlayer: PrechePlayer;
  let audioService: AudioService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [Home],
      providers: [
        provideRouter([]),
        { provide: AUDIO_ELEMENT, useValue: createAudioElement() },
        { provide: AudioOfflineSources, useValue: { for: () => null } },
        {
          provide: PRECHE_SOURCE,
          useValue: { getPreches: () => of(preches) },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(Home);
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

  it('should load the preches and build the oustaz list', () => {
    expect(component.allPreches).toEqual(preches);
    expect(component.oustazs).toEqual(['Tous', 'Oustaz A', 'Oustaz B']);
    expect(component.heroPreche).toBeDefined();
    expect(component.isLoading).toBe(false);
  });

  it('should filter preches by search query', () => {
    component.searchQuery = 'matin';
    component.applyFilter();

    expect(component.filteredPreches).toEqual([preches[0]]);
  });

  it('should filter immediately when the search value changes', () => {
    component.onSearchQueryChange('matin');

    expect(component.searchActive).toBe(true);
    expect(component.filteredPreches).toEqual([preches[0]]);
  });

  it('should ignore an incomplete preche while searching', () => {
    component.allPreches = [
      { ...preches[0], id: 'incomplete', titre: undefined as unknown as string },
    ];
    component.onSearchQueryChange('matin');

    expect(component.filteredPreches).toEqual([]);
  });

  it('should filter preches by oustaz', () => {
    component.selectOustaz('Oustaz B');

    expect(component.selectedOustaz).toBe('Oustaz B');
    expect(component.filteredPreches).toEqual([preches[1]]);
  });

  it('should reset the oustaz filter with Tous', () => {
    component.selectOustaz('Oustaz B');
    component.selectOustaz('Tous');

    expect(component.selectedOustaz).toBe('');
    expect(component.filteredPreches).toEqual(preches);
  });

  it('should delegate playback to the preche player with the exact preche', () => {
    const playSpy = vi.spyOn(prechePlayer, 'play').mockImplementation(() => undefined);

    component.play(preches[0]);

    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(playSpy).toHaveBeenCalledWith(preches[0]);
  });

  it('should start playback when a card is activated with the Enter key', () => {
    const playSpy = vi.spyOn(prechePlayer, 'play').mockImplementation(() => undefined);

    const card = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
      '[tabindex="0"]',
    );

    expect(card).not.toBeNull();
    expect(card?.getAttribute('role')).toBe('button');
    expect(card?.getAttribute('tabindex')).toBe('0');

    card?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(playSpy).toHaveBeenCalledWith(preches[0]);
  });

  it('should start playback when a card is activated with the Space key', () => {
    const playSpy = vi.spyOn(prechePlayer, 'play').mockImplementation(() => undefined);

    const card = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
      '[tabindex="0"]',
    );

    expect(card).not.toBeNull();

    const event = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    card?.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(playSpy).toHaveBeenCalledWith(preches[0]);
  });

  it('should delegate hero playback to the preche player with the exact preche', () => {
    const playSpy = vi.spyOn(prechePlayer, 'play').mockImplementation(() => undefined);

    component.toggleHeroPlay(preches[0]);

    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(playSpy).toHaveBeenCalledWith(preches[0]);
  });

  it('should identify the current track with the projected preche track', () => {
    const isCurrentTrackSpy = vi.spyOn(audioService, 'isCurrentTrack').mockReturnValue(true);

    expect(component.isCurrentPlaying(preches[0])).toBe(true);
    expect(isCurrentTrackSpy).toHaveBeenCalledWith(toAudioTrack(preches[0]));
  });

  it('should not confuse another library sharing the same id', () => {
    const preche = preches[0];
    const khassida: AudioTrack = { ...toAudioTrack(preche), library: 'khassidas' };

    audioService.playTrack(toAudioTrack(preche));
    expect(component.isCurrentPlaying(preche)).toBe(true);

    audioService.playTrack(khassida);
    expect(component.isCurrentPlaying(preche)).toBe(false);
  });

  it('should display the error state when loading fails and not the empty state', async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [Home],
      providers: [
        provideRouter([]),
        { provide: AUDIO_ELEMENT, useValue: createAudioElement() },
        { provide: AudioOfflineSources, useValue: { for: () => null } },
        {
          provide: PRECHE_SOURCE,
          useValue: { getPreches: () => throwError(() => new Error('network')) },
        },
      ],
    }).compileComponents();

    const errorFixture = TestBed.createComponent(Home);
    errorFixture.detectChanges();
    await errorFixture.whenStable();

    const compiled = errorFixture.nativeElement as HTMLElement;

    expect(errorFixture.componentInstance.errorMessage).toBe(
      'Impossible de charger les prêches pour le moment.',
    );
    expect(errorFixture.componentInstance.isLoading).toBe(false);
    expect(compiled.textContent).toContain('Impossible de charger les prêches');
    expect(compiled.textContent).not.toContain('Aucun prêche trouvé');
  });

  it('should retry the load after an error and reach the success state', async () => {
    TestBed.resetTestingModule();
    let source: Subject<Preche[]> = new Subject<Preche[]>();
    await TestBed.configureTestingModule({
      imports: [Home],
      providers: [
        provideRouter([]),
        { provide: AUDIO_ELEMENT, useValue: createAudioElement() },
        { provide: AudioOfflineSources, useValue: { for: () => null } },
        { provide: PRECHE_SOURCE, useValue: { getPreches: () => source } },
      ],
    }).compileComponents();

    const retryFixture = TestBed.createComponent(Home);
    retryFixture.detectChanges();
    await retryFixture.whenStable();

    const retryComponent = retryFixture.componentInstance as Home;

    source.error(new Error('network'));
    await retryFixture.whenStable();

    expect(retryComponent.errorMessage).toBe('Impossible de charger les prêches pour le moment.');
    expect(retryComponent.isLoading).toBe(false);

    source = new Subject<Preche[]>();
    retryComponent.retryLoad();

    // Le début de la nouvelle tentative repasse en état de chargement.
    expect(retryComponent.isLoading).toBe(true);
    expect(retryComponent.errorMessage).toBeNull();

    source.next(preches);
    await retryFixture.whenStable();

    expect(retryComponent.isLoading).toBe(false);
    expect(retryComponent.errorMessage).toBeNull();

    const retryCompiled = retryFixture.nativeElement as HTMLElement;
    expect(retryCompiled.textContent).toContain('Le preche du matin');
    expect(retryCompiled.textContent).not.toContain('Impossible de charger les prêches');
  });

  it('should filter the whole page by library', () => {
    component.selectLibraryFilter('khassidas');

    expect(component.showPrechesSection).toBe(false);
    expect(component.quickCards.every((card) => card.library === 'khassidas')).toBe(true);

    component.selectLibraryFilter('preches');

    expect(component.showPrechesSection).toBe(true);
    expect(component.quickCards.every((card) => card.library === 'preches')).toBe(true);
  });

  it('should cap the preche preview and expand it on demand', () => {
    component.allPreches = Array.from({ length: 8 }, (_, index) => ({
      ...preches[0],
      id: `preche-${index}`,
      titre: `Prêche ${index}`,
    }));
    component.applyFilter();

    expect(component.visiblePreches).toHaveLength(6);
    expect(component.hasMorePreches).toBe(true);

    component.togglePreches();

    expect(component.visiblePreches).toHaveLength(8);
    expect(component.hasMorePreches).toBe(true);
  });

  it('should show every matching preche while searching', () => {
    component.allPreches = Array.from({ length: 8 }, (_, index) => ({
      ...preches[0],
      id: `preche-${index}`,
      titre: `Leçon ${index}`,
    }));

    component.searchQuery = 'leçon';
    component.applyFilter();

    expect(component.searchActive).toBe(true);
    expect(component.visiblePreches).toHaveLength(8);
    expect(component.hasMorePreches).toBe(false);
  });

  it('should link oustaz cards to their podcast page', () => {
    component.selectLibraryFilter('preches');

    const oustazCard = component.quickCards[0];

    expect(oustazCard.route).toEqual(['/', 'preches', 'oustaz', 'Oustaz A']);
  });

  it('should expose a played preche in the real listening history', () => {
    audioService.playTrack(toAudioTrack(preches[0]));
    fixture.detectChanges();

    expect(component.recentTitle).toBe('Écoutés récemment');
    expect(component.recentCards.map((card) => card.title)).toContain(preches[0].titre);
  });

  it('should keep the error state when a retry also fails', async () => {
    TestBed.resetTestingModule();
    let source: Subject<Preche[]> = new Subject<Preche[]>();
    await TestBed.configureTestingModule({
      imports: [Home],
      providers: [
        provideRouter([]),
        { provide: AUDIO_ELEMENT, useValue: createAudioElement() },
        { provide: AudioOfflineSources, useValue: { for: () => null } },
        { provide: PRECHE_SOURCE, useValue: { getPreches: () => source } },
      ],
    }).compileComponents();

    const secondFixture = TestBed.createComponent(Home);
    secondFixture.detectChanges();
    await secondFixture.whenStable();

    const secondComponent = secondFixture.componentInstance as Home;

    source.error(new Error('network'));
    await secondFixture.whenStable();

    expect(secondComponent.errorMessage).toBe('Impossible de charger les prêches pour le moment.');
    expect(secondComponent.isLoading).toBe(false);

    source = new Subject<Preche[]>();
    secondComponent.retryLoad();

    expect(secondComponent.isLoading).toBe(true);
    expect(secondComponent.errorMessage).toBeNull();

    // La seconde tentative échoue : l'état d'erreur est rétabli, jamais la liste vide.
    source.error(new Error('network'));

    expect(secondComponent.errorMessage).toBe('Impossible de charger les prêches pour le moment.');
    expect(secondComponent.isLoading).toBe(false);

    const secondCompiled = secondFixture.nativeElement as HTMLElement;
    expect(secondCompiled.textContent).toContain('Impossible de charger les prêches');
    expect(secondCompiled.textContent).not.toContain('Aucun prêche trouvé');
  });
});

describe('Home — aperçu des bibliothèques', () => {
  let component: Home;
  let fixture: ComponentFixture<Home>;

  const libraryTrack = (library: WorkLibrary, index: number): LibraryWorkTrack => ({
    track: {
      id: `${library}-${index}`,
      library,
      audioUrl: `https://cdn.example.com/${library}-${index}.mp3`,
      titre: `${library === 'khassidas' ? 'Khassida' : 'Taissir'} ${index}`,
      interprete: 'Récitant',
      imageUrl: `https://cdn.example.com/${library}-${index}.jpg`,
    },
    display: { category: library === 'khassidas' ? 'Khassida' : 'Taissir', duration: '05:00' },
    recitant: { id: `recitant-${index}`, nom: 'Récitant' },
    record: {
      id: `${library}-${index}`,
      audioUrl: `https://cdn.example.com/${library}-${index}.mp3`,
      category: library === 'khassidas' ? 'khassida' : 'taissir',
      cover: `https://cdn.example.com/${library}-${index}.jpg`,
      duree: '05:00',
      recitant: 'Récitant',
      titre: `${library === 'khassidas' ? 'Khassida' : 'Taissir'} ${index}`,
    },
  });

  const sevenKhassidas = Array.from({ length: 7 }, (_, index) =>
    libraryTrack('khassidas', index + 1),
  );
  const sevenTaissirs = Array.from({ length: 7 }, (_, index) => libraryTrack('taissir', index + 1));

  beforeEach(async () => {
    localStorage.clear();
    const catalog = {
      getWorks: vi.fn(async () => []),
      getRecitants: vi.fn(async () => []),
      getAllTracks: vi.fn(async (library: WorkLibrary) => ({
        tracks: library === 'khassidas' ? sevenKhassidas : sevenTaissirs,
        rejected: [],
      })),
      getWorkDetails: vi.fn(async () => ({ status: 'not-found' as const })),
    };

    await TestBed.configureTestingModule({
      imports: [Home],
      providers: [
        provideRouter([]),
        { provide: AUDIO_ELEMENT, useValue: createAudioElement() },
        { provide: AudioOfflineSources, useValue: { for: () => null } },
        { provide: PRECHE_SOURCE, useValue: { getPreches: () => of(preches) } },
        { provide: LibraryCatalogService, useValue: catalog },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(Home);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('limite la liste Khassidas à six enregistrements', () => {
    expect(component.libraryCards).toHaveLength(7);
    expect(component.visibleLibraryCards).toHaveLength(6);
    expect(component.visibleLibraryCards.map((card) => card.title)).toEqual([
      'Khassida 1',
      'Khassida 2',
      'Khassida 3',
      'Khassida 4',
      'Khassida 5',
      'Khassida 6',
    ]);
  });

  it('limite aussi la liste Taissir à six enregistrements', () => {
    component.selectLibraryFilter('taissir');
    fixture.detectChanges();

    expect(component.visibleLibraryCards).toHaveLength(6);
    expect(component.librarySectionTitle).toBe('Taissir');
  });

  it('relie « Voir playlist » vers la bibliothèque affichée', () => {
    const root = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    const link = fixture.nativeElement.querySelector(
      'section[aria-labelledby="library-section-title"] a',
    ) as HTMLAnchorElement | null;

    expect(link?.textContent?.trim()).toBe('Voir playlist');
    expect(link?.getAttribute('href')).toBe('/khassidas');
    expect(component.libraryRoute).toBe('/khassidas');

    component.selectLibraryFilter('taissir');

    expect(component.libraryRoute).toBe('/taissir');
  });
});
