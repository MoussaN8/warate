import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { signal } from '@angular/core';

import { AudioOfflineSources } from '../audio/audio-offline-sources';
import { LibraryTrackCatalog } from '../audio/library-track-catalog';
import { LibraryPlayer } from '../audio/library-player';
import { LibraryTrackProjection } from '../audio/adapters/library.adapter';
import { PrechePlayer } from '../audio/preche-player';
import { AudioLibrary, AudioTrack, audioTrackKey } from '../model/audio-track.model';
import { Preche } from '../model/preche.model';
import { StoredTrack, StoredTrackDisplay } from '../model/stored-track.model';
import { toStoredTrackFromPreche } from '../storage/stored-track.mapper';
import { AUDIO_ELEMENT, AudioService } from '../services/audio';
import { DownloadService } from '../services/download-service';
import { HorsLigne } from './hors-ligne';

const preche: Preche = {
  id: 'preche-1',
  audioUrl: 'https://example.com/audio-1.mp3',
  duree: '10:00',
  imageUrl: 'https://example.com/image-1.jpg',
  oustaz: 'Oustaz A',
  theme: 'Theme A',
  titre: 'Le preche du matin',
};

const taissir: AudioTrack = {
  id: 'rec-1',
  library: 'taissir',
  workId: 'work-2',
  audioUrl: 'https://example.com/taissir-1.mp3',
  titre: 'Tafsir de la sourate Al-Fatiha',
  interprete: 'Fatou Sow',
};

const taissirDisplay: StoredTrackDisplay = { author: 'Cheikh Abdoul Aziz Sy', category: 'Tafsir' };
const taissirStored: StoredTrack = {
  track: taissir,
  display: taissirDisplay,
};

const khassida: AudioTrack = {
  id: 'khassida-1',
  library: 'khassidas',
  audioUrl: 'https://example.com/khassida-1.mp3',
  titre: 'Hudaa Ilaahi',
  interprete: 'Hizbou Tarkhiya',
  imageUrl: 'https://example.com/khassida-1.jpg',
};

const khassidaDisplay: StoredTrackDisplay = { category: 'Khassida', duration: '11:28' };
const khassidaStored: StoredTrack = {
  track: khassida,
  display: khassidaDisplay,
};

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

class FakeDownloadService {
  downloadedPreche$ = new BehaviorSubject<Preche[]>([]);
  storageStatus = { availability: 'available' };
  downloadedKeys = signal<ReadonlySet<string>>(new Set<string>());
  private downloads: StoredTrack[] = [];

  listDownloaded = vi.fn((_library?: AudioLibrary): StoredTrack[] => this.downloads);

  removeTrack = vi.fn(async (track: AudioTrack): Promise<void> => {
    const key = audioTrackKey(track);
    this.downloads = this.downloads.filter((item) => audioTrackKey(item.track) !== key);
    const remaining = new Set(this.downloadedKeys());
    remaining.delete(key);
    this.downloadedKeys.set(remaining);
  });

  /** Simule une collection persistée et ses clés, comme le vrai service. */
  setDownloads(downloads: StoredTrack[]): void {
    this.downloads = [...downloads];
    this.downloadedKeys.set(new Set(downloads.map((item) => audioTrackKey(item.track))));
  }
}

describe('HorsLigne', () => {
  let component: HorsLigne;
  let fixture: ComponentFixture<HorsLigne>;
  let prechePlayer: PrechePlayer;
  let audioService: AudioService;
  let downloadService: FakeDownloadService;

  beforeEach(async () => {
    localStorage.clear();
    downloadService = new FakeDownloadService();
    await TestBed.configureTestingModule({
      imports: [HorsLigne],
      providers: [
        provideRouter([]),
        { provide: AUDIO_ELEMENT, useValue: createAudioElement() },
        { provide: AudioOfflineSources, useValue: { for: () => null } },
        { provide: DownloadService, useValue: downloadService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(HorsLigne);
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

  it('should display the empty state when nothing is downloaded', () => {
    const compiled = fixture.nativeElement as HTMLElement;

    expect(component.downloads()).toEqual([]);
    expect(compiled.textContent).toContain('Aucun audio téléchargé');
  });

  it('should display downloaded tracks of the three libraries', () => {
    downloadService.setDownloads([toStoredTrackFromPreche(preche), khassidaStored, taissirStored]);
    fixture.detectChanges();

    expect(component.downloads()).toHaveLength(3);

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.textContent).toContain('Le preche du matin');
    expect(compiled.textContent).toContain('Hudaa Ilaahi');
    expect(compiled.textContent).toContain('Hizbou Tarkhiya');
    expect(compiled.textContent).toContain('11:28');
    expect(compiled.textContent).toContain('Tafsir de la sourate Al-Fatiha');
    expect(compiled.textContent).toContain('Khassidas');
    expect(compiled.textContent).toContain('Taissir');
  });

  it('should refresh the list when the downloads change externally', () => {
    expect(component.downloads()).toHaveLength(0);

    downloadService.setDownloads([toStoredTrackFromPreche(preche)]);
    fixture.detectChanges();

    expect(component.downloads()).toHaveLength(1);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Le preche du matin');
  });

  it('should isolate composite keys between libraries sharing the same id', () => {
    const precheTrack = toStoredTrackFromPreche(preche).track;
    const khassidaTrack: AudioTrack = { ...precheTrack, library: 'khassidas' };
    const khassidaStored: StoredTrack = { track: khassidaTrack, display: taissirDisplay };

    downloadService.setDownloads([toStoredTrackFromPreche(preche), khassidaStored]);
    // Seule la clé Prêches est réellement téléchargée : la piste Khassidas
    // partage l'identifiant mais pas la clé composite `library:id`.
    downloadService.downloadedKeys.set(new Set([audioTrackKey(precheTrack)]));
    fixture.detectChanges();

    expect(component.downloads()).toEqual([toStoredTrackFromPreche(preche)]);
  });

  it('should delegate playback of a preches download to the preche player', () => {
    const playSpy = vi.spyOn(prechePlayer, 'play').mockImplementation(() => undefined);

    component.play(toStoredTrackFromPreche(preche));

    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(playSpy).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'preche-1', titre: 'Le preche du matin' }),
    );
  });

  it('should delegate playback of a taissir download to the library player with the projection', () => {
    const catalog = TestBed.inject(LibraryTrackCatalog);
    const libraryPlayer = TestBed.inject(LibraryPlayer);
    const projection: LibraryTrackProjection = {
      track: taissirStored.track,
      display: taissirDisplay,
    };
    const playSpy = vi.spyOn(libraryPlayer, 'play');
    const getSpy = vi.spyOn(catalog, 'get').mockReturnValue(projection);

    component.play(taissirStored);

    expect(getSpy).toHaveBeenCalledWith(taissirStored.track);
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(playSpy).toHaveBeenCalledWith(projection);
  });

  it('should rebuild the projection from persisted metadata when the catalog is empty', () => {
    const libraryPlayer = TestBed.inject(LibraryPlayer);
    const playSpy = vi.spyOn(libraryPlayer, 'play');
    const catalog = TestBed.inject(LibraryTrackCatalog);
    const getSpy = vi.spyOn(catalog, 'get').mockReturnValue(null);

    component.play(taissirStored);

    expect(getSpy).toHaveBeenCalledWith(taissirStored.track);
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(playSpy).toHaveBeenCalledWith({
      track: taissirStored.track,
      display: taissirDisplay,
    });
  });

  it('should rebuild the khassida projection from its persisted category and duration', () => {
    const libraryPlayer = TestBed.inject(LibraryPlayer);
    const playSpy = vi.spyOn(libraryPlayer, 'play');
    const catalog = TestBed.inject(LibraryTrackCatalog);
    vi.spyOn(catalog, 'get').mockReturnValue(null);

    component.play(khassidaStored);

    expect(playSpy).toHaveBeenCalledWith({ track: khassida, display: khassidaDisplay });
  });

  it('should remove a khassida download through the same generic service', async () => {
    downloadService.setDownloads([khassidaStored]);
    fixture.detectChanges();

    await component.removeDownload(new MouseEvent('click', { bubbles: true }), khassidaStored);
    fixture.detectChanges();

    expect(downloadService.removeTrack).toHaveBeenCalledWith(khassida);
    expect(component.downloads()).toHaveLength(0);
  });

  it('should start playback when a downloaded card is activated with the Enter key', () => {
    const playSpy = vi.spyOn(prechePlayer, 'play').mockImplementation(() => undefined);

    downloadService.setDownloads([toStoredTrackFromPreche(preche)]);
    fixture.detectChanges();

    const card = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
      '[tabindex="0"]',
    );

    expect(card).not.toBeNull();
    card?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(playSpy).toHaveBeenCalledWith(expect.objectContaining({ id: 'preche-1' }));
  });

  it('should remove a download through the generic track removal', async () => {
    downloadService.setDownloads([toStoredTrackFromPreche(preche)]);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const removeButton = compiled.querySelector<HTMLButtonElement>(
      'button[title="Supprimer du stockage local"]',
    );

    expect(removeButton).not.toBeNull();

    await component.removeDownload(
      new MouseEvent('click', { bubbles: true }),
      toStoredTrackFromPreche(preche),
    );
    fixture.detectChanges();

    expect(downloadService.removeTrack).toHaveBeenCalledTimes(1);
    expect(downloadService.removeTrack).toHaveBeenCalledWith(toStoredTrackFromPreche(preche).track);
    expect(component.downloads()).toHaveLength(0);
    expect(compiled.textContent).toContain('Aucun audio téléchargé');
  });

  it('should display the storage unavailable state instead of the empty list', () => {
    fixture.destroy();
    downloadService.storageStatus = { availability: 'unavailable' };

    // Nouvelle fixture : l'indisponibilité est connue dès le premier rendu,
    // ce qui évite un état incohérent entre la passe de rendu et la passe de
    // vérification d'Angular.
    const unavailableFixture = TestBed.createComponent(HorsLigne);
    unavailableFixture.detectChanges();

    const compiled = unavailableFixture.nativeElement as HTMLElement;

    expect(unavailableFixture.componentInstance.isStorageUnavailable).toBe(true);
    expect(compiled.textContent).toContain('Impossible de charger vos téléchargements');
    expect(compiled.textContent).not.toContain('Aucun audio téléchargé');
  });

  it('should list downloads again when the storage recovers and retry is requested', () => {
    fixture.destroy();
    downloadService.storageStatus = { availability: 'unavailable' };

    const unavailableFixture = TestBed.createComponent(HorsLigne);
    unavailableFixture.detectChanges();

    const retryButton = Array.from(
      (unavailableFixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>(
        'button',
      ),
    ).find((button) => button.textContent?.includes('Réessayer'));

    expect(retryButton).toBeDefined();

    downloadService.setDownloads([toStoredTrackFromPreche(preche)]);
    downloadService.storageStatus = { availability: 'available' };
    // Le clic passe par l'écouteur du template, qui marque la vue à vérifier :
    // c'est le même chemin que la reprise réelle après retour du stockage.
    retryButton?.click();
    unavailableFixture.detectChanges();

    expect(unavailableFixture.componentInstance.downloads()).toHaveLength(1);
    expect((unavailableFixture.nativeElement as HTMLElement).textContent).toContain(
      'Le preche du matin',
    );
  });
});
