import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';

import { AudioOfflineSources } from '../audio/audio-offline-sources';
import { PrechePlayer } from '../audio/preche-player';
import { Preche } from '../model/preche.model';
import { AUDIO_ELEMENT, AudioService } from '../services/audio';
import { PRECHE_SOURCE } from '../services/preche-source';
import { Preches } from './preches';

type MockAudioElement = HTMLAudioElement & { fireEnded: () => void };

function createAudioElement(): MockAudioElement {
  const listeners = new Map<string, EventListener>();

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
    addEventListener: vi.fn((type: string, listener: EventListener) => {
      listeners.set(type, listener);
    }),
    removeEventListener: vi.fn((type: string) => {
      listeners.delete(type);
    }),
    fireEnded: () => listeners.get('ended')?.(new Event('ended')),
    onplay: null,
    onplaying: null,
    onpause: null,
    onwaiting: null,
    onended: null,
    onerror: null,
    ontimeupdate: null,
    onloadedmetadata: null,
    ondurationchange: null,
  } as unknown as MockAudioElement;
}

const preches: Preche[] = [
  {
    id: 'preche-1',
    audioUrl: 'https://example.com/audio-1.mp3',
    duree: '10:00',
    imageUrl: 'https://example.com/image-1.jpg',
    oustaz: 'Oustaz A',
    theme: 'La foi',
    titre: 'Leçon de vie',
  },
  {
    id: 'preche-2',
    audioUrl: 'https://example.com/audio-2.mp3',
    duree: '20:00',
    imageUrl: 'https://example.com/image-2.jpg',
    oustaz: 'Oustaz A',
    theme: 'La mort',
    titre: 'Sukurate',
  },
  {
    id: 'preche-3',
    audioUrl: 'https://example.com/audio-3.mp3',
    duree: '30:00',
    imageUrl: '',
    oustaz: 'Oustaz B',
    theme: 'La foi',
    titre: 'Adouna dou dara',
  },
];

describe('Preches', () => {
  let fixture: ComponentFixture<Preches>;
  let component: Preches;
  let audioElement: MockAudioElement;

  async function configure(service = { getPreches: () => of(preches) }) {
    TestBed.resetTestingModule();
    audioElement = createAudioElement();
    await TestBed.configureTestingModule({
      imports: [Preches],
      providers: [
        provideRouter([]),
        { provide: AUDIO_ELEMENT, useValue: audioElement },
        { provide: AudioOfflineSources, useValue: { for: () => null } },
        { provide: PRECHE_SOURCE, useValue: service },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(Preches);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
  }

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('should list every preche and group the authors', async () => {
    await configure();
    fixture.detectChanges();

    expect(component.status).toBe('found');
    expect(component.preches).toHaveLength(3);
    expect(component.oustazs).toEqual([
      expect.objectContaining({ name: 'Oustaz A', count: 2, playlistCount: 2 }),
      expect.objectContaining({ name: 'Oustaz B', count: 1, playlistCount: 1 }),
    ]);

    const text = (fixture.nativeElement as HTMLElement).textContent;
    expect(text).toContain('Leçon de vie');
    expect(text).toContain('Sukurate');
    expect(text).toContain('Adouna dou dara');
    expect(text).toContain('Oustaz');
    expect(text).toContain('Leurs playlists');
  });

  it('should compute real playlist statistics and total durations', async () => {
    await configure();

    const foiOfA = component.playlists.find(
      (playlist) => playlist.oustaz === 'Oustaz A' && playlist.title === 'La foi',
    );
    const mortOfA = component.playlists.find(
      (playlist) => playlist.oustaz === 'Oustaz A' && playlist.title === 'La mort',
    );
    const foiOfB = component.playlists.find(
      (playlist) => playlist.oustaz === 'Oustaz B' && playlist.title === 'La foi',
    );

    expect(component.playlists).toHaveLength(3);
    expect(foiOfA).toEqual(
      expect.objectContaining({ count: 1, durationSeconds: 600, durationLabel: '10 min' }),
    );
    expect(mortOfA).toEqual(
      expect.objectContaining({ count: 1, durationSeconds: 1200, durationLabel: '20 min' }),
    );
    expect(foiOfB).toEqual(
      expect.objectContaining({ count: 1, durationSeconds: 1800, durationLabel: '30 min' }),
    );

    // La playlist la plus longue est mise en avant.
    expect(component.playlists[0].oustaz).toBe('Oustaz B');
  });

  it('should merge author name variants into a single playlist entry', async () => {
    await configure({
      getPreches: () =>
        of([
          { ...preches[0], id: 'variant-1', oustaz: 'Serigne Babacar Sy' },
          { ...preches[1], id: 'variant-2', oustaz: 'Serigne Babacar sy ' },
        ]),
    });

    expect(component.oustazs).toEqual([
      expect.objectContaining({
        name: 'Serigne Babacar Sy',
        count: 2,
        playlistCount: 2,
      }),
    ]);
  });

  it('should merge theme variants for the same oustaz', async () => {
    await configure({
      getPreches: () =>
        of([
          { ...preches[0], id: 'theme-1', theme: 'Mariage' },
          { ...preches[1], id: 'theme-2', theme: 'Le mariage' },
        ]),
    });

    expect(component.playlists).toEqual([
      expect.objectContaining({
        title: 'Mariage',
        oustaz: 'Oustaz A',
        count: 2,
        durationSeconds: 1800,
        durationLabel: '30 min',
      }),
    ]);
  });

  it('should delegate playlist playback to the existing preche player', async () => {
    await configure();
    const player = TestBed.inject(PrechePlayer);
    const playSpy = vi.spyOn(player, 'play').mockImplementation(() => undefined);
    const playlist = component.playlists.find(
      (entry) => entry.oustaz === 'Oustaz A' && entry.title === 'La foi',
    );

    expect(playlist).toBeDefined();
    component.togglePlaylist(playlist!);

    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(playSpy).toHaveBeenCalledWith(preches[0]);
  });

  it('should advance to the next preche when the current one ends', async () => {
    const playlistPreches: Preche[] = [
      { ...preches[0], id: 'queue-1', theme: 'La foi', oustaz: 'Oustaz A' },
      { ...preches[1], id: 'queue-2', theme: 'La foi', oustaz: 'Oustaz A' },
    ];
    await configure({ getPreches: () => of(playlistPreches) });

    const player = TestBed.inject(PrechePlayer);
    const playSpy = vi.spyOn(player, 'play');
    const playlist = component.playlists[0];

    expect(playlist.preches).toHaveLength(2);
    component.togglePlaylist(playlist);
    expect(playSpy).toHaveBeenCalledWith(playlistPreches[0]);

    audioElement.fireEnded();

    expect(playSpy).toHaveBeenLastCalledWith(playlistPreches[1]);
  });

  it('should pause and resume the current playlist through the shared audio service', async () => {
    await configure();
    const audio = TestBed.inject(AudioService);
    const toggleSpy = vi.spyOn(audio, 'togglePlayPause').mockImplementation(() => undefined);
    const playlist = component.playlists[0];

    component.togglePlaylist(playlist);
    component.togglePlaylist(playlist);

    expect(toggleSpy).toHaveBeenCalledTimes(1);
  });

  it('should reflect the play and pause state on the playlist button', async () => {
    await configure();
    const playlist = component.playlists[0];

    component.togglePlaylist(playlist);
    audioElement.onplay?.(new Event('play'));
    fixture.detectChanges();

    const button = (fixture.nativeElement as HTMLElement).querySelector('.playlist-play');
    expect(component.isPlaylistPlaying(playlist)).toBe(true);
    expect(button?.getAttribute('aria-pressed')).toBe('true');
    expect(button?.getAttribute('aria-label')).toContain('Mettre en pause');

    audioElement.onpause?.(new Event('pause'));
    fixture.detectChanges();

    expect(component.isPlaylistPlaying(playlist)).toBe(false);
    expect(button?.getAttribute('aria-pressed')).toBe('false');
    expect(button?.getAttribute('aria-label')).toContain('Lire');
  });

  it('should keep the full preche list available even without an oustaz', async () => {
    await configure({
      getPreches: () => of([{ ...preches[0], id: 'orphan', oustaz: '' }]),
    });

    expect(component.oustazs).toHaveLength(0);
    expect(component.playlists).toHaveLength(0);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Leçon de vie');
  });

  it('should reveal every oustaz when "Tout voir" is activated', async () => {
    const manyOustazs = Array.from({ length: 5 }, (_, index) => ({
      ...preches[0],
      id: `oustaz-${index}`,
      oustaz: `Oustaz ${index}`,
      theme: 'La foi',
    }));
    await configure({ getPreches: () => of(manyOustazs) });

    expect(component.visibleOustazs).toHaveLength(4);
    expect(component.hasMoreOustazs).toBe(true);

    component.toggleOustazs();

    expect(component.showAllOustaz).toBe(true);
    expect(component.visibleOustazs).toHaveLength(5);
  });

  it('should expose an error state when loading fails', async () => {
    await configure({ getPreches: () => throwError(() => new Error('boom')) });
    fixture.detectChanges();

    expect(component.status).toBe('error');
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Prêches indisponibles');
  });
});
