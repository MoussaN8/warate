import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, ActivatedRoute, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';

import { LibraryHome } from './library-home';
import { LibraryCatalogService } from '../services/library-catalog.service';
import { AudioService } from '../services/audio';
import { LibraryPlayer } from '../audio/library-player';

class FakeCatalog {
  getWorks = vi.fn(async () => [
    { id: 'khassidas-titre-a', library: 'khassidas', titre: 'Titre A', categorie: 'Khassida', imageUrl: 'c.jpg' },
  ]);
  getRecitants = vi.fn(async () => [{ id: 'recitant-r1', nom: 'R1' }]);
  getAllTracks = vi.fn(async () => ({
    tracks: [
      {
        track: { id: 'k1', library: 'khassidas', audioUrl: 'https://a/1.mp3', titre: 'Titre A', interprete: 'R1', imageUrl: 'c.jpg' },
        display: { category: 'Khassida', duration: '10:00' },
        recitant: { id: 'recitant-r1', nom: 'R1' },
        record: { id: 'k1', audioUrl: 'https://a/1.mp3', category: 'khassida', cover: 'c.jpg', duree: '10:00', recitant: 'R1', titre: 'Titre A' },
      },
    ],
    rejected: [],
  }));
}

describe('LibraryHome', () => {
  let fixture: ComponentFixture<LibraryHome>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LibraryHome],
      providers: [
        provideRouter([]),
        { provide: LibraryCatalogService, useClass: FakeCatalog },
        { provide: AudioService, useValue: { isPlaying$: of(false), currentTrack$: of(null) } },
        { provide: LibraryPlayer, useValue: { play: vi.fn() } },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { data: { library: 'khassidas' }, paramMap: convertToParamMap({}) },
            data: of({ library: 'khassidas' }),
            paramMap: of(convertToParamMap({})),
          },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(LibraryHome);
    fixture.detectChanges();
    await fixture.whenStable();
  });

  it('creates and loads works/recitants', () => {
    expect(fixture.componentInstance).toBeTruthy();
    expect(fixture.componentInstance.works.length).toBe(1);
    expect(fixture.componentInstance.recitants.length).toBe(1);
    expect(fixture.componentInstance.allTracks.length).toBe(1);
  });
});
