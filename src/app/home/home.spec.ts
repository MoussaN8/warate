import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { AudioOfflineSources } from '../audio/audio-offline-sources';
import { toAudioTrack } from '../audio/adapters/preche.adapter';
import { PrechePlayer } from '../audio/preche-player';
import { AudioTrack } from '../model/audio-track.model';
import { Preche } from '../model/preche.model';
import { AUDIO_ELEMENT, AudioService } from '../services/audio';
import { PrecheService } from '../services/preche';
import { Home } from './home';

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
  let prechePlayer: PrechePlayer;
  let audioService: AudioService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [Home],
      providers: [
        provideRouter([]),
        { provide: AUDIO_ELEMENT, useValue: createAudioElement() },
        { provide: AudioOfflineSources, useValue: { for: () => null } },
        {
          provide: PrecheService,
          useValue: { getPreches: () => of(preches) },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(Home);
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

  it('should delegate playback to the preche player with the exact preche', () => {
    const playSpy = vi.spyOn(prechePlayer, 'play').mockImplementation(() => undefined);

    component.play(preches[0]);

    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(playSpy).toHaveBeenCalledWith(preches[0]);
  });

  it('should delegate hero playback to the preche player with the exact preche', () => {
    const playSpy = vi.spyOn(prechePlayer, 'play').mockImplementation(() => undefined);

    component.toggleHeroPlay(preches[0]);

    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(playSpy).toHaveBeenCalledWith(preches[0]);
  });

  it('should identify the current track with the projected preche track', () => {
    const isCurrentTrackSpy = vi.spyOn(audioService, 'isCurrentTrack').mockReturnValue(true);

    expect(component.isCurrentPlaying(preches[0])).toBe(true);
    expect(isCurrentTrackSpy).toHaveBeenCalledWith(toAudioTrack(preches[0]));
  });

  it('should not confuse another library sharing the same id', () => {
    const preche = preches[0];
    const khassida: AudioTrack = { ...toAudioTrack(preche), library: 'khassidas' };

    audioService.playTrack(toAudioTrack(preche));
    expect(component.isCurrentPlaying(preche)).toBe(true);

    audioService.playTrack(khassida);
    expect(component.isCurrentPlaying(preche)).toBe(false);
  });
});
