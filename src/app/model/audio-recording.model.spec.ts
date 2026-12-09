import { AudioRecording } from './audio-recording.model';
import { AudioTrack, audioTrackKey } from './audio-track.model';
import { Recitant } from './recitant.model';
import { StoredTrack } from './stored-track.model';
import { Work } from './work.model';

type Assert<T extends true> = T;

/** Une récitation porte toujours une œuvre et un récitant. */
type RecordingHasWorkId = Assert<'workId' extends keyof AudioRecording ? true : false>;
type RecordingHasRecitantId = Assert<'recitantId' extends keyof AudioRecording ? true : false>;

/** La bibliothèque d'une récitation ne peut jamais être Prêches. */
type PrechesIsNotRecordingLibrary = Assert<
  'preches' extends AudioRecording['library'] ? false : true
>;

const work: Work = {
  id: 'work-1',
  library: 'khassidas',
  titre: 'Le poème du matin',
  auteur: 'Cheikh Ahmadou Bamba',
  categorie: 'Wolof',
};

const individual: Recitant = {
  id: 'recitant-1',
  nom: 'Récitant Individuel',
  type: 'individual',
};

const group: Recitant = {
  id: 'recitant-group-1',
  nom: 'Groupe X',
  type: 'group',
};

const firstRecording: AudioRecording = {
  id: 'rec-1',
  library: 'khassidas',
  workId: work.id,
  audioUrl: 'https://example.com/rec-1.mp3',
  recitantId: individual.id,
};

const secondRecording: AudioRecording = {
  id: 'rec-2',
  library: 'khassidas',
  workId: work.id,
  audioUrl: 'https://example.com/rec-2.mp3',
  recitantId: group.id,
  duree: '12:30',
  imageUrl: 'https://example.com/rec-2.jpg',
  libelle: 'Version groupe',
};

function toAudioTrack(recording: AudioRecording, work: Work, recitant: Recitant): AudioTrack {
  return {
    id: recording.id,
    library: recording.library,
    workId: recording.workId,
    audioUrl: recording.audioUrl,
    titre: work.titre,
    interprete: recitant.nom,
    imageUrl: recording.imageUrl,
  };
}

function toStoredTrack(recording: AudioRecording, work: Work, recitant: Recitant): StoredTrack {
  return {
    track: toAudioTrack(recording, work, recitant),
    display: {
      author: work.auteur,
      duration: recording.duree,
      category: work.categorie,
      recordingLabel: recording.libelle,
    },
  };
}

describe('AudioRecording contract', () => {
  it('should let several recordings reference the same work', () => {
    expect(firstRecording.workId).toBe(work.id);
    expect(secondRecording.workId).toBe(work.id);
    expect(firstRecording.workId).toBe(secondRecording.workId);
  });

  it('should associate a recording with an individual or a group', () => {
    expect(firstRecording.recitantId).toBe(individual.id);
    expect(secondRecording.recitantId).toBe(group.id);
    expect(individual.type).toBe('individual');
    expect(group.type).toBe('group');
  });

  it('should keep recordings of the same work distinct by their own id', () => {
    const first = toAudioTrack(firstRecording, work, individual);
    const second = toAudioTrack(secondRecording, work, group);

    expect(audioTrackKey(first)).toBe('khassidas:rec-1');
    expect(audioTrackKey(second)).toBe('khassidas:rec-2');
    expect(audioTrackKey(first)).not.toBe(audioTrackKey(second));
  });

  it('should remain compatible with AudioTrack and StoredTrack', () => {
    const stored = toStoredTrack(secondRecording, work, group);

    expect(stored.track.id).toBe(secondRecording.id);
    expect(stored.track.library).toBe('khassidas');
    expect(stored.track.workId).toBe(work.id);
    expect(stored.track.audioUrl).toBe(secondRecording.audioUrl);
    expect(stored.track.titre).toBe(work.titre);
    expect(stored.track.interprete).toBe(group.nom);
    expect(stored.track.imageUrl).toBe(secondRecording.imageUrl);
    expect(stored.display).toEqual({
      author: work.auteur,
      duration: '12:30',
      category: work.categorie,
      recordingLabel: 'Version groupe',
    });
  });

  it('should never conflate the author of the work with the reciter', () => {
    const stored = toStoredTrack(firstRecording, work, individual);

    expect(stored.track.interprete).toBe(individual.nom);
    expect(stored.display?.author).toBe(work.auteur);
    expect(stored.track.interprete).not.toBe(stored.display?.author);
  });

  it('should keep the same recording id distinct across libraries', () => {
    const khassida = toAudioTrack(firstRecording, work, individual);
    const taissir = toAudioTrack({ ...firstRecording, library: 'taissir' }, work, individual);

    expect(khassida.id).toBe(taissir.id);
    expect(audioTrackKey(khassida)).toBe('khassidas:rec-1');
    expect(audioTrackKey(taissir)).toBe('taissir:rec-1');
    expect(audioTrackKey(khassida)).not.toBe(audioTrackKey(taissir));
  });

  it('should allow a minimal recording without optional display fields', () => {
    expect(firstRecording.duree).toBeUndefined();
    expect(firstRecording.imageUrl).toBeUndefined();
    expect(firstRecording.libelle).toBeUndefined();
  });

  it('should enforce required references at the type level', () => {
    const hasWorkId: RecordingHasWorkId = true;
    const hasRecitantId: RecordingHasRecitantId = true;
    const prechesIsNotRecordingLibrary: PrechesIsNotRecordingLibrary = true;

    expect(hasWorkId).toBe(true);
    expect(hasRecitantId).toBe(true);
    expect(prechesIsNotRecordingLibrary).toBe(true);
  });
});
