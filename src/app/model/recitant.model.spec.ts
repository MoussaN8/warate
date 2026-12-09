import { Recitant, RecitantType } from './recitant.model';

type Assert<T extends true> = T;

/** Le type de récitant est limité à deux valeurs explicites. */
type RecitantTypeIsClosed = Assert<RecitantType extends 'individual' | 'group' ? true : false>;
type UnknownIsNotRecitantType = Assert<'unknown' extends RecitantType ? false : true>;

const individual: Recitant = {
  id: 'recitant-1',
  nom: 'Récitant Individuel',
  type: 'individual',
};

const group: Recitant = {
  id: 'recitant-group-1',
  nom: 'Groupe X',
  type: 'group',
  imageUrl: 'https://example.com/groupe-x.jpg',
};

describe('Recitant contract', () => {
  it('should represent an individual reciter', () => {
    expect(individual.type).toBe('individual');
    expect(individual.id).toBe('recitant-1');
    expect(individual.nom).toBe('Récitant Individuel');
  });

  it('should represent a group reciter', () => {
    expect(group.type).toBe('group');
    expect(group.nom).toBe('Groupe X');
    expect(group.imageUrl).toBe('https://example.com/groupe-x.jpg');
  });

  it('should allow a reciter without an image', () => {
    expect(individual.imageUrl).toBeUndefined();
  });

  it('should restrict the reciter type at the type level', () => {
    const typeIsClosed: RecitantTypeIsClosed = true;
    const unknownIsNotRecitantType: UnknownIsNotRecitantType = true;

    expect(typeIsClosed).toBe(true);
    expect(unknownIsNotRecitantType).toBe(true);
  });
});
