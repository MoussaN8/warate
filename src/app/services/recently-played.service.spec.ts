import { TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';

import { PrecheTrackCatalog } from '../audio/preche-track-catalog';
import { LibraryTrackCatalog } from '../audio/library-track-catalog';
import { AudioTrack } from '../model/audio-track.model';
import { Preche } from '../model/preche.model';
import { AudioService } from '../services/audio';
import {
  RECENTLY_PLAYED_MAX_ITEMS,
  RECENTLY_PLAYED_STORAGE_KEY,
  RecentlyPlayedService,
} from './recently-played.service';

const preche: Preche = {
  id: 'preche-1',
  audioUrl: 'https://example.com/audio-1.mp3',
  duree: '12:30',
  imageUrl: 'https://example.com/image-1.jpg',
  oustaz: 'Oustaz A',
  theme: 'La foi',
  titre: 'Leçon de vie',
};

function toPrecheTrack(source: Preche, overrides: Partial<AudioTrack> = {}): AudioTrack {
  return {
    id: source.id,
    library: 'preches',
    audioUrl: source.audioUrl,
    titre: source.titre,
    interprete: source.oustaz,
    imageUrl: source.imageUrl,
    ...overrides,
  };
}

class FakeAudioService {
  readonly currentTrack$ = new BehaviorSubject<AudioTrack | null>(null);
}

describe('RecentlyPlayedService', () => {
  let audio: FakeAudioService;
  let precheCatalog: PrecheTrackCatalog;
  let libraryCatalog: LibraryTrackCatalog;
  let service: RecentlyPlayedService;

  function createService(): void {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: AudioService, useValue: audio },
        PrecheTrackCatalog,
        LibraryTrackCatalog,
      ],
    });

    precheCatalog = TestBed.inject(PrecheTrackCatalog);
    libraryCatalog = TestBed.inject(LibraryTrackCatalog);
    service = TestBed.inject(RecentlyPlayedService);
  }

  beforeEach(() => {
    localStorage.clear();
    audio = new FakeAudioService();
    createService();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('enregistre la piste qui devient courante avec ses métadonnées d’affichage', () => {
    precheCatalog.remember(preche);
    audio.currentTrack$.next(toPrecheTrack(preche));

    const items = service.items();

    expect(items).toHaveLength(1);
    expect(items[0].track.id).toBe(preche.id);
    expect(items[0].display).toEqual({
      author: preche.oustaz,
      category: preche.theme,
      duration: preche.duree,
    });
  });

  it('ignore une piste nulle', () => {
    audio.currentTrack$.next(null);

    expect(service.items()).toEqual([]);
  });

  it('remonte une piste déjà écoutée sans la dupliquer', () => {
    const second: Preche = { ...preche, id: 'preche-2', titre: 'Second prêche' };

    precheCatalog.remember(preche);
    audio.currentTrack$.next(toPrecheTrack(preche));

    precheCatalog.remember(second);
    audio.currentTrack$.next(toPrecheTrack(second));

    precheCatalog.remember(preche);
    audio.currentTrack$.next(toPrecheTrack(preche));

    const items = service.items();

    expect(items.map((item) => item.track.id)).toEqual(['preche-1', 'preche-2']);
  });

  it('borne l’historique au maximum configuré', () => {
    for (let index = 0; index < RECENTLY_PLAYED_MAX_ITEMS + 3; index += 1) {
      const source: Preche = { ...preche, id: `preche-${index}`, titre: `Prêche ${index}` };
      precheCatalog.remember(source);
      audio.currentTrack$.next(toPrecheTrack(source));
    }

    expect(service.items()).toHaveLength(RECENTLY_PLAYED_MAX_ITEMS);
    expect(service.items()[0].track.id).toBe(`preche-${RECENTLY_PLAYED_MAX_ITEMS + 2}`);
  });

  it('persiste l’historique et le restaure à la création suivante', () => {
    precheCatalog.remember(preche);
    audio.currentTrack$.next(toPrecheTrack(preche));

    // Nouvelle instance : le service relit le stockage local.
    createService();

    expect(service.items()).toHaveLength(1);
    expect(service.items()[0].track.id).toBe(preche.id);
  });

  it('repart d’un historique vide si le stockage est corrompu', () => {
    localStorage.setItem(RECENTLY_PLAYED_STORAGE_KEY, '{not-json');

    createService();

    expect(service.items()).toEqual([]);
  });

  it('efface l’historique et le stockage', () => {
    precheCatalog.remember(preche);
    audio.currentTrack$.next(toPrecheTrack(preche));

    service.clear();

    expect(service.items()).toEqual([]);
    expect(localStorage.getItem(RECENTLY_PLAYED_STORAGE_KEY)).toBeNull();
  });

  it('conserve l’affichage d’une piste de bibliothèque', () => {
    const track: AudioTrack = {
      id: 'khassida-1',
      library: 'khassidas',
      audioUrl: 'https://example.com/khassida.mp3',
      titre: 'Le poème du matin',
      interprete: 'Ahmadou Ndiaye',
    };

    libraryCatalog.remember({
      track,
      display: { author: 'Cheikh Ahmadou Bamba', duration: '05:00' },
    });
    audio.currentTrack$.next(track);

    expect(service.items()[0].display).toEqual({
      author: 'Cheikh Ahmadou Bamba',
      duration: '05:00',
    });
  });
});
