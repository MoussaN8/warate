/**
 * Liens de contact affichés dans le pied de page commun.
 *
 * Point unique de mise à jour des liens affichés par la section de contact.
 * Tant qu'une URL vaut `null`, la pastille du réseau reste visible mais
 * inactive : aucun lien fictif n'est présenté aux utilisateurs.
 */
export interface ContactLink {
  /** Identifiant stable, utilisé comme clé de rendu. */
  readonly key: 'instagram' | 'x' | 'whatsapp';
  /** Libellé affiché. */
  readonly label: string;
  /** Icône PrimeIcons. */
  readonly icon: string;
  /** URL réelle, ou `null` tant que le compte n'est pas confirmé. */
  readonly url: string | null;
  /** Libellé accessible du lien. */
  readonly ariaLabel: string;
}

export const CONTACT_LINKS: readonly ContactLink[] = [
  {
    key: 'instagram',
    label: 'Instagram',
    icon: 'pi-instagram',
    url: 'https://www.instagram.com/ndiayemoussa10/',
    ariaLabel: 'Profil Instagram',
  },
  {
    key: 'x',
    label: 'X',
    icon: 'pi-twitter',
    url: 'https://x.com/moussa_n8',
    ariaLabel: 'Profil X (Twitter)',
  },
  {
    key: 'whatsapp',
    label: 'WhatsApp',
    icon: 'pi-whatsapp',
    url: 'https://wa.me/221767940477',
    ariaLabel: 'Discuter sur WhatsApp',
  },
];
