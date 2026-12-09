import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, ParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';

import {
  KHASSIDA_AUTHOR_BAMBA,
  KHASSIDA_AUTHOR_MALICK_SY,
  KHASSIDA_RECORDINGS,
  KHASSIDA_WORKS,
} from '../library/fixtures/khassidas.fixtures';
import {
  TAISSIR_AUTHOR_SY,
  TAISSIR_RECORDINGS,
  TAISSIR_WORKS,
} from '../library/fixtures/taissir.fixtures';
import { LibraryDataSource } from '../library/library-data-source';
import { LIBRARY_DATA_SOURCE } from '../library/library-data-source.token';
import { WorkLibrary } from '../model/audio-track.model';
import { Work } from '../model/work.model';
import { LibraryAuthor } from './library-author';

function worksOf(library: WorkLibrary) {
  return library === 'khassidas' ? KHASSIDA_WORKS : TAISSIR_WORKS;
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
    getRecordingsByRecitant: async () => [],
    getRecitants: async () => [] as never,
    getWorkById: async (library, workId) =>
      worksOf(library).find((work) => work.id === workId) ?? null,
  };

  return { ...base, ...overrides };
}

function routeFor(library: WorkLibrary, authorName: string) {
  const paramMap = new BehaviorSubject<ParamMap>(convertToParamMap({ authorName: authorName }));
  const route = {
    snapshot: { data: { library }, paramMap },
    paramMap,
  } as unknown as ActivatedRoute;
  return { route, paramMap };
}

async function createPage(library: WorkLibrary, source?: LibraryDataSource, authorName = '') {
  const { route, paramMap } = routeFor(library, authorName);
  await TestBed.configureTestingModule({
    imports: [LibraryAuthor],
    providers: [
      provideRouter([]),
      { provide: ActivatedRoute, useValue: route },
      ...(source === undefined ? [] : [{ provide: LIBRARY_DATA_SOURCE, useValue: source }]),
    ],
  }).compileComponents();

  const fixture = TestBed.createComponent(LibraryAuthor);
  fixture.detectChanges();
  return { fixture, paramMap };
}

async function settle(fixture: ComponentFixture<LibraryAuthor>): Promise<void> {
  await fixture.whenStable();
  await new Promise((resolve) => setTimeout(resolve));
  await fixture.whenStable();
}

describe('LibraryAuthor', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LibraryAuthor],
      providers: [provideRouter([])],
    }).compileComponents();
  });

  it('should load a Khassida author with several works', async () => {
    const page = await createPage('khassidas', undefined, KHASSIDA_AUTHOR_BAMBA);
    const fixture = page.fixture;
    await settle(fixture);

    const component = fixture.componentInstance;
    const compiled = fixture.nativeElement as HTMLElement;

    expect(component.status).toBe('found');
    expect(component.authorName).toBe(KHASSIDA_AUTHOR_BAMBA);
    expect(component.works.map((work) => work.id)).toEqual([
      'khassida-work-matin',
      'khassida-work-soir',
    ]);
    expect(component.works).toHaveLength(2);

    expect(compiled.querySelector('[data-testid="author-name"]')?.textContent).toContain(
      KHASSIDA_AUTHOR_BAMBA,
    );
    expect(compiled.querySelector('[data-testid="author-works-section"]')).not.toBeNull();
    expect(compiled.querySelectorAll('[data-testid="work-card"]').length).toBe(2);
  });

  it('should load a Taissir author and open a work detail', async () => {
    const page = await createPage('taissir', undefined, TAISSIR_AUTHOR_SY);
    const fixture = page.fixture;
    await settle(fixture);

    const component = fixture.componentInstance;
    const compiled = fixture.nativeElement as HTMLElement;

    expect(component.library).toBe('taissir');
    expect(component.status).toBe('found');
    expect(component.works.map((work) => work.id)).toEqual([
      'taissir-work-fatiha',
      'taissir-work-baqara',
    ]);

    const link = compiled.querySelector<HTMLAnchorElement>('[data-testid="work-card"]');
    expect(link?.getAttribute('href')).toBe('/taissir/oeuvre/taissir-work-fatiha');
  });

  it('should show a not-found state for an unknown author', async () => {
    const page = await createPage('khassidas', undefined, 'Auteur Inconnu');
    const fixture = page.fixture;
    await settle(fixture);

    const component = fixture.componentInstance;
    const compiled = fixture.nativeElement as HTMLElement;

    expect(component.status).toBe('not-found');
    expect(compiled.querySelector('[data-testid="author-not-found"]')).not.toBeNull();
    expect(compiled.querySelector('[data-testid="author-works-section"]')).toBeNull();
  });

  it('should show an error state and retry the load', async () => {
    let attempts = 0;
    const source = fixtureSource({
      getWorksByAuthor: async (_library, auteur) => {
        if (auteur === KHASSIDA_AUTHOR_BAMBA) {
          attempts += 1;
          if (attempts === 1) throw new Error('source indisponible');
        }
        return worksOf('khassidas').filter((work) => work.auteur === auteur);
      },
    });

    const page = await createPage('khassidas', source, KHASSIDA_AUTHOR_BAMBA);
    const fixture = page.fixture;
    await settle(fixture);

    const component = fixture.componentInstance;
    const compiled = fixture.nativeElement as HTMLElement;

    expect(component.status).toBe('error');
    expect(compiled.querySelector('[data-testid="author-error"]')).not.toBeNull();

    const retry = compiled.querySelector<HTMLButtonElement>('[data-testid="author-error-retry"]');
    expect(retry?.tagName).toBe('BUTTON');
    expect(retry?.getAttribute('type')).toBe('button');

    component.retryLoad();
    expect(component.status).toBe('loading');

    await settle(fixture);

    expect(component.status).toBe('found');
    expect(component.works).toHaveLength(2);
    expect(compiled.querySelector('[data-testid="author-error"]')).toBeNull();
  });

  it('should show a loading state before the data resolves', async () => {
    const pending = new Promise<readonly never[]>((resolve) => {
      void resolve([]);
    });
    const source = fixtureSource({
      getWorksByAuthor: async () => {
        await pending;
        return [];
      },
    });

    const page = await createPage('khassidas', source, KHASSIDA_AUTHOR_BAMBA);
    const fixture = page.fixture;

    expect(fixture.componentInstance.status).toBe('loading');
    expect(fixture.nativeElement.querySelector('[data-testid="author-loading"]')).not.toBeNull();
  });

  it('should reload immediately when the author parameter changes without recreating the component', async () => {
    const malickWorks = deferred<readonly Work[]>();
    const source = fixtureSource({
      getWorksByAuthor: async (_library, auteur) =>
        auteur === KHASSIDA_AUTHOR_BAMBA
          ? KHASSIDA_WORKS.filter((work) => work.auteur === KHASSIDA_AUTHOR_BAMBA)
          : malickWorks.promise,
    });

    const page = await createPage('khassidas', source, KHASSIDA_AUTHOR_BAMBA);
    const fixture = page.fixture;
    await settle(fixture);

    expect(fixture.componentInstance.status).toBe('found');
    expect(fixture.componentInstance.works).toHaveLength(2);

    page.paramMap.next(convertToParamMap({ authorName: KHASSIDA_AUTHOR_MALICK_SY }));

    const component = fixture.componentInstance;
    expect(component.authorName).toBe(KHASSIDA_AUTHOR_MALICK_SY);
    expect(component.status).toBe('loading');
    expect(component.works).toEqual([]);

    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('[data-testid="author-loading"]')).not.toBeNull();
    expect(compiled.querySelectorAll('[data-testid="work-card"]').length).toBe(0);

    malickWorks.resolve(KHASSIDA_WORKS.filter((work) => work.auteur === KHASSIDA_AUTHOR_MALICK_SY));
    await settle(fixture);

    expect(component.status).toBe('found');
    expect(component.works.map((work) => work.id)).toEqual([
      'khassida-work-foi',
      'khassida-work-sagesse',
      'khassida-work-sans-recitation',
    ]);
    expect(compiled.querySelector('[data-testid="author-name"]')?.textContent).toContain(
      KHASSIDA_AUTHOR_MALICK_SY,
    );
  });

  it('should ignore a stale author response that resolves after the latest request', async () => {
    const bambaWorks = deferred<readonly Work[]>();
    const malickWorks = deferred<readonly Work[]>();

    const source = fixtureSource({
      getWorksByAuthor: async (_library, auteur) =>
        auteur === KHASSIDA_AUTHOR_BAMBA ? bambaWorks.promise : malickWorks.promise,
    });

    const page = await createPage('khassidas', source, KHASSIDA_AUTHOR_BAMBA);
    const fixture = page.fixture;
    const component = fixture.componentInstance;

    expect(component.status).toBe('loading');

    page.paramMap.next(convertToParamMap({ authorName: KHASSIDA_AUTHOR_MALICK_SY }));
    expect(component.authorName).toBe(KHASSIDA_AUTHOR_MALICK_SY);
    expect(component.status).toBe('loading');

    malickWorks.resolve(KHASSIDA_WORKS.filter((work) => work.auteur === KHASSIDA_AUTHOR_MALICK_SY));
    await settle(fixture);

    expect(component.status).toBe('found');
    expect(component.works).toHaveLength(3);
    expect(component.works.every((work) => work.auteur === KHASSIDA_AUTHOR_MALICK_SY)).toBe(true);

    // La réponse périmée arrive après : elle doit être ignorée.
    bambaWorks.resolve(KHASSIDA_WORKS.filter((work) => work.auteur === KHASSIDA_AUTHOR_BAMBA));
    await settle(fixture);

    expect(component.status).toBe('found');
    expect(component.authorName).toBe(KHASSIDA_AUTHOR_MALICK_SY);
    expect(component.works).toHaveLength(3);
    expect(component.works.every((work) => work.auteur === KHASSIDA_AUTHOR_MALICK_SY)).toBe(true);
  });

  it('should query the library from the route and never mix Khassidas and Taissir works', async () => {
    const requestedLibraries: WorkLibrary[] = [];
    const source = fixtureSource({
      getWorksByAuthor: async (library, auteur) => {
        requestedLibraries.push(library);
        return worksOf(library).filter((work) => work.auteur === auteur);
      },
    });

    const page = await createPage('taissir', source, TAISSIR_AUTHOR_SY);
    const fixture = page.fixture;
    await settle(fixture);

    const component = fixture.componentInstance;

    expect(requestedLibraries).toEqual(['taissir']);
    expect(component.library).toBe('taissir');
    expect(component.works.map((work) => work.id)).toEqual([
      'taissir-work-fatiha',
      'taissir-work-baqara',
    ]);
    expect(component.works.every((work) => work.library === 'taissir')).toBe(true);
  });

  it('should preserve an accented author name and match it exactly', async () => {
    const accentedAuthor = 'Cheikh Ahmadou Bàmba Mbàcke';
    const decoyAuthor = 'Cheikh Ahmadou Bamba Mbâcke';
    const accentedWorks: readonly Work[] = [
      {
        id: 'accent-work-1',
        library: 'khassidas',
        titre: 'Œuvre accentuée',
        auteur: accentedAuthor,
        categorie: 'Panégyrique',
      },
      {
        id: 'accent-work-2',
        library: 'khassidas',
        titre: 'Œuvre du sosie',
        auteur: decoyAuthor,
        categorie: 'Panégyrique',
      },
    ];

    const requests: string[] = [];
    const source = fixtureSource({
      getWorksByAuthor: async (_library, auteur) => {
        requests.push(auteur);
        return accentedWorks.filter((work) => work.auteur === auteur);
      },
    });

    const page = await createPage('khassidas', source, accentedAuthor);
    const fixture = page.fixture;
    await settle(fixture);

    const component = fixture.componentInstance;
    const compiled = fixture.nativeElement as HTMLElement;

    expect(requests).toEqual([accentedAuthor]);
    expect(component.status).toBe('found');
    expect(component.authorName).toBe(accentedAuthor);
    expect(component.works.map((work) => work.id)).toEqual(['accent-work-1']);
    expect(compiled.querySelector('[data-testid="author-name"]')?.textContent?.trim()).toBe(
      accentedAuthor,
    );
  });

  it('should expose keyboard-accessible links with meaningful labels', async () => {
    const page = await createPage('khassidas', undefined, KHASSIDA_AUTHOR_BAMBA);
    const fixture = page.fixture;
    await settle(fixture);

    const compiled = fixture.nativeElement as HTMLElement;
    const backLink = compiled.querySelector<HTMLAnchorElement>('[data-testid="back-to-library"]');
    const workCards = Array.from(
      compiled.querySelectorAll<HTMLAnchorElement>('[data-testid="work-card"]'),
    );

    expect(backLink?.tagName).toBe('A');
    expect(backLink?.getAttribute('href')).toBe('/khassidas');

    expect(workCards.length).toBe(2);
    for (const card of workCards) {
      expect(card.tagName).toBe('A');
      expect(card.getAttribute('href')).toMatch(/^\/khassidas\/oeuvre\//);
      expect(card.getAttribute('aria-label')).toContain('Voir l’œuvre');
    }
  });
});
