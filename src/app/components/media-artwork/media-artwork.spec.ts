import { ComponentFixture, TestBed } from '@angular/core/testing';

import { MediaArtwork } from './media-artwork';

describe('MediaArtwork', () => {
  let fixture: ComponentFixture<MediaArtwork>;
  let element: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MediaArtwork],
    }).compileComponents();

    fixture = TestBed.createComponent(MediaArtwork);
    element = fixture.nativeElement as HTMLElement;
  });

  it('affiche une icône de repli quand aucune image n’est fournie', () => {
    fixture.componentRef.setInput('icon', 'pi-book');
    fixture.detectChanges();

    expect(element.querySelector('img')).toBeNull();
    expect(element.querySelector('i.pi-book')).not.toBeNull();
  });

  it('affiche l’image principale quand elle est fournie', () => {
    fixture.componentRef.setInput('src', 'https://example.com/cover.jpg');
    fixture.componentRef.setInput('alt', 'Une œuvre');
    fixture.detectChanges();

    const image = element.querySelector('img');

    expect(image).not.toBeNull();
    expect(image?.getAttribute('src')).toBe('https://example.com/cover.jpg');
    expect(image?.getAttribute('alt')).toBe('Une œuvre');
  });

  it('retire l’image cassée et conserve le repli visuel', () => {
    fixture.componentRef.setInput('src', 'https://example.invalid/cover.jpg');
    fixture.componentRef.setInput('icon', 'pi-user');
    fixture.detectChanges();

    element.querySelector('img')?.dispatchEvent(new Event('error'));
    fixture.detectChanges();

    expect(element.querySelector('img')).toBeNull();
    expect(element.querySelector('i.pi-user')).not.toBeNull();
  });

  it('bascule vers l’image de secours avant le repli visuel', () => {
    fixture.componentRef.setInput('src', 'https://example.invalid/cover.jpg');
    fixture.componentRef.setInput('fallbackSrc', '/logo2.jpg');
    fixture.detectChanges();

    element.querySelector('img')?.dispatchEvent(new Event('error'));
    fixture.detectChanges();

    expect(element.querySelector('img')?.getAttribute('src')).toBe('/logo2.jpg');
  });

  it('retire aussi l’image de secours si elle échoue', () => {
    fixture.componentRef.setInput('src', 'https://example.invalid/cover.jpg');
    fixture.componentRef.setInput('fallbackSrc', '/logo2.jpg');
    fixture.detectChanges();

    element.querySelector('img')?.dispatchEvent(new Event('error'));
    fixture.detectChanges();

    element.querySelector('img')?.dispatchEvent(new Event('error'));
    fixture.detectChanges();

    expect(element.querySelector('img')).toBeNull();
    expect(element.querySelector('i.pi')).not.toBeNull();
  });
});
