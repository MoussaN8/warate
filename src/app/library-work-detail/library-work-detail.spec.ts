import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, ParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';

import {
  KHASSIDA_AUTHOR_BAMBA,
  KHASSIDA_RECORDINGS,
  KHASSIDA_WORKS,
  KHASSIDA_WORK_MATIN_ID,
  KHASSIDA_WORK_SANS_RECITATION_ID,
  KHASSIDA_WORK_SOIR_ID,
} from '../library/fixtures/khassidas.fixtures';
import {
  TAISSIR_RECORDINGS,
  TAISSIR_WORKS,
  TAISSIR_WORK_FATIHA_ID,
} from '../library/fixtures/taissir.fixtures';
import {
  DEMO_RECITANTS,
  RECITANT_AHMADOU_ID,
  RECITANT_FATOU_ID,
  RECITANT_GROUPE_DAHIRA_ID,
  RECITANT_GROUPE_KHASSIDA_ID,
  RECITANT_MOUSSA_ID,
} from '../library/fixtures/recitants.fixtures';
import { LibraryDataSource } from '../library/library-data-source';
import { LIBRARY_DATA_SOURCE } from '../library/library-data-source.token';
import { WorkLibrary } from '../model/audio-track.model';
import { AudioRecording } from '../model/audio-recording.model';
import { Work } from '../model/work.model';
import { LibraryWorkDetail } from './library-work-detail';

function recordingOf(recordings: readonly AudioRecording[], id: string): AudioRecording {
  const recording = recordings.find((candidate) => candidate.id === id);
  if (recording === undefined) throw new Error(`Récitation introuvable : ${id}`);
  return recording;
}

function worksOf(library: WorkLibrary) {
  return library === 'khassidas' ? KHASSIDA_WORKS : TAISSIR_WORKS;
}

function recordingsOf(library: WorkLibrary) {
  return library === 'khassidas' ? KHASSIDA_RECORDINGS : TAISSIR_RECORDINGS;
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

function routeFor(library: WorkLibrary, workId: string) {
  const paramMap = new BehaviorSubject<ParamMap>(convertToParamMap({ workId }));
  const route = {
    snapshot: { data: { library }, paramMap },
    paramMap,
  } as unknown as ActivatedRoute;
  return { route, paramMap };
}

async function createPage(
  library: WorkLibrary,
  source?: LibraryDataSource,
  workId = KHASSIDA_WORK_MATIN_ID,
) {
  const { route, paramMap } = routeFor(library, workId);
  await TestBed.configureTestingModule({
    imports: [LibraryWorkDetail],
    providers: [
      provideRouter([]),
      { provide: ActivatedRoute, useValue: route },
      ...(source === undefined ? [] : [{ provide: LIBRARY_DATA_SOURCE, useValue: source }]),
    ],
  }).compileComponents();

  const fixture = TestBed.createComponent(LibraryWorkDetail);
  fixture.detectChanges();
  return { fixture, paramMap };
}

async function settle(fixture: ComponentFixture<LibraryWorkDetail>): Promise<void> {
  await fixture.whenStable();
  await new Promise((resolve) => setTimeout(resolve));
  await fixture.whenStable();
}

function recitations(fixture: ComponentFixture<LibraryWorkDetail>): HTMLElement[] {
  const compiled = fixture.nativeElement as HTMLElement;
  return Array.from(compiled.querySelectorAll<HTMLElement>('[data-testid="recitation-card"]'));
}

function textOf(fixture: ComponentFixture<LibraryWorkDetail>): string {
  return (fixture.nativeElement as HTMLElement).textContent ?? '';
}

describe('LibraryWorkDetail', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LibraryWorkDetail],
      providers: [provideRouter([])],
    }).compileComponents();
  });

  it('should load a Khassida work with its recitations', async () => {
    const page = await createPage('khassidas');
    const fixture = page.fixture;
    await settle(fixture);

    const component = fixture.componentInstance;
    const compiled = fixture.nativeElement as HTMLElement;

    expect(component.status).toBe('found');
    expect(component.work?.id).toBe(KHASSIDA_WORK_MATIN_ID);
    expect(component.work?.auteur).toBe(KHASSIDA_AUTHOR_BAMBA);
    expect(component.work?.library).toBe('khassidas');
    expect(component.tracks).toHaveLength(2);

    expect(compiled.querySelector('[data-testid="work-title"]')?.textContent).toContain(
      'Le poème du matin',
    );
    expect(compiled.querySelector('[data-testid="work-cover"]')).not.toBeNull();
    expect(compiled.querySelector('[data-testid="back-to-library"]')).not.toBeNull();

    const backHref = (
      compiled.querySelector('[data-testid="back-to-library"]') as HTMLAnchorElement
    ).getAttribute('href');
    expect(backHref).toBe('/khassidas');
  });

  it('should load a Taissir work with its recitations', async () => {
    const page = await createPage('taissir', undefined, TAISSIR_WORK_FATIHA_ID);
    const fixture = page.fixture;
    await settle(fixture);

    const component = fixture.componentInstance;

    expect(component.library).toBe('taissir');
    expect(component.status).toBe('found');
    expect(component.work?.id).toBe(TAISSIR_WORK_FATIHA_ID);
    expect(component.work?.library).toBe('taissir');
    expect(component.tracks).toHaveLength(2);
    expect(component.work?.auteur).toBe('Cheikh Abdoul Aziz Sy');
  });

  it('should keep the author and the performer distinct', async () => {
    const page = await createPage('khassidas');
    const fixture = page.fixture;
    await settle(fixture);

    const component = fixture.componentInstance;

    expect(component.work?.auteur).toBe('Cheikh Ahmadou Bamba');
    expect(component.tracks[0]?.track.interprete).toBe('Ahmadou Ndiaye');
    expect(component.tracks[0]?.track.interprete).not.toBe(component.work?.auteur);
  });

  it('should display individual and group recitants with optional images', async () => {
    const page = await createPage('taissir', undefined, TAISSIR_WORK_FATIHA_ID);
    const fixture = page.fixture;
    await settle(fixture);

    const component = fixture.componentInstance;
    const compiled = fixture.nativeElement as HTMLElement;

    expect(component.tracks).toHaveLength(2);
    expect(component.tracks[0]?.recitant.id).toBe(RECITANT_FATOU_ID);
    expect(component.tracks[0]?.recitant.type).toBe('individual');
    expect(component.tracks[1]?.recitant.id).toBe(RECITANT_MOUSSA_ID);
    expect(component.tracks[1]?.recitant.type).toBe('individual');

    const cards = recitations(fixture);
    expect(cards).toHaveLength(2);
    expect(textOf(fixture)).toContain('Version intégrale');
    expect(textOf(fixture)).toContain('Version courte');
    expect(textOf(fixture)).toContain('Tafsir de la sourate Al-Fatiha');

    const cardsWithImage = cards.filter((card) => card.querySelector('img') !== null).length;
    expect(cardsWithImage).toBeGreaterThan(0);
    expect(cardsWithImage).toBeLessThan(cards.length);
  });

  it('should display a group recitant for a Khassida work', async () => {
    const page = await createPage('khassidas');
    const fixture = page.fixture;
    await settle(fixture);

    const component = fixture.componentInstance;

    const chorale = component.tracks.find(
      (entry) => entry.track.id === 'khassida-rec-matin-chorale',
    );
    expect(chorale).toBeDefined();
    if (chorale === undefined) throw new Error('Récitation chorale introuvable');
    expect(chorale.recitant.id).toBe(RECITANT_GROUPE_DAHIRA_ID);
    expect(chorale.recitant.type).toBe('group');
  });

  it('should show a smooth empty state for a work without recitation', async () => {
    const page = await createPage('khassidas', undefined, KHASSIDA_WORK_SANS_RECITATION_ID);
    const fixture = page.fixture;
    await settle(fixture);

    const component = fixture.componentInstance;

    expect(component.status).toBe('found');
    expect(component.work?.id).toBe(KHASSIDA_WORK_SANS_RECITATION_ID);
    expect(component.tracks).toEqual([]);
    expect(component.errorMessage).toBeNull();
    expect(fixture.nativeElement.querySelector('[data-testid="recitations-empty"]')).not.toBeNull();
  });

  it('should show a not-found state for an unknown work', async () => {
    const page = await createPage('khassidas', undefined, 'unknown-work');
    const fixture = page.fixture;
    await settle(fixture);

    const component = fixture.componentInstance;
    const compiled = fixture.nativeElement as HTMLElement;

    expect(component.status).toBe('not-found');
    expect(compiled.querySelector('[data-testid="work-not-found"]')).not.toBeNull();
    expect(compiled.querySelector('[data-testid="work-error"]')).toBeNull();
    expect(compiled.querySelector('[data-testid="recitations-empty"]')).toBeNull();
  });

  it('should not expose a Taissir work through a Khassidas route', async () => {
    const page = await createPage('khassidas', undefined, TAISSIR_WORK_FATIHA_ID);
    const fixture = page.fixture;
    await settle(fixture);

    const component = fixture.componentInstance;

    expect(component.library).toBe('khassidas');
    expect(component.status).toBe('not-found');
  });

  it('should show an error state and retry the load', async () => {
    let attempts = 0;
    const source = fixtureSource({
      getWorkById: async (library, workId) => {
        if (workId === KHASSIDA_WORK_MATIN_ID) {
          attempts += 1;
          if (attempts === 1) throw new Error('lecture impossible');
        }
        const work = worksOf(library).find((candidate) => candidate.id === workId);
        return work ?? null;
      },
    });

    const page = await createPage('khassidas', source);
    const fixture = page.fixture;
    await settle(fixture);

    const component = fixture.componentInstance;
    const compiled = fixture.nativeElement as HTMLElement;

    expect(component.status).toBe('error');
    expect(component.errorMessage).toBe('Impossible de charger cette œuvre pour le moment.');
    expect(compiled.querySelector('[data-testid="work-error"]')).not.toBeNull();

    component.retryLoad();
    expect(component.status).toBe('loading');

    await settle(fixture);

    expect(component.status).toBe('found');
    expect(component.work?.id).toBe(KHASSIDA_WORK_MATIN_ID);
    expect(compiled.querySelector('[data-testid="work-error"]')).toBeNull();
  });

  it('should reset the content when the work parameter changes', async () => {
    const page = await createPage('khassidas');
    const fixture = page.fixture;
    await settle(fixture);

    expect(fixture.componentInstance.work?.id).toBe(KHASSIDA_WORK_MATIN_ID);

    page.paramMap.next(convertToParamMap({ workId: KHASSIDA_WORK_SOIR_ID }));
    await settle(fixture);

    const component = fixture.componentInstance;
    expect(component.status).toBe('found');
    expect(component.work?.id).toBe(KHASSIDA_WORK_SOIR_ID);
    expect(component.tracks).toHaveLength(1);
  });

  it('should ignore a stale response from a previous work', async () => {
    let resolveMatin!: (work: Work | null) => void;
    const matinPromise = new Promise<Work | null>((resolve) => {
      resolveMatin = resolve;
    });
    const source = fixtureSource({
      getWorkById: async (library, workId) =>
        workId === KHASSIDA_WORK_MATIN_ID
          ? matinPromise
          : (worksOf(library).find((work) => work.id === workId) ?? null),
    });

    const page = await createPage('khassidas', source);
    const fixture = page.fixture;
    await settle(fixture);
    expect(fixture.componentInstance.status).toBe('loading');
    expect(fixture.componentInstance.work).toBeNull();

    page.paramMap.next(convertToParamMap({ workId: KHASSIDA_WORK_SOIR_ID }));
    await settle(fixture);
    expect(fixture.componentInstance.work?.id).toBe(KHASSIDA_WORK_SOIR_ID);

    resolveMatin(null);
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();

    expect(fixture.componentInstance.work?.id).toBe(KHASSIDA_WORK_SOIR_ID);
    expect(fixture.componentInstance.status).toBe('found');
  });

  it('should not expose audio controls or invalid recordings', async () => {
    const studio = recordingOf(KHASSIDA_RECORDINGS, 'khassida-rec-matin-studio');
    const broken: AudioRecording = {
      ...studio,
      id: 'khassida-rec-matin-broken',
      recitantId: 'missing-recitant',
    };
    const source = fixtureSource({
      getRecordings: async (library, workId) => {
        const recordings = recordingsOf(library).filter((recording) => recording.workId === workId);
        if (workId !== KHASSIDA_WORK_MATIN_ID) return recordings;
        return [studio, broken];
      },
    });

    const page = await createPage('khassidas', source);
    const fixture = page.fixture;
    await settle(fixture);

    const component = fixture.componentInstance;

    expect(component.status).toBe('found');
    expect(component.tracks).toHaveLength(1);
    expect(component.tracks[0]?.track.id).toBe('khassida-rec-matin-studio');
    expect(component.tracks[0]?.recitant.id).toBe(RECITANT_AHMADOU_ID);

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('audio')).toBeNull();
  });
});
