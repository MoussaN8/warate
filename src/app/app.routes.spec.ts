import { routes } from './app.routes';
import { Favoris } from './favoris/favoris';
import { Home } from './home/home';
import { HorsLigne } from './hors-ligne/hors-ligne';
import { LibraryAuthor } from './library-author/library-author';
import { LibraryHome } from './library-home/library-home';
import { LibraryRecitant } from './library-recitant/library-recitant';
import { LibraryWorkDetail } from './library-work-detail/library-work-detail';
import { PrecheOustaz } from './preche-oustaz/preche-oustaz';

function routeFor(path: string) {
  return routes.find((route) => route.path === path);
}

describe('app routes', () => {
  it('should expose the Khassidas and Taissir routes with their configuration', () => {
    expect(routeFor('khassidas')).toMatchObject({
      component: LibraryHome,
      data: { library: 'khassidas' },
    });
    expect(routeFor('taissir')).toMatchObject({
      component: LibraryHome,
      data: { library: 'taissir' },
    });
  });

  it('should expose the work detail routes with their library configuration', () => {
    expect(routeFor('khassidas/oeuvre/:workId')).toMatchObject({
      component: LibraryWorkDetail,
      data: { library: 'khassidas' },
    });
    expect(routeFor('taissir/oeuvre/:workId')).toMatchObject({
      component: LibraryWorkDetail,
      data: { library: 'taissir' },
    });
  });

  it('should expose the author discovery routes with their library configuration', () => {
    expect(routeFor('khassidas/auteur/:authorName')).toMatchObject({
      component: LibraryAuthor,
      data: { library: 'khassidas' },
    });
    expect(routeFor('taissir/auteur/:authorName')).toMatchObject({
      component: LibraryAuthor,
      data: { library: 'taissir' },
    });
  });

  it('should expose the recitant discovery routes with their library configuration', () => {
    expect(routeFor('khassidas/recitant/:recitantId')).toMatchObject({
      component: LibraryRecitant,
      data: { library: 'khassidas' },
    });
    expect(routeFor('taissir/recitant/:recitantId')).toMatchObject({
      component: LibraryRecitant,
      data: { library: 'taissir' },
    });
  });

  it('should expose the oustaz podcast page route', () => {
    expect(routeFor('preches/oustaz/:oustazName')).toMatchObject({
      component: PrecheOustaz,
    });
  });

  it('should keep the existing Prêches destinations', () => {
    expect(routeFor('Accueil')?.component).toBe(Home);
    expect(routeFor('Favoris')?.component).toBe(Favoris);
    expect(routeFor('Hors-ligne')?.component).toBe(HorsLigne);
  });

  it('should keep the default redirect and the fallback', () => {
    expect(routeFor('')?.redirectTo).toBe('Accueil');
    expect(routeFor('')?.pathMatch).toBe('full');
    expect(routeFor('**')?.component).toBe(Home);
  });

  it('should resolve both library routes before the wildcard', () => {
    const wildcardIndex = routes.findIndex((route) => route.path === '**');
    const khassidasIndex = routes.findIndex((route) => route.path === 'khassidas');
    const taissirIndex = routes.findIndex((route) => route.path === 'taissir');

    expect(khassidasIndex).toBeGreaterThanOrEqual(0);
    expect(taissirIndex).toBeGreaterThanOrEqual(0);
    expect(khassidasIndex).toBeLessThan(wildcardIndex);
    expect(taissirIndex).toBeLessThan(wildcardIndex);
  });
});
