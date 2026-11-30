import { AudioTrack, audioTrackKey } from './audio-track.model';

/**
 * Assertion de compilation : ces champs métier ne doivent jamais faire
 * partie du contrat de lecture.
 */
type Assert<T extends true> = T;
type MetierKey = 'theme' | 'duree' | 'isHero';
type AudioTrackHasNoMetierKey = Assert<
  Extract<MetierKey, keyof AudioTrack> extends never ? true : false
>;

const track: AudioTrack = {
  id: 'preche-1',
  library: 'preches',
  audioUrl: 'https://example.com/audio.mp3',
  titre: 'Le preche du matin',
  interprete: 'Oustaz A',
  imageUrl: 'https://example.com/image.jpg',
};

describe('audioTrackKey', () => {
  it('should build a key from the library and the id', () => {
    expect(audioTrackKey(track)).toBe('preches:preche-1');
  });

  it('should produce different keys for the same id in different libraries', () => {
    const preche: AudioTrack = { ...track, library: 'preches', id: 'shared-id' };
    const khassida: AudioTrack = { ...track, library: 'khassidas', id: 'shared-id' };

    expect(audioTrackKey(preche)).toBe('preches:shared-id');
    expect(audioTrackKey(khassida)).toBe('khassidas:shared-id');
    expect(audioTrackKey(preche)).not.toBe(audioTrackKey(khassida));
  });

  it('should produce the same key for the same library and the same id', () => {
    const first: AudioTrack = { ...track, library: 'taissir', id: 'episode-7' };
    const second: AudioTrack = {
      ...track,
      library: 'taissir',
      id: 'episode-7',
      titre: 'Un autre titre',
      interprete: 'Un autre recitant',
    };

    expect(audioTrackKey(first)).toBe(audioTrackKey(second));
  });

  it('should accept a minimal object with only library and id', () => {
    expect(audioTrackKey({ library: 'khassidas', id: '42' })).toBe('khassidas:42');
  });

  it('should keep the three supported libraries distinct', () => {
    const keys = (['preches', 'khassidas', 'taissir'] as const).map((library) =>
      audioTrackKey({ library, id: 'same-id' }),
    );

    expect(new Set(keys).size).toBe(3);
  });
});

describe('AudioTrack contract', () => {
  it('should expose only player-facing properties at runtime', () => {
    expect(Object.keys(track).sort()).toEqual(
      ['audioUrl', 'id', 'imageUrl', 'interprete', 'library', 'titre'].sort(),
    );
  });

  it('should not carry business fields (theme, duree, isHero)', () => {
    expect('theme' in track).toBe(false);
    expect('duree' in track).toBe(false);
    expect('isHero' in track).toBe(false);

    // Garde de compilation : échoue au build si un champ métier entre dans AudioTrack.
    const contractIsMinimal: AudioTrackHasNoMetierKey = true;
    expect(contractIsMinimal).toBe(true);
  });

  it('should allow optional interprete and imageUrl to be omitted', () => {
    const minimal: AudioTrack = {
      id: 'preche-2',
      library: 'preches',
      audioUrl: 'https://example.com/audio-2.mp3',
      titre: 'Sans pochette',
    };

    expect(minimal.interprete).toBeUndefined();
    expect(minimal.imageUrl).toBeUndefined();
  });
});
