import { Recitant } from '../../model/recitant.model';

/**
 * Récitants de démonstration partagés par Khassidas et Taissir.
 *
 * Toutes les URL pointent vers le domaine réservé `.invalid` : aucun fichier
 * réel n'existe et rien n'est envoyé sur Cloudflare. Les identifiants sont
 * stables et servent de référence aux récitations fictives.
 */
export const RECITANT_AHMADOU_ID = 'recitant-ahmadou-ndiaye';
export const RECITANT_FATOU_ID = 'recitant-fatou-sow';
export const RECITANT_MOUSSA_ID = 'recitant-moussa-diop';
export const RECITANT_GROUPE_DAHIRA_ID = 'recitant-groupe-dahira';
export const RECITANT_GROUPE_KHASSIDA_ID = 'recitant-groupe-khassida';

const DEMO_IMAGE_BASE = 'https://demo.warate.invalid/recitants';

export const DEMO_RECITANTS: readonly Recitant[] = [
  {
    id: RECITANT_AHMADOU_ID,
    nom: 'Ahmadou Ndiaye',
    type: 'individual',
    imageUrl: `${DEMO_IMAGE_BASE}/ahmadou-ndiaye.jpg`,
  },
  {
    id: RECITANT_FATOU_ID,
    nom: 'Fatou Sow',
    type: 'individual',
  },
  {
    id: RECITANT_MOUSSA_ID,
    nom: 'Moussa Diop',
    type: 'individual',
    imageUrl: `${DEMO_IMAGE_BASE}/moussa-diop.jpg`,
  },
  {
    id: RECITANT_GROUPE_DAHIRA_ID,
    nom: 'Dahira des étudiants',
    type: 'group',
    imageUrl: `${DEMO_IMAGE_BASE}/dahira-etudiants.jpg`,
  },
  {
    id: RECITANT_GROUPE_KHASSIDA_ID,
    nom: 'Groupe Khassida',
    type: 'group',
  },
];
