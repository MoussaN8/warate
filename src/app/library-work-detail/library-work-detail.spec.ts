import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { LibraryWorkDetail } from './library-work-detail';
import { LibraryCatalogService } from '../services/library-catalog.service';
import { AudioService } from '../services/audio';
import { TrackActionsRegistry } from '../audio/track-actions';
import { LibraryPlayer } from '../audio/library-player';

class FakeCatalog {
  getWorkDetails = vi.fn(async () => ({
    status: 'found' as const,
    work: {
      id: 'khassidas-titre-a',
      library: 'khassidas',
      titre: 'Titre A',
      categorie: 'Khassida',
      imageUrl: 'c.jpg',
    },
    tracks: [
      {
        track: {
          id: 'k1',
          library: 'khassidas',
          audioUrl: 'https://a/1.mp3',
          titre: 'Titre A',
          interprete: 'R1',
          imageUrl: 'c.jpg',
        },
        display: { category: 'Khassida', duration: '10:00' },
        recitant: { id: 'recitant-r1', nom: 'R1' },
        record: {
          id: 'k1',
          audioUrl: 'https://a/1.mp3',
          category: 'khassida',
          cover: 'c.jpg',
          duree: '10:00',
          recitant: 'R1',
          titre: 'Titre A',
        },
      },
    ],
    rejected: [],
  }));
}

describe('LibraryWorkDetail', () => {
  let fixture: ComponentFixture<LibraryWorkDetail>;
  let component: LibraryWorkDetail;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LibraryWorkDetail],
      providers: [
        provideRouter([]),
        { provide: LibraryCatalogService, useClass: FakeCatalog },
        {
          provide: AudioService,
          useValue: {
            isPlaying$: of(false),
            currentTrack$: of(null),
            isCurrentTrack: () => false,
            togglePlayPause: vi.fn(),
          },
        },
        { provide: TrackActionsRegistry, useValue: { for: () => null } },
        { provide: LibraryPlayer, useValue: { play: vi.fn() } },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              data: { library: 'khassidas' },
              paramMap: convertToParamMap({ workId: 'khassidas-titre-a' }),
            },
            data: of({ library: 'khassidas' }),
            paramMap: of(convertToParamMap({ workId: 'khassidas-titre-a' })),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(LibraryWorkDetail);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
  });

  it('creates and loads work details', () => {
    expect(component).toBeTruthy();
    expect(component.status).toBe('found');
    expect(component.work?.titre).toBe('Titre A');
    expect(component.tracks.length).toBe(1);
  });
});
