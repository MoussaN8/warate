import { TestBed } from '@angular/core/testing';

import { LocalLibraryDataSource } from './local-library-data-source';
import { LIBRARY_DATA_SOURCE } from './library-data-source.token';

describe('LocalLibraryDataSource (LibraryAudio)', () => {
  let source: LocalLibraryDataSource;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    source = TestBed.inject(LocalLibraryDataSource);
  });

  it('should be provided by the LIBRARY_DATA_SOURCE token by default', () => {
    expect(TestBed.inject(LIBRARY_DATA_SOURCE)).toBeInstanceOf(LocalLibraryDataSource);
  });

  it('returns khassida recordings with 6-field model and explicit ids', async () => {
    const records = await source.getRecordings('khassidas');
    expect(records.length).toBeGreaterThan(0);
    for (const r of records) {
      expect(r.category).toBe('khassida');
      expect(typeof r.id).toBe('string');
      expect(r.id.length).toBeGreaterThan(0);
      expect(typeof r.audioUrl).toBe('string');
      expect(typeof r.cover).toBe('string');
      expect(typeof r.duree).toBe('string');
      expect(typeof r.recitant).toBe('string');
      expect(typeof r.titre).toBe('string');
    }
  });

  it('returns taissir recordings only', async () => {
    const records = await source.getRecordings('taissir');
    expect(records.length).toBeGreaterThan(0);
    expect(records.every((r) => r.category === 'taissir')).toBe(true);
  });

  it('keeps ids deterministic across calls', async () => {
    const a = await source.getRecordings('khassidas');
    const b = await source.getRecordings('khassidas');
    expect(a.map((r) => r.id)).toEqual(b.map((r) => r.id));
  });
});
