import { ComponentFixture, TestBed } from '@angular/core/testing';

import { MiniPlayerComponent } from './mini-player';

describe('MiniPlayerComponent', () => {
  let component: MiniPlayerComponent;
  let fixture: ComponentFixture<MiniPlayerComponent>;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [MiniPlayerComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(MiniPlayerComponent);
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

  it('should not render the player when no preche is selected', () => {
    const compiled = fixture.nativeElement as HTMLElement;

    expect(compiled.textContent?.trim()).toBe('');
  });

  it('should format durations', () => {
    expect(component.formatTime(0)).toBe('0:00');
    expect(component.formatTime(65)).toBe('1:05');
    expect(component.formatTime(Number.NaN)).toBe('0:00');
  });
});
