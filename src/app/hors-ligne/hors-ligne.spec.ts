import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { HorsLigne } from './hors-ligne';

describe('HorsLigne', () => {
  let component: HorsLigne;
  let fixture: ComponentFixture<HorsLigne>;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [HorsLigne],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(HorsLigne);
    component = fixture.componentInstance;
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

    expect(compiled.textContent).toContain('Aucun prêche téléchargé');
  });
});
