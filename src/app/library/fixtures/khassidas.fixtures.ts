import { AudioRecording } from '../../model/audio-recording.model';
import { Work } from '../../model/work.model';
import {
  RECITANT_AHMADOU_ID,
  RECITANT_FATOU_ID,
  RECITANT_GROUPE_DAHIRA_ID,
  RECITANT_GROUPE_KHASSIDA_ID,
} from './recitants.fixtures';

/**
 * Fixtures de démonstration Khassidas.
 *
 * Les URL utilisent le domaine réservé `.invalid` : aucun audio ni aucune
 * image réelle n'existe. Ces données ne sont reliées ni à Firestore ni à
 * Cloudflare.
 */
const MEDIA_BASE = 'https://demo.warate.invalid/khassidas';

export const KHASSIDA_WORK_MATIN_ID = 'khassida-work-matin';
export const KHASSIDA_WORK_SOIR_ID = 'khassida-work-soir';
export const KHASSIDA_WORK_FOI_ID = 'khassida-work-foi';
export const KHASSIDA_WORK_SAGESSE_ID = 'khassida-work-sagesse';
export const KHASSIDA_WORK_SANS_RECITATION_ID = 'khassida-work-sans-recitation';

export const KHASSIDA_AUTHOR_BAMBA = 'Cheikh Ahmadou Bamba';
export const KHASSIDA_AUTHOR_MALICK_SY = 'El Hadji Malick Sy';

export const KHASSIDA_WORKS: readonly Work[] = [
  {
    id: KHASSIDA_WORK_MATIN_ID,
    library: 'khassidas',
    titre: 'Le poème du matin',
    auteur: KHASSIDA_AUTHOR_BAMBA,
    categorie: 'Panégyrique',
    imageUrl: `${MEDIA_BASE}/images/poeme-du-matin.jpg`,
  },
  {
    id: KHASSIDA_WORK_SOIR_ID,
    library: 'khassidas',
    titre: 'Les invocations du soir',
    auteur: KHASSIDA_AUTHOR_BAMBA,
    categorie: 'Invocation',
    imageUrl: `${MEDIA_BASE}/images/invocations-du-soir.jpg`,
  },
  {
    id: KHASSIDA_WORK_FOI_ID,
    library: 'khassidas',
    titre: 'Le poème de la foi',
    auteur: KHASSIDA_AUTHOR_MALICK_SY,
    categorie: 'Panégyrique',
  },
  {
    id: KHASSIDA_WORK_SAGESSE_ID,
    library: 'khassidas',
    titre: 'Souvenirs et sagesse',
    auteur: KHASSIDA_AUTHOR_MALICK_SY,
    categorie: 'Sagesse',
    imageUrl: `${MEDIA_BASE}/images/souvenirs-et-sagesse.jpg`,
  },
  {
    id: KHASSIDA_WORK_SANS_RECITATION_ID,
    library: 'khassidas',
    titre: 'Chant en attente de récitation',
    auteur: KHASSIDA_AUTHOR_MALICK_SY,
    categorie: 'Enseignement',
  },
];

export const KHASSIDA_RECORDINGS: readonly AudioRecording[] = [
  {
    id: 'khassida-rec-matin-studio',
    library: 'khassidas',
    workId: KHASSIDA_WORK_MATIN_ID,
    audioUrl: `${MEDIA_BASE}/audio/poeme-du-matin-studio.mp3`,
    recitantId: RECITANT_AHMADOU_ID,
    duree: '08:45',
    imageUrl: `${MEDIA_BASE}/images/poeme-du-matin-studio.jpg`,
    libelle: 'Version studio',
  },
  {
    id: 'khassida-rec-matin-chorale',
    library: 'khassidas',
    workId: KHASSIDA_WORK_MATIN_ID,
    audioUrl: `${MEDIA_BASE}/audio/poeme-du-matin-chorale.mp3`,
    recitantId: RECITANT_GROUPE_DAHIRA_ID,
    duree: '09:10',
    libelle: 'Version chorale',
  },
  {
    id: 'khassida-rec-soir',
    library: 'khassidas',
    workId: KHASSIDA_WORK_SOIR_ID,
    audioUrl: `${MEDIA_BASE}/audio/invocations-du-soir.mp3`,
    recitantId: RECITANT_AHMADOU_ID,
    duree: '06:30',
  },
  {
    id: 'khassida-rec-foi',
    library: 'khassidas',
    workId: KHASSIDA_WORK_FOI_ID,
    audioUrl: `${MEDIA_BASE}/audio/poeme-de-la-foi.mp3`,
    recitantId: RECITANT_GROUPE_KHASSIDA_ID,
    duree: '12:00',
  },
  {
    id: 'khassida-rec-sagesse',
    library: 'khassidas',
    workId: KHASSIDA_WORK_SAGESSE_ID,
    audioUrl: `${MEDIA_BASE}/audio/souvenirs-et-sagesse.mp3`,
    recitantId: RECITANT_FATOU_ID,
    duree: '07:15',
  },
];
