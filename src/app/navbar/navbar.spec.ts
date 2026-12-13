import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { Navbar } from './navbar';

describe('Navbar', () => {
  let component: Navbar;
  let fixture: ComponentFixture<Navbar>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Navbar],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(Navbar);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should render the Warate title', () => {
    const compiled = fixture.nativeElement as HTMLElement;

    expect(compiled.querySelector('h1')?.textContent).toContain('Waraté');
  });

  it('should render the Warate logo image', () => {
    const logo = (fixture.nativeElement as HTMLElement).querySelector('img');

    expect(logo?.getAttribute('src')).toBe('/logo3-warate.png');
    expect(logo?.getAttribute('alt')).toBe('Waraté');
  });

  it('should expose the desktop navigation, including every library', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    const hrefs = Array.from(compiled.querySelectorAll('nav a')).map((link) =>
      link.getAttribute('href'),
    );

    expect(hrefs).toEqual([
      '/Accueil',
      '/preches',
      '/khassidas',
      '/taissir',
      '/Favoris',
      '/Hors-ligne',
    ]);
  });

  it('should not render a profile control (no authentication is available)', () => {
    const compiled = fixture.nativeElement as HTMLElement;

    expect(compiled.querySelector('button[aria-label="Profil"]')).toBeNull();
  });
});
