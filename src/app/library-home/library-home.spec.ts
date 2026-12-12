import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, ActivatedRoute, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';

import { LibraryHome } from './library-home';
import { LibraryCatalogService } from '../services/library-catalog.service';

class FakeCatalog {
  getWorks = vi.fn(async () => [
    {
      id: 'khassidas-titre-a',
      library: 'khassidas',
      titre: 'Titre A',
      categorie: 'Khassida',
      imageUrl: 'c.jpg',
    },
  ]);
  getRecitants = vi.fn(async () => [{ id: 'recitant-r1', nom: 'R1' }]);
}

describe('LibraryHome', () => {
  let fixture: ComponentFixture<LibraryHome>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LibraryHome],
      providers: [
        provideRouter([]),
        { provide: LibraryCatalogService, useClass: FakeCatalog },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { data: { library: 'khassidas' }, paramMap: convertToParamMap({}) },
            data: of({ library: 'khassidas' }),
            paramMap: of(convertToParamMap({})),
          },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(LibraryHome);
    fixture.detectChanges();
    await fixture.whenStable();
  });

  it('creates and loads works/recitants', () => {
    expect(fixture.componentInstance).toBeTruthy();
    expect(fixture.componentInstance.works.length).toBe(1);
    expect(fixture.componentInstance.recitants.length).toBe(1);
  });
});
