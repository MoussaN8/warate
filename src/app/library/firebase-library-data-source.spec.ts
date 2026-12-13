import { LIBRARY_COLLECTIONS, mapLibraryAudioDoc } from './firebase-library-data-source';
import { formatLibraryDuration, parseLibraryDurationSeconds } from './library-duration';

describe('firebase-library-data-source (LibraryAudio)', () => {
  it('reads each library from its own Firestore collection', () => {
    expect(LIBRARY_COLLECTIONS).toEqual({
      khassidas: 'khassida',
      taissir: 'taissir',
    });
  });

  it('formats and parses duration MM:SS,mmm', () => {
    expect(formatLibraryDuration('11:28,222')).toBe('11:28');
    expect(parseLibraryDurationSeconds('11:28,222')).toBeCloseTo(688.222, 3);
    expect(formatLibraryDuration('bad')).toBeNull();
  });

  it('maps a valid khassida document using doc.id as stable id', () => {
    const mapped = mapLibraryAudioDoc(
      'doc-1',
      {
        audioUrl: 'https://cdn.example.com/a.mp3',
        category: 'khassida',
        cover: 'https://cdn.example.com/a.jpg',
        duree: '11:28,222',
        recitant: 'Hizbou Tarkhiya',
        titre: 'Hudaa Ilaahi',
      },
      'khassida',
    );
    expect(mapped).toEqual({
      id: 'doc-1',
      audioUrl: 'https://cdn.example.com/a.mp3',
      category: 'khassida',
      cover: 'https://cdn.example.com/a.jpg',
      duree: '11:28',
      recitant: 'Hizbou Tarkhiya',
      titre: 'Hudaa Ilaahi',
    });
  });

  it('keeps the same id when duree/cover/audioUrl change (doc.id stable)', () => {
    const base = {
      category: 'khassida',
      cover: 'https://cdn.example.com/a.jpg',
      duree: '11:28,222',
      recitant: 'Hizbou Tarkhiya',
      titre: 'Hudaa Ilaahi',
      audioUrl: 'https://cdn.example.com/a.mp3',
    };
    const a = mapLibraryAudioDoc('same-id', base, 'khassida');
    const b = mapLibraryAudioDoc(
      'same-id',
      {
        ...base,
        duree: '12:00,000',
        cover: 'https://cdn.example.com/b.jpg',
        audioUrl: 'https://cdn.example.com/b.mp3',
      },
      'khassida',
    );
    expect(a?.id).toBe('same-id');
    expect(b?.id).toBe('same-id');
  });

  it('maps a taissir document', () => {
    const mapped = mapLibraryAudioDoc(
      't1',
      {
        audioUrl: 'u',
        category: 'taissir',
        cover: 'c',
        duree: '09:01,500',
        recitant: 'R',
        titre: 'T',
      },
      'taissir',
    );
    expect(mapped?.category).toBe('taissir');
    expect(mapped?.id).toBe('t1');
  });

  it('rejects category mismatch', () => {
    expect(
      mapLibraryAudioDoc(
        'x',
        {
          audioUrl: 'u',
          category: 'taissir',
          cover: 'c',
          duree: '09:01,500',
          recitant: 'R',
          titre: 'T',
        },
        'khassida',
      ),
    ).toBeNull();
  });

  it('rejects invalid/missing fields or missing doc id', () => {
    expect(
      mapLibraryAudioDoc(
        '',
        {
          audioUrl: 'u',
          category: 'khassida',
          cover: 'c',
          duree: '1:00',
          recitant: 'r',
          titre: 't',
        },
        'khassida',
      ),
    ).toBeNull();
    expect(mapLibraryAudioDoc('x', { category: 'khassida' }, 'khassida')).toBeNull();
    expect(
      mapLibraryAudioDoc(
        'x',
        {
          audioUrl: '',
          category: 'khassida',
          cover: 'c',
          duree: '1:00',
          recitant: 'r',
          titre: 't',
        },
        'khassida',
      ),
    ).toBeNull();
  });

  it('keeps distinct ids for distinct documents', () => {
    const a = mapLibraryAudioDoc(
      'a',
      {
        audioUrl: 'u1',
        category: 'khassida',
        cover: 'c',
        duree: '01:00,000',
        recitant: 'R',
        titre: 'T',
      },
      'khassida',
    );
    const b = mapLibraryAudioDoc(
      'b',
      {
        audioUrl: 'u1',
        category: 'khassida',
        cover: 'c',
        duree: '01:00,000',
        recitant: 'R',
        titre: 'T',
      },
      'khassida',
    );
    expect(a?.id).toBe('a');
    expect(b?.id).toBe('b');
  });
});
