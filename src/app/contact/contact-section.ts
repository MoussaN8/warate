import { NgClass } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { CONTACT_LINKS, ContactLink } from '../contact/contact-links.config';

/**
 * Section de contact compacte, partagée par les principales pages.
 *
 * Les réseaux dont l'URL n'est pas encore renseignée restent visibles mais
 * inactifs, afin de ne jamais exposer de lien fictif.
 */
@Component({
  selector: 'app-contact-section',
  imports: [NgClass],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="mt-10 sm:mt-12" aria-labelledby="contact-title" data-testid="contact-section">
      <div class="rounded-2xl border border-white/10 bg-white/[0.02] px-5 py-5 sm:px-6 sm:py-6">
        <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
          <div class="min-w-0">
            <h2 id="contact-title" class="text-sm font-semibold text-[#f3f5f4] sm:text-base">
              Restons en contact
            </h2>
            <p class="mt-1.5 max-w-md text-[11px] leading-relaxed text-[#9aa7a3] sm:text-xs">
              Une suggestion, une question ou simplement envie d'échanger ? Retrouvez-moi sur mes
              réseaux.
            </p>
          </div>

          <ul class="flex flex-wrap items-center gap-2" aria-label="Réseaux sociaux">
            @for (link of links(); track link.key) {
              <li>
                @if (link.url) {
                  <a
                    [href]="link.url"
                    target="_blank"
                    rel="noopener noreferrer"
                    [attr.aria-label]="link.ariaLabel"
                    class="inline-flex items-center gap-2 rounded-full border border-[#45d6b5]/30 bg-[#45d6b5]/10 px-3.5 py-2 text-[11px] font-semibold text-[#45d6b5] transition hover:border-[#45d6b5]/60 hover:bg-[#45d6b5]/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#45d6b5]"
                    [attr.data-testid]="'contact-link-' + link.key"
                  >
                    <i class="pi" [ngClass]="link.icon" aria-hidden="true"></i>
                    <span>{{ link.label }}</span>
                  </a>
                } @else {
                  <span
                    aria-disabled="true"
                    [attr.aria-label]="link.ariaLabel + ' (bientôt disponible)'"
                    title="Bientôt disponible"
                    class="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.02] px-3.5 py-2 text-[11px] font-semibold text-[#7f8c88]"
                    [attr.data-testid]="'contact-placeholder-' + link.key"
                  >
                    <i class="pi" [ngClass]="link.icon" aria-hidden="true"></i>
                    <span>{{ link.label }}</span>
                  </span>
                }
              </li>
            }
          </ul>
        </div>

        @if (!hasActiveLink()) {
          <p class="mt-3 text-[10px] text-[#6f7f7a]" data-testid="contact-hint">
            Liens bientôt disponibles.
          </p>
        }
      </div>
    </section>
  `,
  styles: `
    :host {
      display: block;
    }
  `,
})
export class ContactSection {
  /** Réseaux affichés ; remplaçable pour les tests ou une autre page. */
  readonly links = input<readonly ContactLink[]>(CONTACT_LINKS);

  /** Vrai dès qu'au moins une URL réelle est configurée. */
  protected readonly hasActiveLink = computed(() => this.links().some((link) => link.url !== null));
}
