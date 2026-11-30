import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { Favoris } from './favoris';

describe('Favoris', () => {
  let component: Favoris;
  let fixture: ComponentFixture<Favoris>;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [Favoris],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(Favoris);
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

  it('should display the empty state when there is no favorite', () => {
    const compiled = fixture.nativeElement as HTMLElement;

    expect(compiled.textContent).toContain('Aucun favori pour le moment');
  });
});
