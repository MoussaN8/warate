import { AudioLibrary, WorkLibrary } from './audio-track.model';
import { Work } from './work.model';

/** Assertion de compilation : échoue au build si la condition est fausse. */
type Assert<T extends true> = T;

/** `WorkLibrary` doit rester un sous-ensemble d'`AudioLibrary`. */
type WorkLibraryIsAudioLibrary = Assert<WorkLibrary extends AudioLibrary ? true : false>;

/** La bibliothèque Prêches ne doit jamais être une bibliothèque à œuvres. */
type PrechesIsNotWorkLibrary = Assert<'preches' extends WorkLibrary ? false : true>;

const khassida: Work = {
  id: 'khassida-work-1',
  library: 'khassidas',
  titre: 'Le poème du matin',
  auteur: 'Cheikh Ahmadou Bamba',
  categorie: 'Wolof',
};

const taissir: Work = {
  id: 'taissir-work-1',
  library: 'taissir',
  titre: 'Récitation commentée',
  auteur: 'Un auteur',
  categorie: 'Tafsir',
  imageUrl: 'https://example.com/taissir-work-1.jpg',
};

describe('Work contract', () => {
  it('should represent a valid Khassida work', () => {
    expect(khassida.library).toBe('khassidas');
    expect(khassida.titre).toBe('Le poème du matin');
    expect(khassida.auteur).toBe('Cheikh Ahmadou Bamba');
    expect(khassida.categorie).toBe('Wolof');
  });

  it('should represent a valid Taissir work', () => {
    expect(taissir.library).toBe('taissir');
    expect(taissir.imageUrl).toBe('https://example.com/taissir-work-1.jpg');
  });

  it('should allow a work without an image', () => {
    expect(khassida.imageUrl).toBeUndefined();
  });

  it('should represent a work that has no recording yet', () => {
    // Une œuvre n'embarque aucune liste de récitations : son existence ne
    // dépend donc d'aucune récitation.
    expect('recordings' in khassida).toBe(false);
    expect(Object.keys(khassida).sort()).toEqual(
      ['auteur', 'categorie', 'id', 'library', 'titre'].sort(),
    );
  });

  it('should restrict the library to Khassidas or Taissir at the type level', () => {
    // Gardes de compilation : les alias sont volontairement inutilisés au runtime.
    const workLibraryIsAudioLibrary: WorkLibraryIsAudioLibrary = true;
    const prechesIsNotWorkLibrary: PrechesIsNotWorkLibrary = true;

    expect(workLibraryIsAudioLibrary).toBe(true);
    expect(prechesIsNotWorkLibrary).toBe(true);
  });
});
