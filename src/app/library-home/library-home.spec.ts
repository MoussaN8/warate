import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { LibraryHome } from './library-home';
import { LibraryPlayer } from '../audio/library-player';
import { LibraryWorkTrack } from '../services/library-catalog.service';
import { LibraryCatalogService } from '../services/library-catalog.service';
import { AudioService } from '../services/audio';
import { WorkLibrary } from '../model/audio-track.model';

const khassidaTrack: LibraryWorkTrack = {
  track: {
    id: 'k1',
    library: 'khassidas',
    audioUrl: 'https://cdn.example.com/k1.mp3',
    titre: 'Hudaa Ilaahi',
    interprete: 'hizbou tarkhiya',
    imageUrl: 'https://cdn.example.com/k1.jpg',
  },
  display: { category: 'Khassida', duration: '11:28' },
  recitant: { id: 'recitant-hizbou-tarkhiya', nom: 'hizbou tarkhiya' },
  record: {
    id: 'k1',
    audioUrl: 'https://cdn.example.com/k1.mp3',
    category: 'khassida',
    cover: 'https://cdn.example.com/k1.jpg',
    duree: '11:28',
    recitant: 'hizbou tarkhiya',
    titre: 'Hudaa Ilaahi',
  },
};

const taissirTrack: LibraryWorkTrack = {
  track: {
    id: 't1',
    library: 'taissir',
    audioUrl: 'https://cdn.example.com/t1.mp3',
    titre: 'Tafsir Al-Fatiha',
    interprete: 'Cheikh Abdoul Aziz Sy',
    imageUrl: 'https://cdn.example.com/t1.jpg',
  },
  display: { category: 'Taissir', duration: '58:12' },
  recitant: { id: 'recitant-cheikh-abdoul-aziz-sy', nom: 'Cheikh Abdoul Aziz Sy' },
  record: {
    id: 't1',
    audioUrl: 'https://cdn.example.com/t1.mp3',
    category: 'taissir',
    cover: 'https://cdn.example.com/t1.jpg',
    duree: '58:12',
    recitant: 'Cheikh Abdoul Aziz Sy',
    titre: 'Tafsir Al-Fatiha',
  },
};

function tracksFor(library: WorkLibrary): LibraryWorkTrack[] {
  return library === 'khassidas' ? [khassidaTrack] : [taissirTrack];
}

function titleFor(library: WorkLibrary): string {
  return library === 'khassidas' ? 'Hudaa Ilaahi' : 'Tafsir Al-Fatiha';
}

describe('LibraryHome', () => {
  let fixture: ComponentFixture<LibraryHome>;
  let player: { play: ReturnType<typeof vi.fn> };

  async function configure(
    library: WorkLibrary,
    options: { getAllTracksError?: boolean } = {},
  ): Promise<void> {
    TestBed.resetTestingModule();
    player = { play: vi.fn() };

    const catalog = {
      getWorks: vi.fn(async (requested: WorkLibrary) => [
        {
          id: `${requested}-work`,
          library: requested,
          titre: titleFor(requested),
          categorie: requested === 'khassidas' ? 'Khassida' : 'Taissir',
          imageUrl: 'https://cdn.example.com/cover.jpg',
        },
      ]),
      getRecitants: vi.fn(async (requested: WorkLibrary) => [
        {
          id: tracksFor(requested)[0].recitant.id,
          nom: tracksFor(requested)[0].recitant.nom,
        },
      ]),
      getAllTracks: vi.fn(async (requested: WorkLibrary) => {
        if (options.getAllTracksError) {
          throw new Error('firestore unavailable');
        }
        return { tracks: tracksFor(requested), rejected: [] };
      }),
    };

    await TestBed.configureTestingModule({
      imports: [LibraryHome],
      providers: [
        provideRouter([]),
        { provide: LibraryCatalogService, useValue: catalog },
        {
          provide: AudioService,
          useValue: { isPlaying$: of(false), currentTrack$: of(null) },
        },
        { provide: LibraryPlayer, useValue: player },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { data: { library }, paramMap: convertToParamMap({}) },
            data: of({ library }),
            paramMap: of(convertToParamMap({})),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(LibraryHome);
    fixture.detectChanges();
    await fixture.componentInstance.load();
    fixture.detectChanges();
  }

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('loads Khassidas works, recitants and tracks', async () => {
    await configure('khassidas');
    const component = fixture.componentInstance;

    expect(component.library).toBe('khassidas');
    expect(component.works.length).toBe(1);
    expect(component.recitants.length).toBe(1);
    expect(component.allTracks.map((entry) => entry.track.id)).toEqual(['k1']);
    expect(component.recitantSummaries[0].count).toBe(1);
    expect(
      fixture.nativeElement.querySelector('[data-testid="tab-recitants"]')?.textContent,
    ).toContain('Récitants & Kourels');
  });

  it('renders the Taissir page with the Khassidas structure and its own texts', async () => {
    await configure('taissir');
    const element = fixture.nativeElement as HTMLElement;

    expect(element.querySelector('[data-testid="library-title"]')?.textContent).toContain(
      'Taissir',
    );
    expect(element.querySelector('[data-testid="library-title"]')?.textContent).not.toContain(
      'Khassidas',
    );
    expect(element.querySelector('header p.mt-4')?.textContent).toContain(
      "Découvrez les Taissir d'El Hadji Malick Sy, des écrits empreints de spiritualité et de sagesse, transmis à travers les générations et porteurs de précieux enseignements religieux.",
    );
    expect(element.querySelector('[data-testid="tab-tracks"]')?.textContent).toContain('Taissir');
    expect(element.querySelector('[data-testid="tab-recitants"]')?.textContent).toContain(
      'Récitants',
    );
    expect(element.querySelector('[data-testid="tab-recitants"]')?.textContent).not.toContain(
      'Kourels',
    );
    expect(element.querySelector('[data-testid="track-card"]')?.textContent).toContain(
      'Tafsir Al-Fatiha',
    );
    expect(element.querySelector('[data-testid="track-card"]')?.textContent).not.toContain(
      'Hudaa Ilaahi',
    );
    const recitantName = element.querySelector('[data-testid="track-card"] p.uppercase');
    expect(recitantName?.textContent).toContain('Cheikh Abdoul Aziz Sy');
  });

  it('groups Taissirs by recitant and links to the recitant page', async () => {
    await configure('taissir');
    const element = fixture.nativeElement as HTMLElement;

    (element.querySelector('[data-testid="tab-recitants"]') as HTMLButtonElement).click();
    fixture.detectChanges();

    const card = element.querySelector('[data-testid="recitant-card"]');
    expect(card?.textContent).toContain('Cheikh Abdoul Aziz Sy');
    expect(card?.textContent).toContain('1 taissir');
    expect(card?.getAttribute('href')).toBe('/taissir/recitant/recitant-cheikh-abdoul-aziz-sy');
    expect(card?.querySelector('p')?.classList).toContain('uppercase');
  });

  it('delegates Taissir playback to the shared library player', async () => {
    await configure('taissir');
    const component = fixture.componentInstance;

    component.play(taissirTrack);

    expect(player.play).toHaveBeenCalledWith(taissirTrack);
  });

  it('shows an error state and retries the load', async () => {
    await configure('taissir', { getAllTracksError: true });
    const element = fixture.nativeElement as HTMLElement;

    expect(componentError(element)).toContain('Bibliothèque indisponible');

    const catalog = TestBed.inject(LibraryCatalogService) as unknown as {
      getAllTracks: ReturnType<typeof vi.fn>;
    };
    catalog.getAllTracks.mockImplementation(async () => ({ tracks: [taissirTrack], rejected: [] }));

    (element.querySelector('[data-testid="library-error"] button') as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(element.querySelector('[data-testid="library-error"]')).toBeNull();
    expect(element.querySelector('[data-testid="track-card"]')?.textContent).toContain(
      'Tafsir Al-Fatiha',
    );
  });
});

function componentError(element: HTMLElement): string {
  return element.querySelector('[data-testid="library-error"]')?.textContent ?? '';
}
