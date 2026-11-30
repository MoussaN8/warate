import { TestBed } from '@angular/core/testing';

import { Preche } from '../model/preche.model';
import { FavorisService } from './favoris';

const preche: Preche = {
  id: 'preche-1',
  audioUrl: 'https://example.com/audio.mp3',
  duree: '10:00',
  imageUrl: 'https://example.com/image.jpg',
  oustaz: 'Oustaz Test',
  theme: 'Theme Test',
  titre: 'Preche Test',
};

describe('FavorisService', () => {
  let service: FavorisService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
    service = TestBed.inject(FavorisService);
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('should start with an empty favorites list', () => {
    expect(service.getFavoris()).toEqual([]);
  });

  it('should add a preche to favorites and persist it', () => {
    service.toggleFavoris(preche);

    expect(service.isFavoris(preche)).toBe(true);
    expect(service.getFavoris()).toEqual([preche]);
    expect(JSON.parse(localStorage.getItem('warate_favoris') ?? '[]')).toEqual([preche]);
  });

  it('should remove a preche that is already in favorites', () => {
    service.toggleFavoris(preche);
    service.toggleFavoris(preche);

    expect(service.isFavoris(preche)).toBe(false);
    expect(service.getFavoris()).toEqual([]);
  });

  it('should load favorites from local storage', () => {
    localStorage.setItem('warate_favoris', JSON.stringify([preche]));

    const newService = new FavorisService();

    expect(newService.getFavoris()).toEqual([preche]);
  });
});
