import { ComponentFixture, TestBed } from '@angular/core/testing';

import { CONTACT_LINKS, ContactLink } from '../contact/contact-links.config';
import { ContactSection } from './contact-section';

function withUrls(urls: Readonly<Record<ContactLink['key'], string | null>>): ContactLink[] {
  return CONTACT_LINKS.map((link) => ({ ...link, url: urls[link.key] }));
}

describe('ContactSection', () => {
  let fixture: ComponentFixture<ContactSection>;
  let element: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ContactSection],
    }).compileComponents();

    fixture = TestBed.createComponent(ContactSection);
    element = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
  });

  it('affiche le titre et la description', () => {
    expect(element.querySelector('h2')?.textContent).toContain('Restons en contact');
    expect(element.textContent).toContain(
      "Une suggestion, une question ou simplement envie d'échanger ? Retrouvez-moi sur mes réseaux.",
    );
  });

  it('rend les trois liens externes sécurisés de la configuration', () => {
    const links = Array.from(element.querySelectorAll('a'));

    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      'https://www.instagram.com/ndiayemoussa10/',
      'https://x.com/moussa_n8',
      'https://wa.me/221767940477',
    ]);
    for (const link of links) {
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    }
    expect(element.querySelectorAll('a .pi-instagram, a .pi-twitter, a .pi-whatsapp')).toHaveLength(
      3,
    );
    expect(element.querySelector('[data-testid="contact-hint"]')).toBeNull();
    expect(element.querySelectorAll('[data-testid^="contact-placeholder-"]')).toHaveLength(0);
  });

  it('garde les pastilles inactives quand les URLs sont absentes', () => {
    fixture.componentRef.setInput('links', withUrls({ instagram: null, x: null, whatsapp: null }));
    fixture.detectChanges();

    expect(element.querySelectorAll('[data-testid^="contact-placeholder-"]')).toHaveLength(3);
    expect(element.querySelectorAll('a')).toHaveLength(0);
    expect(element.querySelectorAll('.pi-instagram, .pi-twitter, .pi-whatsapp')).toHaveLength(3);
    expect(element.querySelector('[data-testid="contact-hint"]')).not.toBeNull();
  });

  it('n’active que les réseaux réellement configurés', () => {
    fixture.componentRef.setInput(
      'links',
      withUrls({
        instagram: 'https://instagram.com/exemple',
        x: null,
        whatsapp: null,
      }),
    );
    fixture.detectChanges();

    expect(element.querySelectorAll('a')).toHaveLength(1);
    expect(element.querySelectorAll('[data-testid^="contact-placeholder-"]').length).toBe(2);
    expect(element.querySelector('[data-testid="contact-hint"]')).toBeNull();
  });
});
