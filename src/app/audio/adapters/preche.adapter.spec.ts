import { Preche } from '../../model/preche.model';
import { toAudioTrack } from './preche.adapter';

const preche: Preche = {
  id: 'preche-1',
  audioUrl: 'https://example.com/audio-1.mp3',
  duree: '10:00',
  imageUrl: 'https://example.com/image-1.jpg',
  oustaz: 'Oustaz A',
  theme: 'Theme A',
  titre: 'Le preche du matin',
  isHero: true,
};

describe('toAudioTrack', () => {
  it('should map every player-facing field of a preche', () => {
    expect(toAudioTrack(preche)).toEqual({
      id: 'preche-1',
      library: 'preches',
      audioUrl: 'https://example.com/audio-1.mp3',
      titre: 'Le preche du matin',
      interprete: 'Oustaz A',
      imageUrl: 'https://example.com/image-1.jpg',
    });
  });

  it('should always use the preches library', () => {
    expect(toAudioTrack(preche).library).toBe('preches');
  });

  it('should map oustaz to interprete', () => {
    const track = toAudioTrack(preche);

    expect(track.interprete).toBe(preche.oustaz);
  });

  it('should preserve the identity of the preche', () => {
    const track = toAudioTrack(preche);

    expect(track.id).toBe(preche.id);
    expect(track.audioUrl).toBe(preche.audioUrl);
    expect(track.titre).toBe(preche.titre);
    expect(track.imageUrl).toBe(preche.imageUrl);
  });

  it('should not leak business fields into the audio track', () => {
    const track = toAudioTrack(preche);

    expect('theme' in track).toBe(false);
    expect('duree' in track).toBe(false);
    expect('isHero' in track).toBe(false);
    expect('oustaz' in track).toBe(false);
  });

  it('should only expose the six player-facing keys', () => {
    expect(Object.keys(toAudioTrack(preche)).sort()).toEqual(
      ['audioUrl', 'id', 'imageUrl', 'interprete', 'library', 'titre'].sort(),
    );
  });

  it('should not mutate the source preche', () => {
    const snapshot = { ...preche };

    toAudioTrack(preche);

    expect(preche).toEqual(snapshot);
  });

  it('should produce a stable identity for the same preche', () => {
    expect(toAudioTrack(preche)).toEqual(toAudioTrack({ ...preche }));
  });
});
