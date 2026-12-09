import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { BottomNavComponent } from './bottom-nav';

describe('BottomNavComponent', () => {
  let component: BottomNavComponent;
  let fixture: ComponentFixture<BottomNavComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [BottomNavComponent],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(BottomNavComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should render the five navigation entries', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    const links = Array.from(compiled.querySelectorAll('nav a'));

    expect(links.map((link) => link.textContent?.trim())).toEqual([
      'Accueil',
      'Khassidas',
      'Taissir',
      'Favoris',
      'Hors-ligne',
    ]);
  });

  it('should link to both libraries and keep the existing destinations', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    const hrefs = Array.from(compiled.querySelectorAll('nav a')).map((link) =>
      link.getAttribute('href'),
    );

    expect(hrefs).toEqual(['/Accueil', '/khassidas', '/taissir', '/Favoris', '/Hors-ligne']);
  });

  it('should update the active tab', () => {
    component.setTab('favoris');

    expect(component.activeTab).toBe('favoris');
  });
});
