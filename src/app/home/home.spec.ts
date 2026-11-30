import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { Preche } from '../model/preche.model';
import { PrecheService } from '../services/preche';
import { Home } from './home';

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

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [Home],
      providers: [
        provideRouter([]),
        {
          provide: PrecheService,
          useValue: { getPreches: () => of(preches) },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(Home);
    component = fixture.componentInstance;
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
});
