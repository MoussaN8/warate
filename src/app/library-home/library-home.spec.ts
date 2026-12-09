import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';

import {
  KHASSIDA_AUTHOR_BAMBA,
  KHASSIDA_AUTHOR_MALICK_SY,
  KHASSIDA_RECORDINGS,
  KHASSIDA_WORKS,
} from '../library/fixtures/khassidas.fixtures';
import {
  DEMO_RECITANTS,
  RECITANT_AHMADOU_ID,
  RECITANT_FATOU_ID,
  RECITANT_GROUPE_DAHIRA_ID,
  RECITANT_GROUPE_KHASSIDA_ID,
} from '../library/fixtures/recitants.fixtures';
import {
  TAISSIR_AUTHOR_NIASSE,
  TAISSIR_AUTHOR_SY,
  TAISSIR_RECORDINGS,
  TAISSIR_WORKS,
} from '../library/fixtures/taissir.fixtures';
import { LibraryDataSource } from '../library/library-data-source';
import { LIBRARY_DATA_SOURCE } from '../library/library-data-source.token';
import { WorkLibrary } from '../model/audio-track.model';
import { Work } from '../model/work.model';
import { LibraryHome } from './library-home';

/** Source de test qui expose directement les fixtures, sans copie défensive. */
function fixtureSource(overrides: Partial<LibraryDataSource> = {}): LibraryDataSource {
  const worksOf = (library: WorkLibrary) =>
    library === 'khassidas' ? KHASSIDA_WORKS : TAISSIR_WORKS;
  const recordingsOf = (library: WorkLibrary) =>
    library === 'khassidas' ? KHASSIDA_RECORDINGS : TAISSIR_RECORDINGS;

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

async function createPage(
  library: WorkLibrary,
  source?: LibraryDataSource,
): Promise<ComponentFixture<LibraryHome>> {
  await TestBed.configureTestingModule({
    imports: [LibraryHome],
    providers: [
      provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { data: { library } } } },
      ...(source === undefined ? [] : [{ provide: LIBRARY_DATA_SOURCE, useValue: source }]),
    ],
  }).compileComponents();

  const fixture = TestBed.createComponent(LibraryHome);
  fixture.detectChanges();
  return fixture;
}

/** Laisse les chargements asynchrones se terminer, puis resynchronise le DOM. */
async function settle(fixture: ComponentFixture<LibraryHome>): Promise<void> {
  await fixture.whenStable();
  await new Promise((resolve) => setTimeout(resolve));
  await fixture.whenStable();
}

describe('LibraryHome', () => {
  it('should configure the Khassida library and load its works', async () => {
    const fixture = await createPage('khassidas');
    await settle(fixture);

    const component = fixture.componentInstance;
    const compiled = fixture.nativeElement as HTMLElement;

    expect(component.library).toBe('khassidas');
    expect(component.isLoading).toBe(false);
    expect(component.works.map((work) => work.id)).toEqual(KHASSIDA_WORKS.map((work) => work.id));
    expect(component.works.every((work) => work.library === 'khassidas')).toBe(true);
    expect(compiled.querySelector('[data-testid="library-title"]')?.textContent).toContain(
      'Khassidas',
    );
    expect(compiled.querySelectorAll('[data-testid="work-card"]').length).toBe(
      KHASSIDA_WORKS.length,
    );
  });

  it('should configure the Taissir library and load its works', async () => {
    const fixture = await createPage('taissir');
    await settle(fixture);

    const component = fixture.componentInstance;
    const compiled = fixture.nativeElement as HTMLElement;

    expect(component.library).toBe('taissir');
    expect(component.works.map((work) => work.id)).toEqual(TAISSIR_WORKS.map((work) => work.id));
    expect(component.works.every((work) => work.library === 'taissir')).toBe(true);
    expect(compiled.querySelector('[data-testid="library-title"]')?.textContent).toContain(
      'Taissir',
    );
  });

  it('should group works by author without duplicating them', async () => {
    const fixture = await createPage('khassidas');
    await settle(fixture);

    const component = fixture.componentInstance;
    const compiled = fixture.nativeElement as HTMLElement;
    const authorCards = Array.from(
      compiled.querySelectorAll<HTMLElement>('[data-testid="author-card"]'),
    );

    expect(component.authors).toEqual([
      { nom: KHASSIDA_AUTHOR_BAMBA, workCount: 2 },
      { nom: KHASSIDA_AUTHOR_MALICK_SY, workCount: 3 },
    ]);
    expect(authorCards).toHaveLength(2);
    expect(authorCards[0].textContent).toContain(KHASSIDA_AUTHOR_BAMBA);
    expect(authorCards[1].textContent).toContain(KHASSIDA_AUTHOR_MALICK_SY);
  });

  it('should link an author card to the author discovery page', async () => {
    const fixture = await createPage('khassidas');
    await settle(fixture);

    const compiled = fixture.nativeElement as HTMLElement;
    const link = compiled.querySelector<HTMLAnchorElement>('[data-testid="author-card"]');

    expect(link).not.toBeNull();
    expect(link?.getAttribute('href')).toBe(
      '/khassidas/auteur/' + encodeURIComponent(KHASSIDA_AUTHOR_BAMBA),
    );
  });

  it('should generate an encoded author link for a name with spaces and accents', async () => {
    const accentedAuthor = 'Cheikh Ahmadou Bàmba Mbàcke';
    const accentedWorks: readonly Work[] = [
      {
        id: 'accent-work-1',
        library: 'khassidas',
        titre: 'Œuvre accentuée',
        auteur: accentedAuthor,
        categorie: 'Panégyrique',
      },
    ];

    const fixture = await createPage(
      'khassidas',
      fixtureSource({ getWorks: async () => accentedWorks }),
    );
    await settle(fixture);

    const compiled = fixture.nativeElement as HTMLElement;
    const link = compiled.querySelector<HTMLAnchorElement>('[data-testid="author-card"]');

    expect(link).not.toBeNull();
    expect(link?.getAttribute('href')).toBe(
      '/khassidas/auteur/' + encodeURIComponent(accentedAuthor),
    );
    expect(link?.getAttribute('aria-label')).toBe('Voir les œuvres de ' + accentedAuthor);
  });

  it('should group Taissir works by author', async () => {
    const fixture = await createPage('taissir');
    await settle(fixture);

    expect(fixture.componentInstance.authors).toEqual([
      { nom: TAISSIR_AUTHOR_SY, workCount: 2 },
      { nom: TAISSIR_AUTHOR_NIASSE, workCount: 2 },
    ]);
  });

  it('should display individual and group reciters, with optional images', async () => {
    const fixture = await createPage('khassidas');
    await settle(fixture);

    const component = fixture.componentInstance;
    const compiled = fixture.nativeElement as HTMLElement;
    const cards = Array.from(
      compiled.querySelectorAll<HTMLElement>('[data-testid="recitant-card"]'),
    );

    expect(component.recitants.map((recitant) => recitant.id)).toEqual([
      RECITANT_AHMADOU_ID,
      RECITANT_FATOU_ID,
      RECITANT_GROUPE_DAHIRA_ID,
      RECITANT_GROUPE_KHASSIDA_ID,
    ]);
    expect(component.recitants).toHaveLength(4);
    expect(cards).toHaveLength(4);
    expect(compiled.textContent).toContain('Dahira des étudiants');
    expect(compiled.textContent).toContain('Groupe');
    expect(compiled.textContent).toContain('Individuel');

    const cardsWithImage = cards.filter((card) => card.querySelector('img') !== null).length;
    expect(cardsWithImage).toBeGreaterThan(0);
    expect(cardsWithImage).toBeLessThan(cards.length);
  });

  it('should link a work card to its detail page within the library', async () => {
    const fixture = await createPage('khassidas');
    await settle(fixture);

    const compiled = fixture.nativeElement as HTMLElement;
    const link = compiled.querySelector<HTMLAnchorElement>('[data-testid="work-card"]');

    expect(link).not.toBeNull();
    expect(link?.getAttribute('href')).toBe('/khassidas/oeuvre/khassida-work-matin');
  });

  it('should link a Taissir work card to its detail page within the library', async () => {
    const fixture = await createPage('taissir');
    await settle(fixture);

    const compiled = fixture.nativeElement as HTMLElement;
    const link = compiled.querySelector<HTMLAnchorElement>('[data-testid="work-card"]');

    expect(link).not.toBeNull();
    expect(link?.getAttribute('href')).toBe('/taissir/oeuvre/taissir-work-fatiha');
  });

  it('should show a placeholder for works without an image', async () => {
    const fixture = await createPage('khassidas');
    await settle(fixture);

    const cards = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>(
        '[data-testid="work-card"]',
      ),
    );
    const cardsWithImage = cards.filter((card) => card.querySelector('img') !== null).length;

    expect(cardsWithImage).toBeGreaterThan(0);
    expect(cardsWithImage).toBeLessThan(cards.length);
  });

  it('should link a recitant card to the recitant discovery page', async () => {
    const fixture = await createPage('khassidas');
    await settle(fixture);

    const compiled = fixture.nativeElement as HTMLElement;
    const link = compiled.querySelector<HTMLAnchorElement>('[data-testid="recitant-card"]');

    expect(link).not.toBeNull();
    expect(link?.getAttribute('href')).toBe('/khassidas/recitant/recitant-ahmadou-ndiaye');
  });

  it('should show the loading state before the data resolves', async () => {
    let resolveWorks!: (works: readonly Work[]) => void;
    const pending = new Promise<readonly Work[]>((resolve) => {
      resolveWorks = resolve;
    });

    const fixture = await createPage('khassidas', fixtureSource({ getWorks: () => pending }));
    const component = fixture.componentInstance;
    const compiled = fixture.nativeElement as HTMLElement;

    expect(component.isLoading).toBe(true);
    expect(compiled.querySelector('[data-testid="library-loading"]')).not.toBeNull();

    resolveWorks(KHASSIDA_WORKS);
    await settle(fixture);

    expect(component.isLoading).toBe(false);
    expect(component.works).toHaveLength(KHASSIDA_WORKS.length);
  });

  it('should show distinct empty states when there is no data', async () => {
    const fixture = await createPage(
      'khassidas',
      fixtureSource({
        getWorks: async () => [],
        getRecitants: async () => [],
      }),
    );
    await settle(fixture);

    const component = fixture.componentInstance;
    const compiled = fixture.nativeElement as HTMLElement;

    expect(component.works).toEqual([]);
    expect(component.authors).toEqual([]);
    expect(component.recitants).toEqual([]);
    expect(compiled.querySelector('[data-testid="works-empty"]')).not.toBeNull();
    expect(compiled.querySelector('[data-testid="authors-empty"]')).not.toBeNull();
    expect(compiled.querySelector('[data-testid="recitants-empty"]')).not.toBeNull();
    expect(compiled.querySelectorAll('[data-testid="work-card"]').length).toBe(0);
  });

  it('should show an error state and retry the load', async () => {
    let attempts = 0;
    const flaky = fixtureSource({
      getWorks: async () => {
        attempts += 1;
        if (attempts === 1) throw new Error('network');
        return KHASSIDA_WORKS;
      },
    });

    const fixture = await createPage('khassidas', flaky);
    await settle(fixture);

    const component = fixture.componentInstance;
    const compiled = fixture.nativeElement as HTMLElement;

    expect(component.errorMessage).toBe('Impossible de charger cette bibliothèque pour le moment.');
    expect(compiled.querySelector('[data-testid="library-error"]')).not.toBeNull();
    expect(compiled.querySelector('[data-testid="works-empty"]')).toBeNull();

    component.retryLoad();
    expect(component.isLoading).toBe(true);

    await settle(fixture);

    expect(component.errorMessage).toBeNull();
    expect(component.isLoading).toBe(false);
    expect(component.works).toHaveLength(KHASSIDA_WORKS.length);
    expect(compiled.querySelector('[data-testid="library-error"]')).toBeNull();
    expect(compiled.querySelectorAll('[data-testid="work-card"]').length).toBe(
      KHASSIDA_WORKS.length,
    );
  });
});
