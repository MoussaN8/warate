import { Component, inject, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { AudioPlayerComponent } from './components/audio-player/audio-player';
import { MiniPlayerComponent } from './components/mini-player/mini-player';
import { RecentlyPlayedService } from './services/recently-played.service';
import { StorageSyncService } from './services/storage-sync.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, MiniPlayerComponent, AudioPlayerComponent],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly title = signal('warate');

  constructor() {
    // Instancie l'unique écouteur de synchronisation inter-onglets.
    inject(StorageSyncService);

    // Instancie l'historique global : il doit enregistrer les écoutes même
    // lorsque l'utilisateur quitte immédiatement la page d'accueil.
    inject(RecentlyPlayedService);
  }
}
