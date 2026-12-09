import { Component, inject, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { MiniPlayerComponent } from './components/mini-player/mini-player';
import { StorageSyncService } from './services/storage-sync.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, MiniPlayerComponent],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly title = signal('warate');

  constructor() {
    // Instancie l'unique écouteur de synchronisation inter-onglets.
    inject(StorageSyncService);
  }
}
