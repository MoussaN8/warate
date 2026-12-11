import { Injectable, signal } from '@angular/core';

/**
 * État d'ouverture du lecteur développé (panneau plein écran).
 *
 * Le MiniPlayer expose un bouton pour ouvrir ce lecteur ; le panneau
 * lui-même peut le réduire via son bouton de repli.
 */
@Injectable({
  providedIn: 'root',
})
export class FullAudioPlayerService {
  private readonly open = signal(false);

  /** Vrai lorsque le lecteur développé est ouvert. */
  readonly isOpen = this.open.asReadonly();

  openPlayer(): void {
    this.open.set(true);
  }

  closePlayer(): void {
    this.open.set(false);
  }
}
