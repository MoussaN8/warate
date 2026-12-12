import { ComponentFixture, TestBed } from '@angular/core/testing';
import { convertToParamMap, provideRouter, ActivatedRoute } from '@angular/router';
import { of } from 'rxjs';

import { LibraryRecitant } from './library-recitant';
import { LibraryCatalogService } from '../services/library-catalog.service';
import { AudioService } from '../services/audio';
import { TrackActionsRegistry } from '../audio/track-actions';
import { LibraryPlayer } from '../audio/library-player';

class FakeCatalog {
  getRecitants = vi.fn(async () => [{ id: 'recitant-r1', nom: 'R1' }]);
  getRecordingsByRecitant = vi.fn(async () => ({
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

describe('LibraryRecitant', () => {
  let fixture: ComponentFixture<LibraryRecitant>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LibraryRecitant],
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
              paramMap: convertToParamMap({ recitantId: 'recitant-r1' }),
            },
            data: of({ library: 'khassidas' }),
            paramMap: of(convertToParamMap({ recitantId: 'recitant-r1' })),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(LibraryRecitant);
    fixture.detectChanges();
    await fixture.whenStable();
  });

  it('creates and shows recitant name', () => {
    expect(fixture.componentInstance).toBeTruthy();
    expect(fixture.componentInstance.recitant?.nom).toBe('R1');
  });
});
