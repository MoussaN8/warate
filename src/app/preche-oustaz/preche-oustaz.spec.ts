import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';

import { AudioOfflineSources } from '../audio/audio-offline-sources';
import { toAudioTrack } from '../audio/adapters/preche.adapter';
import { PrechePlayer } from '../audio/preche-player';
import { Preche } from '../model/preche.model';
import { AUDIO_ELEMENT, AudioService } from '../services/audio';
import { PRECHE_SOURCE } from '../services/preche-source';
import { PrecheOustaz } from './preche-oustaz';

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
    oustaz: 'Oustaz A',
    theme: 'La foi',
    titre: 'Adouna dou dara',
  },
  {
    id: 'preche-4',
    audioUrl: 'https://example.com/audio-4.mp3',
    duree: '15:00',
    imageUrl: 'https://example.com/image-4.jpg',
    oustaz: 'Oustaz B',
    theme: 'Le cœur',
    titre: 'Un cœur malade',
  },
];

const activatedRouteStub = (oustazName: string) => ({
  paramMap: of(convertToParamMap({ oustazName })),
});

describe('PrecheOustaz', () => {
  let fixture: ComponentFixture<PrecheOustaz>;
  let component: PrecheOustaz;

  async function configure(oustazName = 'Oustaz A', service = { getPreches: () => of(preches) }) {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [PrecheOustaz],
      providers: [
        provideRouter([]),
        { provide: AUDIO_ELEMENT, useValue: createAudioElement() },
        { provide: AudioOfflineSources, useValue: { for: () => null } },
        { provide: PRECHE_SOURCE, useValue: service },
        { provide: ActivatedRoute, useValue: activatedRouteStub(oustazName) },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(PrecheOustaz);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
  }

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('should link back to the preches list instead of the home page', async () => {
    await configure();
    const links = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLAnchorElement>('a'),
    ).filter((link) => link.textContent?.includes('Retour aux prêches'));

    expect(links.length).toBeGreaterThan(0);
    expect(links.every((link) => link.getAttribute('href') === '/preches')).toBe(true);
    expect(
      Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('a'))
        .filter((link) => link.textContent?.includes('Retour'))
        .some((link) => link.getAttribute('href') === '/Accueil'),
    ).toBe(false);
  });

  it('should keep only the preches of the requested oustaz', async () => {
    await configure();

    expect(component.oustazName).toBe('Oustaz A');
    expect(component.status).toBe('found');
    expect(component.preches.map((preche) => preche.id)).toEqual([
      'preche-1',
      'preche-2',
      'preche-3',
    ]);
    expect(component.episodeCount).toBe(3);
    expect(component.themeCount).toBe(2);
  });

  it('should match author names regardless of case and surrounding spaces', async () => {
    await configure(' oustaz a ');

    expect(component.status).toBe('found');
    expect(component.episodeCount).toBe(3);
  });

  it('should render the podcast header and its episodes', async () => {
    await configure();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;

    expect(compiled.textContent).toContain('Les prêches de Oustaz A');
    expect(compiled.textContent).toContain('3 épisodes · 2 thèmes');
    expect(compiled.textContent).toContain('Leçon de vie');
    expect(compiled.textContent).toContain('Sukurate');
    expect(compiled.textContent).toContain('Adouna dou dara');
    expect(compiled.textContent).not.toContain('Un cœur malade');
  });

  it('should delegate playback to the preche player', async () => {
    await configure();
    const player = TestBed.inject(PrechePlayer);
    const playSpy = vi.spyOn(player, 'play').mockImplementation(() => undefined);

    component.play(preches[0]);

    expect(playSpy).toHaveBeenCalledWith(preches[0]);
  });

  it('should identify the current track with the projected preche', async () => {
    await configure();
    const audioService = TestBed.inject(AudioService);
    const isCurrentTrackSpy = vi.spyOn(audioService, 'isCurrentTrack').mockReturnValue(true);

    expect(component.isCurrent(preches[0])).toBe(true);
    expect(isCurrentTrackSpy).toHaveBeenCalledWith(toAudioTrack(preches[0]));
  });

  it('should show the not-found state for an unknown oustaz', async () => {
    await configure('Oustaz inconnu');
    fixture.detectChanges();

    expect(component.status).toBe('not-found');
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Oustaz introuvable');
  });

  it('should show the error state and retry', async () => {
    await configure('Oustaz A', {
      getPreches: () => throwError(() => new Error('network')),
    });
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;

    expect(component.status).toBe('error');
    expect(compiled.textContent).toContain('Oustaz indisponible');
    expect(compiled.textContent).toContain('Réessayer');
  });
});
