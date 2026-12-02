import { audioTrackKey } from '../model/audio-track.model';
import { Preche } from '../model/preche.model';
import { toStoredTrackFromPreche } from './stored-track.mapper';

const preche: Preche = {
  id: 'preche-1',
  audioUrl: 'https://example.com/audio-1.mp3',
  duree: '42:00',
  imageUrl: 'https://example.com/image-1.jpg',
  oustaz: 'Oustaz Ahmadou',
  theme: 'Tafsir',
  titre: 'Le preche du matin',
};

describe('toStoredTrackFromPreche', () => {
  it('should convert a preche into a generic stored track', () => {
    const stored = toStoredTrackFromPreche(preche);

    expect(stored.track).toEqual({
      id: 'preche-1',
      library: 'preches',
      audioUrl: 'https://example.com/audio-1.mp3',
      titre: 'Le preche du matin',
      interprete: 'Oustaz Ahmadou',
      imageUrl: 'https://example.com/image-1.jpg',
    });
    expect(stored.display).toEqual({
      author: 'Oustaz Ahmadou',
      duration: '42:00',
      category: 'Tafsir',
    });
  });

  it('should use the oustaz as both author and interpreter', () => {
    const stored = toStoredTrackFromPreche(preche);

    expect(stored.display?.author).toBe(preche.oustaz);
    expect(stored.track.interprete).toBe(preche.oustaz);
  });

  it('should not set a workId for a preche', () => {
    const stored = toStoredTrackFromPreche(preche);

    expect(stored.track.workId).toBeUndefined();
    expect('workId' in stored.track).toBe(false);
  });

  it('should preserve the title, audio url, image, theme and duration', () => {
    const stored = toStoredTrackFromPreche(preche);

    expect(stored.track.titre).toBe(preche.titre);
    expect(stored.track.audioUrl).toBe(preche.audioUrl);
    expect(stored.track.imageUrl).toBe(preche.imageUrl);
    expect(stored.display?.category).toBe(preche.theme);
    expect(stored.display?.duration).toBe(preche.duree);
  });

  it('should preserve values without trimming or normalizing them', () => {
    const spaced: Preche = {
      ...preche,
      oustaz: '  Oustaz Ahmadou  ',
      theme: '  Tafsir  ',
      titre: '  Le preche du matin  ',
    };
    const stored = toStoredTrackFromPreche(spaced);

    expect(stored.track.interprete).toBe('  Oustaz Ahmadou  ');
    expect(stored.track.titre).toBe('  Le preche du matin  ');
    expect(stored.display?.author).toBe('  Oustaz Ahmadou  ');
    expect(stored.display?.category).toBe('  Tafsir  ');
  });

  it('should deliberately ignore isHero', () => {
    const withHero = toStoredTrackFromPreche({ ...preche, isHero: true });
    const withoutHero = toStoredTrackFromPreche(preche);

    expect(withHero).toEqual(withoutHero);
    expect('isHero' in withHero.track).toBe(false);
    expect(withHero.display !== undefined && 'isHero' in withHero.display).toBe(false);
  });

  it('should not produce empty optional values from a valid preche', () => {
    const stored = toStoredTrackFromPreche(preche);

    expect(stored.track.interprete?.trim()).not.toBe('');
    expect(stored.track.imageUrl?.trim()).not.toBe('');
    expect(stored.display?.author?.trim()).not.toBe('');
    expect(stored.display?.duration?.trim()).not.toBe('');
    expect(stored.display?.category?.trim()).not.toBe('');
  });

  it('should keep the preche identity', () => {
    const stored = toStoredTrackFromPreche(preche);

    expect(audioTrackKey(stored.track)).toBe('preches:preche-1');
  });
});
