import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, ParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';

import { LibraryTrackCatalog } from '../audio/library-track-catalog';
import {
  KHASSIDA_RECORDINGS,
  KHASSIDA_WORK_MATIN_ID,
  KHASSIDA_WORKS,
} from '../library/fixtures/khassidas.fixtures';
import { TAISSIR_RECORDINGS, TAISSIR_WORKS } from '../library/fixtures/taissir.fixtures';
import {
  DEMO_RECITANTS,
  RECITANT_AHMADOU_ID,
  RECITANT_FATOU_ID,
  RECITANT_GROUPE_KHASSIDA_ID,
} from '../library/fixtures/recitants.fixtures';
import { LibraryDataSource } from '../library/library-data-source';
import { LIBRARY_DATA_SOURCE } from '../library/library-data-source.token';
import { AudioRecording } from '../model/audio-recording.model';
import { AudioTrack, WorkLibrary, audioTrackKey } from '../model/audio-track.model';
import { LibraryWorkTrack } from '../services/library-catalog.service';
import { AudioService } from '../services/audio';
import { LibraryRecitant } from './library-recitant';

/**
 * Faux lecteur : mêmes flux publics qu'`AudioService`, sans élément audio.
 *
 * `playTrack` reproduit la bascule lecture/pause de même piste, afin de tester
 * l'état affiché par la page sans dépendre du navigateur.
 */
class FakeAudioService {
  readonly currentTrack$ = new BehaviorSubject<AudioTrack | null>(null);
  readonly isPlaying$ = new BehaviorSubject<boolean>(false);

  playTrack = vi.fn((track: AudioTrack): void => {
    const current = this.currentTrack$.value;
    if (current !== null && audioTrackKey(current) === audioTrackKey(track)) {
      this.isPlaying$.next(!this.isPlaying$.value);
      return;
    }
    this.currentTrack$.next(track);
    this.isPlaying$.next(true);
  });
}

function worksOf(library: WorkLibrary) {
  return library === 'khassidas' ? KHASSIDA_WORKS : TAISSIR_WORKS;
}

function recordingsOf(library: WorkLibrary) {
  return library === 'khassidas' ? KHASSIDA_RECORDINGS : TAISSIR_RECORDINGS;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function fixtureSource(overrides: Partial<LibraryDataSource> = {}): LibraryDataSource {
  const base: LibraryDataSource = {
    getWorks: async (library) => worksOf(library),
    getRecordings: async (library, workId) =>
      recordingsOf(library).filter((recording) => recording.workId === workId),
    getWorksByAuthor: async (library, auteur) =>
      worksOf(library).filter((work) => work.auteur === auteur),
    getRecordingsByRecitant: async (library, recitantId) =>
      recordingsOf(library).filter((recording) => recording.recitantId === recitantId),
    getRecitants: async () => DEMO_RECITANTS,
    getWorkById: async (library, workId) =>
      worksOf(library).find((work) => work.id === workId) ?? null,
  };

  return { ...base, ...overrides };
}

function routeFor(library: WorkLibrary, recitantId: string) {
  const paramMap = new BehaviorSubject<ParamMap>(convertToParamMap({ recitantId: recitantId }));
  const route = {
    snapshot: { data: { library }, paramMap },
    paramMap,
  } as unknown as ActivatedRoute;
  return { route, paramMap };
}

async function createPage(library: WorkLibrary, source?: LibraryDataSource, recitantId = '') {
  const { route, paramMap } = routeFor(library, recitantId);
  await TestBed.configureTestingModule({
    imports: [LibraryRecitant],
    providers: [
      provideRouter([]),
      { provide: ActivatedRoute, useValue: route },
      ...(source === undefined ? [] : [{ provide: LIBRARY_DATA_SOURCE, useValue: source }]),
    ],
  }).compileComponents();

  const fixture = TestBed.createComponent(LibraryRecitant);
  fixture.detectChanges();
  return { fixture, paramMap };
}

async function settle(fixture: ComponentFixture<LibraryRecitant>): Promise<void> {
  await fixture.whenStable();
  await new Promise((resolve) => setTimeout(resolve));
  await fixture.whenStable();
}

function textOf(fixture: ComponentFixture<LibraryRecitant>): string {
  return (fixture.nativeElement as HTMLElement).textContent ?? '';
}

function playButtons(fixture: ComponentFixture<LibraryRecitant>): HTMLButtonElement[] {
  const compiled = fixture.nativeElement as HTMLElement;
  return Array.from(
    compiled.querySelectorAll<HTMLButtonElement>('[data-testid="recitation-play"]'),
  );
}

describe('LibraryRecitant', () => {
  let audio: FakeAudioService;

  beforeEach(async () => {
    audio = new FakeAudioService();
    await TestBed.configureTestingModule({
      imports: [LibraryRecitant],
      providers: [provideRouter([]), { provide: AudioService, useValue: audio }],
    }).compileComponents();
  });

  it('should load a Khassida recitant with several recordings', async () => {
    const page = await createPage('khassidas', undefined, RECITANT_AHMADOU_ID);
    const fixture = page.fixture;
    await settle(fixture);

    const component = fixture.componentInstance;
    const compiled = fixture.nativeElement as HTMLElement;

    expect(component.status).toBe('found');
    expect(component.recitant?.id).toBe(RECITANT_AHMADOU_ID);
    expect(component.recitant?.type).toBe('individual');
    expect(component.tracks).toHaveLength(2);
    expect(component.tracks.every((entry) => entry.recitant.id === RECITANT_AHMADOU_ID)).toBe(true);

    expect(compiled.querySelector('[data-testid="recitant-name"]')?.textContent).toContain(
      'Ahmadou Ndiaye',
    );
    expect(compiled.querySelector('[data-testid="recitant-header"]')).not.toBeNull();
    expect(compiled.querySelectorAll('[data-testid="recitation-card"]').length).toBe(2);
    expect(textOf(fixture)).toContain('Individuel');

    const hrefs = Array.from(
      compiled.querySelectorAll<HTMLAnchorElement>('[data-testid="recitation-card"]'),
    ).map((link) => link.getAttribute('href'));
    expect(hrefs).toEqual([
      '/khassidas/oeuvre/khassida-work-matin',
      '/khassidas/oeuvre/khassida-work-soir',
    ]);
  });

  it('should load a Khassida group recitant', async () => {
    const source = fixtureSource({
      getRecordingsByRecitant: async (library, recitantId) =>
        recordingsOf(library).filter((recording) => recording.recitantId === recitantId),
    });

    const page = await createPage('khassidas', source, RECITANT_GROUPE_KHASSIDA_ID);
    const fixture = page.fixture;
    await settle(fixture);

    const component = fixture.componentInstance;

    expect(component.status).toBe('found');
    expect(component.recitant?.id).toBe(RECITANT_GROUPE_KHASSIDA_ID);
    expect(component.recitant?.type).toBe('group');
    expect(component.tracks).toHaveLength(1);
    expect(textOf(fixture)).toContain('Groupe');
  });

  it('should load a Taissir recitant', async () => {
    const page = await createPage('taissir', undefined, RECITANT_FATOU_ID);
    const fixture = page.fixture;
    await settle(fixture);

    const component = fixture.componentInstance;

    expect(component.library).toBe('taissir');
    expect(component.status).toBe('found');
    expect(component.recitant?.id).toBe(RECITANT_FATOU_ID);
    expect(component.tracks.length).toBeGreaterThan(0);
  });

  it('should show a not-found state for an unknown recitant', async () => {
    const page = await createPage('khassidas', undefined, 'missing-recitant');
    const fixture = page.fixture;
    await settle(fixture);

    const component = fixture.componentInstance;
    const compiled = fixture.nativeElement as HTMLElement;

    expect(component.status).toBe('not-found');
    expect(compiled.querySelector('[data-testid="recitant-not-found"]')).not.toBeNull();
    expect(compiled.querySelector('[data-testid="recitant-recordings-section"]')).toBeNull();
  });

  it('should show an empty state when all recordings are rejected by adaptation', async () => {
    // Contrat métier réel : un récitant sans récitation réelle n'apparaît jamais
    // dans `getRecitants(library)`. L'état vide ne subsiste donc que lorsqu'une
    // récitation existe mais est rejetée par l'adaptateur (aucune piste affichable).
    const mismatchedRecording: AudioRecording = {
      id: 'khassida-rec-mismatch',
      library: 'khassidas',
      workId: KHASSIDA_WORK_MATIN_ID,
      audioUrl: 'https://demo.warate.invalid/khassidas/audio/mismatch.mp3',
      recitantId: RECITANT_FATOU_ID,
    };

    const source = fixtureSource({
      getRecitants: async () => [DEMO_RECITANTS[0]],
      getRecordingsByRecitant: async () => [mismatchedRecording],
    });

    const page = await createPage('khassidas', source, RECITANT_AHMADOU_ID);
    const fixture = page.fixture;
    await settle(fixture);

    const component = fixture.componentInstance;
    const compiled = fixture.nativeElement as HTMLElement;

    expect(component.status).toBe('found');
    expect(component.recitant?.id).toBe(RECITANT_AHMADOU_ID);
    expect(component.tracks).toEqual([]);
    expect(compiled.querySelector('[data-testid="recitant-recordings-empty"]')).not.toBeNull();
  });

  it('should treat a recitant with no recording in the library as not found', async () => {
    // « Groupe Khassida » récite dans Khassidas mais n'a aucune récitation
    // Taissir : la page Taissir doit répondre not-found, jamais un état vide.
    const page = await createPage('taissir', undefined, RECITANT_GROUPE_KHASSIDA_ID);
    const fixture = page.fixture;
    await settle(fixture);

    const component = fixture.componentInstance;
    const compiled = fixture.nativeElement as HTMLElement;

    expect(component.library).toBe('taissir');
    expect(component.status).toBe('not-found');
    expect(component.recitant).toBeNull();
    expect(compiled.querySelector('[data-testid="recitant-not-found"]')).not.toBeNull();
    expect(compiled.querySelector('[data-testid="recitant-recordings-empty"]')).toBeNull();
  });

  it('should show an error state and retry the load', async () => {
    const source = fixtureSource({
      getRecordingsByRecitant: async () => {
        throw new Error('source indisponible');
      },
    });

    const page = await createPage('khassidas', source, RECITANT_AHMADOU_ID);
    const fixture = page.fixture;
    await settle(fixture);

    const component = fixture.componentInstance;
    const compiled = fixture.nativeElement as HTMLElement;

    expect(component.status).toBe('error');
    expect(compiled.querySelector('[data-testid="recitant-error"]')).not.toBeNull();

    const retry = compiled.querySelector<HTMLButtonElement>('[data-testid="recitant-error-retry"]');
    expect(retry?.tagName).toBe('BUTTON');
    expect(retry?.getAttribute('type')).toBe('button');

    component.retryLoad();
    expect(component.status).toBe('loading');

    await settle(fixture);

    expect(component.status).toBe('error');
    expect(compiled.querySelector('[data-testid="recitant-error"]')).not.toBeNull();
  });

  it('should distinguish the recitant from the work author', async () => {
    const page = await createPage('khassidas', undefined, RECITANT_AHMADOU_ID);
    const fixture = page.fixture;
    await settle(fixture);

    const component = fixture.componentInstance;
    const first = component.tracks[0];

    expect(first.recitant.nom).toBe('Ahmadou Ndiaye');
    expect(first.display.author).toBe('Cheikh Ahmadou Bamba');
    expect(first.track.interprete).toBe(first.recitant.nom);
    expect(first.track.interprete).not.toBe(first.display.author);
    expect(textOf(fixture)).toContain('Cheikh Ahmadou Bamba');
  });

  it('should reload immediately when the recitant parameter changes without recreating the component', async () => {
    const fatouRecordings = deferred<readonly AudioRecording[]>();
    const source = fixtureSource({
      getRecordingsByRecitant: async (_library, recitantId) =>
        recitantId === RECITANT_AHMADOU_ID
          ? KHASSIDA_RECORDINGS.filter((recording) => recording.recitantId === RECITANT_AHMADOU_ID)
          : fatouRecordings.promise,
    });

    const page = await createPage('khassidas', source, RECITANT_AHMADOU_ID);
    const fixture = page.fixture;
    await settle(fixture);

    expect(fixture.componentInstance.status).toBe('found');
    expect(fixture.componentInstance.tracks).toHaveLength(2);

    page.paramMap.next(convertToParamMap({ recitantId: RECITANT_FATOU_ID }));

    const component = fixture.componentInstance;
    expect(component.recitantId).toBe(RECITANT_FATOU_ID);
    expect(component.status).toBe('loading');
    expect(component.recitant).toBeNull();
    expect(component.tracks).toEqual([]);

    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('[data-testid="recitant-loading"]')).not.toBeNull();
    expect(compiled.querySelectorAll('[data-testid="recitation-card"]').length).toBe(0);

    fatouRecordings.resolve(
      KHASSIDA_RECORDINGS.filter((recording) => recording.recitantId === RECITANT_FATOU_ID),
    );
    await settle(fixture);

    expect(component.status).toBe('found');
    expect(component.recitant?.id).toBe(RECITANT_FATOU_ID);
    expect(component.tracks.map((entry) => entry.track.id)).toEqual(['khassida-rec-sagesse']);
  });

  it('should ignore a stale recitant response that resolves after the latest request', async () => {
    const ahmadouRecordings = deferred<readonly AudioRecording[]>();
    const fatouRecordings = deferred<readonly AudioRecording[]>();

    const source = fixtureSource({
      getRecordingsByRecitant: async (_library, recitantId) =>
        recitantId === RECITANT_AHMADOU_ID ? ahmadouRecordings.promise : fatouRecordings.promise,
    });

    const page = await createPage('khassidas', source, RECITANT_AHMADOU_ID);
    const fixture = page.fixture;
    const component = fixture.componentInstance;

    expect(component.status).toBe('loading');

    page.paramMap.next(convertToParamMap({ recitantId: RECITANT_FATOU_ID }));
    expect(component.recitantId).toBe(RECITANT_FATOU_ID);
    expect(component.status).toBe('loading');

    fatouRecordings.resolve(
      KHASSIDA_RECORDINGS.filter((recording) => recording.recitantId === RECITANT_FATOU_ID),
    );
    await settle(fixture);

    expect(component.status).toBe('found');
    expect(component.recitant?.id).toBe(RECITANT_FATOU_ID);
    expect(component.tracks.map((entry) => entry.track.id)).toEqual(['khassida-rec-sagesse']);

    // La réponse périmée arrive après : elle doit être ignorée.
    ahmadouRecordings.resolve(
      KHASSIDA_RECORDINGS.filter((recording) => recording.recitantId === RECITANT_AHMADOU_ID),
    );
    await settle(fixture);

    expect(component.status).toBe('found');
    expect(component.recitant?.id).toBe(RECITANT_FATOU_ID);
    expect(component.tracks.map((entry) => entry.track.id)).toEqual(['khassida-rec-sagesse']);
  });

  it('should expose keyboard-accessible recitation links with meaningful labels', async () => {
    const page = await createPage('khassidas', undefined, RECITANT_AHMADOU_ID);
    const fixture = page.fixture;
    await settle(fixture);

    const compiled = fixture.nativeElement as HTMLElement;
    const backLink = compiled.querySelector<HTMLAnchorElement>('[data-testid="back-to-library"]');
    const recitationCards = Array.from(
      compiled.querySelectorAll<HTMLAnchorElement>('[data-testid="recitation-card"]'),
    );

    expect(backLink?.tagName).toBe('A');
    expect(backLink?.getAttribute('href')).toBe('/khassidas');

    expect(recitationCards.length).toBe(2);
    for (const card of recitationCards) {
      expect(card.tagName).toBe('A');
      expect(card.getAttribute('href')).toMatch(/^\/khassidas\/oeuvre\//);
      expect(card.getAttribute('aria-label')).toContain('Voir l’œuvre');
      expect(card.getAttribute('aria-label')).toContain('Ahmadou Ndiaye');
    }
  });

  it('should play a Khassida recitation and transmit the AudioTrack', async () => {
    const page = await createPage('khassidas', undefined, RECITANT_AHMADOU_ID);
    const fixture = page.fixture;
    await settle(fixture);

    const component = fixture.componentInstance;
    const expected = component.tracks[0];
    if (expected === undefined) throw new Error('Récitation Khassida introuvable');

    const buttons = playButtons(fixture);
    expect(buttons).toHaveLength(2);

    buttons[0].click();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(audio.playTrack).toHaveBeenCalledTimes(1);
    expect(audio.playTrack).toHaveBeenCalledWith(expected.track);
    expect(expected.track.library).toBe('khassidas');
  });

  it('should play a Taissir recitation through the same path', async () => {
    const page = await createPage('taissir', undefined, RECITANT_FATOU_ID);
    const fixture = page.fixture;
    await settle(fixture);

    const component = fixture.componentInstance;
    const expected = component.tracks[0];
    if (expected === undefined) throw new Error('Récitation Taissir introuvable');

    const buttons = playButtons(fixture);
    expect(buttons.length).toBe(component.tracks.length);
    expect(buttons.length).toBeGreaterThan(0);

    buttons[0].click();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(audio.playTrack).toHaveBeenCalledWith(expected.track);
    expect(expected.track.library).toBe('taissir');
  });

  it('should remember the played projection for future audio actions', async () => {
    const page = await createPage('khassidas', undefined, RECITANT_AHMADOU_ID);
    const fixture = page.fixture;
    await settle(fixture);

    const component = fixture.componentInstance;
    const expected = component.tracks[0];
    if (expected === undefined) throw new Error('Récitation Khassida introuvable');

    playButtons(fixture)[0].click();
    fixture.detectChanges();
    await fixture.whenStable();

    const catalog = TestBed.inject(LibraryTrackCatalog);
    const stored = catalog.get(expected.track);

    expect(stored).toBe(expected);
    expect(stored?.display.author).toBe(expected.display.author);
    expect(stored?.display.recordingLabel).toBeDefined();
  });

  it('should expose and switch the playing state across recitations', async () => {
    const page = await createPage('khassidas', undefined, RECITANT_AHMADOU_ID);
    const fixture = page.fixture;
    await settle(fixture);

    const buttons = playButtons(fixture);
    expect(buttons).toHaveLength(2);

    buttons[0].click();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(buttons[0].getAttribute('aria-pressed')).toBe('true');
    expect(buttons[0].querySelector('i')?.className).toContain('pi-pause');
    expect(buttons[1].getAttribute('aria-pressed')).toBe('false');

    buttons[1].click();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(audio.playTrack).toHaveBeenCalledTimes(2);
    expect(buttons[0].getAttribute('aria-pressed')).toBe('false');
    expect(buttons[1].getAttribute('aria-pressed')).toBe('true');
    expect(buttons[1].querySelector('i')?.className).toContain('pi-pause');
  });

  it('should pause the current recitation when its own play button is pressed again', async () => {
    const page = await createPage('khassidas', undefined, RECITANT_AHMADOU_ID);
    const fixture = page.fixture;
    await settle(fixture);

    const buttons = playButtons(fixture);

    buttons[0].click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(buttons[0].getAttribute('aria-pressed')).toBe('true');

    buttons[0].click();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(audio.isPlaying$.value).toBe(false);
    expect(buttons[0].getAttribute('aria-pressed')).toBe('false');
    expect(buttons[0].querySelector('i')?.className).toContain('pi-play');
  });

  it('should never confuse identical ids across libraries', async () => {
    const page = await createPage('khassidas', undefined, RECITANT_AHMADOU_ID);
    const fixture = page.fixture;
    await settle(fixture);

    const component = fixture.componentInstance;
    const khassida = component.tracks[0];
    if (khassida === undefined) throw new Error('Récitation Khassida introuvable');

    audio.currentTrack$.next(khassida.track);
    audio.isPlaying$.next(true);

    const sameIdOtherLibrary = {
      ...khassida,
      track: { ...khassida.track, library: 'taissir' as const },
    } satisfies LibraryWorkTrack;

    expect(component.isCurrentPlaying(khassida)).toBe(true);
    expect(component.isPlayingEntry(khassida)).toBe(true);
    expect(component.isCurrentPlaying(sameIdOtherLibrary)).toBe(false);
    expect(component.isPlayingEntry(sameIdOtherLibrary)).toBe(false);
  });

  it('should keep the play action outside the navigation link and keyboard reachable', async () => {
    const page = await createPage('khassidas', undefined, RECITANT_AHMADOU_ID);
    const fixture = page.fixture;
    await settle(fixture);

    const compiled = fixture.nativeElement as HTMLElement;
    const cards = Array.from(
      compiled.querySelectorAll<HTMLAnchorElement>('[data-testid="recitation-card"]'),
    );
    const buttons = playButtons(fixture);

    expect(cards).toHaveLength(2);
    expect(buttons).toHaveLength(2);

    for (const card of cards) {
      expect(card.tagName).toBe('A');
      expect(card.getAttribute('href')).toMatch(/^\/khassidas\/oeuvre\//);
      expect(card.querySelector('[data-testid="recitation-play"]')).toBeNull();
    }

    for (const button of buttons) {
      expect(button.tagName).toBe('BUTTON');
      expect(button.getAttribute('type')).toBe('button');
      expect(button.getAttribute('aria-label')).toMatch(/^Lire /);
      expect(button.closest('a')).toBeNull();
      expect(button.tabIndex).not.toBe(-1);
    }
  });

  it('should not render any play button when the recitant has no recitation', async () => {
    const source = fixtureSource({ getRecordingsByRecitant: async () => [] });
    const page = await createPage('khassidas', source, RECITANT_AHMADOU_ID);
    const fixture = page.fixture;
    await settle(fixture);

    expect(fixture.componentInstance.status).toBe('found');
    expect(playButtons(fixture)).toHaveLength(0);
    expect(
      fixture.nativeElement.querySelector('[data-testid="recitant-recordings-empty"]'),
    ).not.toBeNull();
  });

  it('should not render any play button while loading or after an error', async () => {
    const source = fixtureSource({
      getRecordingsByRecitant: async () => {
        throw new Error('lecture impossible');
      },
    });
    const page = await createPage('khassidas', source, RECITANT_AHMADOU_ID);
    const fixture = page.fixture;

    fixture.detectChanges();
    expect(playButtons(fixture)).toHaveLength(0);

    await settle(fixture);

    expect(fixture.componentInstance.status).toBe('error');
    expect(playButtons(fixture)).toHaveLength(0);
  });
});
