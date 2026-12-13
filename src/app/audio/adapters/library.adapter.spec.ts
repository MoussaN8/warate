import { buildLibraryTrack, libraryFromCategory } from './library.adapter';
import { LibraryAudioRecord } from '../../model/library-audio.model';

const record: LibraryAudioRecord = {
  id: 'doc-1',
  audioUrl: 'https://cdn.example.com/a.mp3',
  category: 'khassida',
  cover: 'https://cdn.example.com/a.jpg',
  duree: '11:28',
  recitant: 'Hizbou Tarkhiya',
  titre: 'Hudaa Ilaahi',
};

describe('library.adapter (LibraryAudio)', () => {
  it('maps a LibraryAudioRecord to AudioTrack + display', () => {
    const result = buildLibraryTrack(record);
    expect(result.status).toBe('adapted');
    if (result.status !== 'adapted') return;
    expect(result.projection.track).toEqual({
      id: 'doc-1',
      library: 'khassidas',
      workId: 'khassidas-hudaa-ilaahi',
      audioUrl: record.audioUrl,
      titre: record.titre,
      interprete: record.recitant,
      imageUrl: record.cover,
    });
    expect(result.projection.display.category).toBe('Khassida');
    expect(result.projection.display.duration).toBe('11:28');
  });

  it('maps taissir category', () => {
    expect(libraryFromCategory('taissir')).toBe('taissir');
    expect(libraryFromCategory('khassida')).toBe('khassidas');
  });

  it('rejects invalid record', () => {
    const result = buildLibraryTrack({ ...record, audioUrl: '' } as any);
    expect(result.status).toBe('rejected');
  });
});
