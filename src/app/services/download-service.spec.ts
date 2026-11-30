import { TestBed } from '@angular/core/testing';

import { Preche } from '../model/preche.model';
import { DownloadService } from './download-service';

const preche: Preche = {
  id: 'preche-1',
  audioUrl: 'https://example.com/audio.mp3',
  duree: '10:00',
  imageUrl: 'https://example.com/image.jpg',
  oustaz: 'Oustaz Test',
  theme: 'Theme Test',
  titre: 'Preche Test',
};

describe('DownloadService', () => {
  let service: DownloadService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
    service = TestBed.inject(DownloadService);
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('should start with an empty downloads list', () => {
    expect(service.listPrecheDownloaded()).toEqual([]);
  });

  it('should load downloads from local storage', () => {
    localStorage.setItem('warate_downloads', JSON.stringify([preche]));

    const newService = new DownloadService();

    expect(newService.listPrecheDownloaded()).toEqual([preche]);
    expect(newService.isDownloaded(preche)).toBe(true);
  });

  it('should remove a download from local storage', async () => {
    localStorage.setItem('warate_downloads', JSON.stringify([preche]));
    const newService = new DownloadService();

    await newService.removeDownload(preche);

    expect(newService.isDownloaded(preche)).toBe(false);
    expect(JSON.parse(localStorage.getItem('warate_downloads') ?? '[]')).toEqual([]);
  });
});
