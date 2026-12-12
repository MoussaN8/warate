import { ApplicationConfig, isDevMode, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter } from '@angular/router';
import { providePrimeNG } from 'primeng/config';
import { routes } from './app.routes';
import { PrecheService } from './services/preche';
import { PRECHE_SOURCE } from './services/preche-source';
import { environment } from '../environments/environment';
import { provideFirebaseApp, initializeApp, getApp } from '@angular/fire/app';
import {
  provideFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from '@angular/fire/firestore';
import Aura from '@primeng/themes/aura';
import { provideServiceWorker } from '@angular/service-worker';
import { LIBRARY_DATA_SOURCE } from './library/library-data-source.token';
import { FirebaseLibraryDataSource } from './library/firebase-library-data-source';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    { provide: PRECHE_SOURCE, useExisting: PrecheService },
    { provide: LIBRARY_DATA_SOURCE, useExisting: FirebaseLibraryDataSource },
    provideRouter(routes),
    providePrimeNG({
      theme: {
        preset: Aura,
        options: {
          darkModeSelector: '.my-app-dark', // Ou '.dark'
        },
      },
    }),
    provideFirebaseApp(() => initializeApp(environment.firebase)),
    // Remplacement de getFirestore() par initializeFirestore avec cache IndexedDB
    provideFirestore(() =>
      initializeFirestore(getApp(), {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      }),
    ),
    // Ajouter la configuration du Service Worker
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
  ],
};
