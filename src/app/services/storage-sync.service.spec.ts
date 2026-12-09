import { TestBed } from '@angular/core/testing';

import { DOWNLOADS_STORAGE_KEY } from '../storage/downloaded-track.store';
import { DownloadService } from './download-service';
import { FAVORIS_STORAGE_KEY, FavorisService } from './favoris';
import { STORAGE_EVENT_SCOPE, StorageEventScope, StorageSyncService } from './storage-sync.service';

/** Construit un événement `storage` sans dépendre du constructeur de jsdom. */
function storageEvent(key: string | null, newValue: string | null = null): Event {
  const event = new Event('storage');
  Object.defineProperty(event, 'key', { value: key });
  Object.defineProperty(event, 'newValue', { value: newValue });
  return event;
}

/** Laisse s'exécuter la microtâche de coalescence. */
function flushSync(): Promise<void> {
  return Promise.resolve().then(() => undefined);
}

function setup() {
  const storageTarget = new EventTarget();
  const visibilityTarget = new EventTarget();
  let visible = true;
  const scope: StorageEventScope = {
    storageTarget,
    visibilityTarget,
    isVisible: () => visible,
  };
  const downloads = { syncFromExternalStorage: vi.fn(() => false) };
  const favoris = { syncFromExternalStorage: vi.fn(() => false) };

  TestBed.configureTestingModule({
    providers: [
      { provide: STORAGE_EVENT_SCOPE, useValue: scope },
      { provide: DownloadService, useValue: downloads },
      { provide: FavorisService, useValue: favoris },
    ],
  });

  const service = TestBed.inject(StorageSyncService);

  return {
    service,
    downloads,
    favoris,
    storageTarget,
    visibilityTarget,
    setVisible: (value: boolean) => {
      visible = value;
    },
  };
}

describe('StorageSyncService', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('should synchronize downloads for the downloads key', async () => {
    const { downloads, favoris, storageTarget } = setup();

    storageTarget.dispatchEvent(storageEvent(DOWNLOADS_STORAGE_KEY));
    await flushSync();

    expect(downloads.syncFromExternalStorage).toHaveBeenCalledTimes(1);
    expect(favoris.syncFromExternalStorage).not.toHaveBeenCalled();
  });

  it('should synchronize favorites for the favorites key', async () => {
    const { downloads, favoris, storageTarget } = setup();

    storageTarget.dispatchEvent(storageEvent(FAVORIS_STORAGE_KEY));
    await flushSync();

    expect(favoris.syncFromExternalStorage).toHaveBeenCalledTimes(1);
    expect(downloads.syncFromExternalStorage).not.toHaveBeenCalled();
  });

  it('should ignore backup creation, quarantine and unrelated keys', async () => {
    const { downloads, favoris, storageTarget } = setup();

    storageTarget.dispatchEvent(storageEvent(`${DOWNLOADS_STORAGE_KEY}:backup`, '{}'));
    storageTarget.dispatchEvent(storageEvent(`${FAVORIS_STORAGE_KEY}:backup`, '{}'));
    storageTarget.dispatchEvent(storageEvent(`${DOWNLOADS_STORAGE_KEY}:quarantine`, '[]'));
    storageTarget.dispatchEvent(storageEvent(`${FAVORIS_STORAGE_KEY}:quarantine`));
    storageTarget.dispatchEvent(storageEvent('warate_unrelated'));
    await flushSync();

    expect(downloads.syncFromExternalStorage).not.toHaveBeenCalled();
    expect(favoris.syncFromExternalStorage).not.toHaveBeenCalled();
  });

  it('should resynchronize downloads when their backup is removed', async () => {
    const { downloads, favoris, storageTarget } = setup();

    storageTarget.dispatchEvent(storageEvent(`${DOWNLOADS_STORAGE_KEY}:backup`, null));
    await flushSync();

    expect(downloads.syncFromExternalStorage).toHaveBeenCalledTimes(1);
    expect(favoris.syncFromExternalStorage).not.toHaveBeenCalled();
  });

  it('should resynchronize favorites when their backup is removed', async () => {
    const { downloads, favoris, storageTarget } = setup();

    storageTarget.dispatchEvent(storageEvent(`${FAVORIS_STORAGE_KEY}:backup`, null));
    await flushSync();

    expect(favoris.syncFromExternalStorage).toHaveBeenCalledTimes(1);
    expect(downloads.syncFromExternalStorage).not.toHaveBeenCalled();
  });

  it('should coalesce a backup removal with a synchronization of the same key', async () => {
    const { downloads, storageTarget } = setup();

    storageTarget.dispatchEvent(storageEvent(DOWNLOADS_STORAGE_KEY));
    storageTarget.dispatchEvent(storageEvent(`${DOWNLOADS_STORAGE_KEY}:backup`, null));
    storageTarget.dispatchEvent(storageEvent(`${DOWNLOADS_STORAGE_KEY}:backup`, null));
    await flushSync();

    expect(downloads.syncFromExternalStorage).toHaveBeenCalledTimes(1);
  });

  it('should ignore the removal of an unrelated derived key', async () => {
    const { downloads, favoris, storageTarget } = setup();

    storageTarget.dispatchEvent(storageEvent('warate_unrelated:backup', null));
    storageTarget.dispatchEvent(storageEvent(`${DOWNLOADS_STORAGE_KEY}:quarantine`, null));
    await flushSync();

    expect(downloads.syncFromExternalStorage).not.toHaveBeenCalled();
    expect(favoris.syncFromExternalStorage).not.toHaveBeenCalled();
  });

  it('should synchronize both services when the key is null', async () => {
    const { downloads, favoris, storageTarget } = setup();

    storageTarget.dispatchEvent(storageEvent(null));
    await flushSync();

    expect(downloads.syncFromExternalStorage).toHaveBeenCalledTimes(1);
    expect(favoris.syncFromExternalStorage).toHaveBeenCalledTimes(1);
  });

  it('should coalesce several events into one synchronization per key', async () => {
    const { downloads, favoris, storageTarget } = setup();

    storageTarget.dispatchEvent(storageEvent(DOWNLOADS_STORAGE_KEY));
    storageTarget.dispatchEvent(storageEvent(DOWNLOADS_STORAGE_KEY));
    storageTarget.dispatchEvent(storageEvent(FAVORIS_STORAGE_KEY));
    await flushSync();

    expect(downloads.syncFromExternalStorage).toHaveBeenCalledTimes(1);
    expect(favoris.syncFromExternalStorage).toHaveBeenCalledTimes(1);
  });

  it('should resynchronize everything on focus', async () => {
    const { downloads, favoris, storageTarget } = setup();

    storageTarget.dispatchEvent(new Event('focus'));
    await flushSync();

    expect(downloads.syncFromExternalStorage).toHaveBeenCalledTimes(1);
    expect(favoris.syncFromExternalStorage).toHaveBeenCalledTimes(1);
  });

  it('should resynchronize everything on pageshow', async () => {
    const { downloads, favoris, storageTarget } = setup();

    storageTarget.dispatchEvent(new Event('pageshow'));
    await flushSync();

    expect(downloads.syncFromExternalStorage).toHaveBeenCalledTimes(1);
    expect(favoris.syncFromExternalStorage).toHaveBeenCalledTimes(1);
  });

  it('should ignore visibilitychange while hidden and synchronize when visible', async () => {
    const { downloads, favoris, visibilityTarget, setVisible } = setup();

    setVisible(false);
    visibilityTarget.dispatchEvent(new Event('visibilitychange'));
    await flushSync();

    expect(downloads.syncFromExternalStorage).not.toHaveBeenCalled();
    expect(favoris.syncFromExternalStorage).not.toHaveBeenCalled();

    setVisible(true);
    visibilityTarget.dispatchEvent(new Event('visibilitychange'));
    await flushSync();

    expect(downloads.syncFromExternalStorage).toHaveBeenCalledTimes(1);
    expect(favoris.syncFromExternalStorage).toHaveBeenCalledTimes(1);
  });

  it('should stop listening after destruction', async () => {
    const { service, downloads, favoris, storageTarget, visibilityTarget } = setup();

    // Un événement déjà planifié ne doit pas s'exécuter après destruction.
    storageTarget.dispatchEvent(storageEvent(DOWNLOADS_STORAGE_KEY));
    service.ngOnDestroy();

    storageTarget.dispatchEvent(storageEvent(FAVORIS_STORAGE_KEY));
    storageTarget.dispatchEvent(new Event('focus'));
    visibilityTarget.dispatchEvent(new Event('visibilitychange'));
    await flushSync();

    expect(downloads.syncFromExternalStorage).not.toHaveBeenCalled();
    expect(favoris.syncFromExternalStorage).not.toHaveBeenCalled();
  });
});
