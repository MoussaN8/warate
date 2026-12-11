import { NgClass } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';

/**
 * Pochette réutilisable avec repli visuel.
 *
 * Les fixtures des bibliothèques utilisent un domaine `.invalid` : une image
 * peut donc être déclarée mais rester introuvable. Ce composant évite les
 * images cassées sans jamais inventer de ressource : il tente l'image
 * principale, puis une image de secours explicite, puis une icône.
 */
@Component({
  selector: 'app-media-artwork',
  imports: [NgClass],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="relative h-full w-full bg-gradient-to-br from-[#26302c] via-[#1b201e] to-[#121514]">
      <!--
        Le repli est peint *sous* l'image : il est donc visible immédiatement,
        y compris pendant le chargement ou lorsqu'une image distante ne répond
        jamais. Aucun cadre vide ne peut apparaître.
      -->
      <div class="absolute inset-0 flex items-center justify-center" [ngClass]="iconToneClass()">
        <i class="pi" [ngClass]="icon()" aria-hidden="true"></i>
      </div>

      @if (resolvedSrc(); as source) {
        <img
          [src]="source"
          [alt]="alt()"
          class="absolute inset-0 h-full w-full object-cover"
          loading="lazy"
          (error)="onImageError()"
        />
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
      width: 100%;
      height: 100%;
      overflow: hidden;
    }
  `,
})
export class MediaArtwork {
  /** Image principale, facultative. */
  readonly src = input<string | undefined>(undefined);

  /** Texte alternatif de l'image. */
  readonly alt = input('');

  /** Icône PrimeIcons affichée lorsque l'image est absente ou cassée. */
  readonly icon = input('pi-image');

  /** Image de secours, par exemple le logo de l'application. */
  readonly fallbackSrc = input<string | undefined>(undefined);

  /** Couleur de l'icône de repli. */
  readonly iconToneClass = input('text-slate-500');

  private readonly primaryFailed = signal(false);
  private readonly fallbackFailed = signal(false);

  /** Source réellement affichable, ou `undefined` pour l'icône de repli. */
  protected readonly resolvedSrc = computed<string | undefined>(() => {
    const primary = this.src();

    if (!this.primaryFailed() && primary) {
      return primary;
    }

    const fallback = this.fallbackSrc();
    return !this.fallbackFailed() && fallback ? fallback : undefined;
  });

  protected onImageError(): void {
    const primary = this.src();
    const current = this.resolvedSrc();

    if (!this.primaryFailed() && current !== undefined && current === primary) {
      this.primaryFailed.set(true);
      return;
    }

    this.fallbackFailed.set(true);
  }
}
