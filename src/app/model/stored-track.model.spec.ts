import { AudioRecording } from './audio-recording.model';
import { AudioTrack, audioTrackKey } from './audio-track.model';
import { StoredTrack } from './stored-track.model';
import { Work } from './work.model';

const work: Work = {
  id: 'work-1',
  library: 'khassidas',
  titre: 'Une œuvre',
  auteur: 'Cheikh Ahmadou Bamba',
  categorie: 'Wolof',
};

function toStoredTrack(recording: AudioRecording): StoredTrack {
  const track: AudioTrack = {
    id: recording.id,
    library: recording.library,
    workId: recording.workId,
    audioUrl: recording.audioUrl,
    titre: work.titre,
    interprete: recording.recitant,
    imageUrl: recording.imageUrl,
  };

  return {
    track,
    display: {
      author: work.auteur,
      duration: recording.duree,
      category: work.categorie,
      recordingLabel: recording.libelle,
    },
  };
}

const firstRecording: AudioRecording = {
  id: 'rec-001',
  library: 'khassidas',
  workId: work.id,
  audioUrl: 'https://example.com/rec-001.mp3',
  recitant: 'Recitant A',
  duree: '10:00',
};

const secondRecording: AudioRecording = {
  id: 'rec-002',
  library: 'khassidas',
  workId: work.id,
  audioUrl: 'https://example.com/rec-002.mp3',
  recitant: 'Recitant B',
  duree: '11:00',
};

describe('AudioRecording identity', () => {
  it('should keep two recordings of the same work distinct', () => {
    const first = toStoredTrack(firstRecording);
    const second = toStoredTrack(secondRecording);

    expect(first.track.workId).toBe(second.track.workId);
    expect(audioTrackKey(first.track)).not.toBe(audioTrackKey(second.track));
    expect(audioTrackKey(first.track)).toBe('khassidas:rec-001');
    expect(audioTrackKey(second.track)).toBe('khassidas:rec-002');
  });

  it('should keep two recordings of the same work distinct even with the same URL', () => {
    const first = toStoredTrack(firstRecording);
    const second = toStoredTrack({
      ...secondRecording,
      audioUrl: firstRecording.audioUrl,
    });

    expect(first.track.audioUrl).toBe(second.track.audioUrl);
    expect(audioTrackKey(first.track)).not.toBe(audioTrackKey(second.track));
  });

  it('should keep the reciter and the author separate', () => {
    const stored = toStoredTrack(secondRecording);

    expect(stored.track.interprete).toBe('Recitant B');
    expect(stored.display?.author).toBe('Cheikh Ahmadou Bamba');
    expect(stored.track.interprete).not.toBe(stored.display?.author);
  });
});

describe('cross-library identity', () => {
  it('should keep the same id in two libraries distinct', () => {
    const khassida = toStoredTrack({
      ...firstRecording,
      library: 'khassidas',
      id: 'shared-id',
    });
    const taissir = toStoredTrack({
      ...firstRecording,
      library: 'taissir',
      id: 'shared-id',
    });

    expect(khassida.track.id).toBe(taissir.track.id);
    expect(audioTrackKey(khassida.track)).toBe('khassidas:shared-id');
    expect(audioTrackKey(taissir.track)).toBe('taissir:shared-id');
    expect(audioTrackKey(khassida.track)).not.toBe(audioTrackKey(taissir.track));
  });
});
