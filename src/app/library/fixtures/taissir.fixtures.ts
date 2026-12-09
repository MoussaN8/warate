import { AudioRecording } from '../../model/audio-recording.model';
import { Work } from '../../model/work.model';
import {
  RECITANT_FATOU_ID,
  RECITANT_GROUPE_DAHIRA_ID,
  RECITANT_MOUSSA_ID,
} from './recitants.fixtures';

/**
 * Fixtures de démonstration Taissir.
 *
 * Les URL utilisent le domaine réservé `.invalid` : aucun audio ni aucune
 * image réelle n'existe. Ces données ne sont reliées ni à Firestore ni à
 * Cloudflare.
 */
const MEDIA_BASE = 'https://demo.warate.invalid/taissir';

export const TAISSIR_WORK_FATIHA_ID = 'taissir-work-fatiha';
export const TAISSIR_WORK_BAQARA_ID = 'taissir-work-baqara';
export const TAISSIR_WORK_JUZ_AMMA_ID = 'taissir-work-juz-amma';
export const TAISSIR_WORK_SANS_RECITATION_ID = 'taissir-work-sans-recitation';

export const TAISSIR_AUTHOR_SY = 'Cheikh Abdoul Aziz Sy';
export const TAISSIR_AUTHOR_NIASSE = 'Cheikh Ibrahima Niasse';

export const TAISSIR_WORKS: readonly Work[] = [
  {
    id: TAISSIR_WORK_FATIHA_ID,
    library: 'taissir',
    titre: 'Tafsir de la sourate Al-Fatiha',
    auteur: TAISSIR_AUTHOR_SY,
    categorie: 'Tafsir',
    imageUrl: `${MEDIA_BASE}/images/tafsir-fatiha.jpg`,
  },
  {
    id: TAISSIR_WORK_BAQARA_ID,
    library: 'taissir',
    titre: 'Commentaire de la sourate Al-Baqara',
    auteur: TAISSIR_AUTHOR_SY,
    categorie: 'Tafsir',
  },
  {
    id: TAISSIR_WORK_JUZ_AMMA_ID,
    library: 'taissir',
    titre: "Récitation et explication du Juz'Amma",
    auteur: TAISSIR_AUTHOR_NIASSE,
    categorie: 'Tafsir',
    imageUrl: `${MEDIA_BASE}/images/juz-amma.jpg`,
  },
  {
    id: TAISSIR_WORK_SANS_RECITATION_ID,
    library: 'taissir',
    titre: 'Invocation en attente de récitation',
    auteur: TAISSIR_AUTHOR_NIASSE,
    categorie: 'Invocation',
  },
];

export const TAISSIR_RECORDINGS: readonly AudioRecording[] = [
  {
    id: 'taissir-rec-fatiha-1',
    library: 'taissir',
    workId: TAISSIR_WORK_FATIHA_ID,
    audioUrl: `${MEDIA_BASE}/audio/tafsir-fatiha-1.mp3`,
    recitantId: RECITANT_FATOU_ID,
    duree: '15:20',
    imageUrl: `${MEDIA_BASE}/images/tafsir-fatiha-1.jpg`,
    libelle: 'Version intégrale',
  },
  {
    id: 'taissir-rec-fatiha-2',
    library: 'taissir',
    workId: TAISSIR_WORK_FATIHA_ID,
    audioUrl: `${MEDIA_BASE}/audio/tafsir-fatiha-2.mp3`,
    recitantId: RECITANT_MOUSSA_ID,
    duree: '14:05',
    libelle: 'Version courte',
  },
  {
    id: 'taissir-rec-baqara',
    library: 'taissir',
    workId: TAISSIR_WORK_BAQARA_ID,
    audioUrl: `${MEDIA_BASE}/audio/tafsir-baqara.mp3`,
    recitantId: RECITANT_GROUPE_DAHIRA_ID,
    duree: '25:40',
  },
  {
    id: 'taissir-rec-juz-amma',
    library: 'taissir',
    workId: TAISSIR_WORK_JUZ_AMMA_ID,
    audioUrl: `${MEDIA_BASE}/audio/juz-amma.mp3`,
    recitantId: RECITANT_FATOU_ID,
    duree: '18:15',
  },
];
