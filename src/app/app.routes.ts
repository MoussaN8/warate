import { Routes } from '@angular/router';

import { Favoris } from './favoris/favoris';
import { Home } from './home/home';
import { HorsLigne } from './hors-ligne/hors-ligne';
import { LibraryAuthor } from './library-author/library-author';
import { LibraryHome } from './library-home/library-home';
import { LibraryRecitant } from './library-recitant/library-recitant';
import { LibraryWorkDetail } from './library-work-detail/library-work-detail';
import { PrecheOustaz } from './preche-oustaz/preche-oustaz';

export const routes: Routes = [
  { path: 'Accueil', component: Home },
  { path: 'khassidas', component: LibraryHome, data: { library: 'khassidas' } },
  { path: 'taissir', component: LibraryHome, data: { library: 'taissir' } },
  {
    path: 'khassidas/oeuvre/:workId',
    component: LibraryWorkDetail,
    data: { library: 'khassidas' },
  },
  { path: 'taissir/oeuvre/:workId', component: LibraryWorkDetail, data: { library: 'taissir' } },
  {
    path: 'khassidas/auteur/:authorName',
    component: LibraryAuthor,
    data: { library: 'khassidas' },
  },
  { path: 'taissir/auteur/:authorName', component: LibraryAuthor, data: { library: 'taissir' } },
  {
    path: 'khassidas/recitant/:recitantId',
    component: LibraryRecitant,
    data: { library: 'khassidas' },
  },
  {
    path: 'taissir/recitant/:recitantId',
    component: LibraryRecitant,
    data: { library: 'taissir' },
  },
  { path: 'preches/oustaz/:oustazName', component: PrecheOustaz },
  { path: 'Favoris', component: Favoris },
  { path: 'Hors-ligne', component: HorsLigne },
  { path: '', redirectTo: 'Accueil', pathMatch: 'full' }, // redirection vers la page d'accueil
  { path: '**', component: Home },
];
