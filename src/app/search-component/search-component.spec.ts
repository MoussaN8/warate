import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';

import { Preche } from '../model/preche.model';
import { AudioService } from '../services/audio';
import { PrecheService } from '../services/preche';
import { SearchComponent } from './search-component';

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

describe('SearchComponent', () => {
  let component: SearchComponent;
  let fixture: ComponentFixture<SearchComponent>;
  let audioService: AudioService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [SearchComponent],
      providers: [
        {
          provide: PrecheService,
          useValue: { getPreches: () => of(preches) },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SearchComponent);
    component = fixture.componentInstance;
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
    expect(component.isLoading).toBe(false);
  });

  it('should filter preches by search query', () => {
    component.searchQuery = 'soir';
    component.applyFilter();

    expect(component.filteredPreches).toEqual([preches[1]]);
  });

  it('should filter preches by oustaz', () => {
    component.selectOustaz('Oustaz A');

    expect(component.selectedOustaz).toBe('Oustaz A');
    expect(component.filteredPreches).toEqual([preches[0]]);
  });

  it('should delegate playback to the audio service', () => {
    const playSpy = vi.spyOn(audioService, 'playPreche').mockImplementation(() => undefined);

    component.playPreche(preches[0]);

    expect(playSpy).toHaveBeenCalledWith(preches[0]);
  });
});
