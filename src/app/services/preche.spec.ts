import { TestBed } from '@angular/core/testing';
import { Firestore } from '@angular/fire/firestore';
import { firstValueFrom, of } from 'rxjs';

import { Preche } from '../model/preche.model';
import { PrecheService } from './preche';

const { collectionDataMock, collectionMock } = vi.hoisted(() => ({
  collectionDataMock: vi.fn(),
  collectionMock: vi.fn(),
}));

// Firebase n'est pas disponible dans l'environnement de test : on mocke les
// fonctions Firestore utilisees par le service.
vi.mock('@angular/fire/firestore', () => ({
  Firestore: class Firestore {},
  collectionData: collectionDataMock,
}));

vi.mock('firebase/firestore', () => ({
  collection: collectionMock,
}));

const preches: Preche[] = [
  {
    id: 'preche-1',
    audioUrl: 'https://example.com/audio.mp3',
    duree: '10:00',
    imageUrl: 'https://example.com/image.jpg',
    oustaz: 'Oustaz Test',
    theme: 'Theme Test',
    titre: 'Preche Test',
  },
];

describe('PrecheService', () => {
  let service: PrecheService;
  const firestoreMock = { name: 'firestore-mock' };
  const collectionRef = { path: 'preches' };

  beforeEach(() => {
    collectionMock.mockReset().mockReturnValue(collectionRef);
    collectionDataMock.mockReset().mockReturnValue(of(preches));

    TestBed.configureTestingModule({
      providers: [{ provide: Firestore, useValue: firestoreMock }],
    });
    service = TestBed.inject(PrecheService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('should return the preches collection with their ids', async () => {
    const result = await firstValueFrom(service.getPreches());

    expect(collectionMock).toHaveBeenCalledWith(firestoreMock, 'preches');
    expect(collectionDataMock).toHaveBeenCalledWith(collectionRef, { idField: 'id' });
    expect(result).toEqual(preches);
  });
});
