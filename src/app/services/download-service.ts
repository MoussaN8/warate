import { inject, Injectable } from '@angular/core';
import { BehaviorSubject, filter, Observable } from 'rxjs';

import { AudioLibrary, AudioTrack, audioTrackKey } from '../model/audio-track.model';
import { Preche } from '../model/preche.model';
import { StoredTrack, StoredTrackDisplay } from '../model/stored-track.model';
import {
  AUDIO_DOWNLOAD_CACHE_NAME,
  AudioDownloadEngine,
  assertStoredAudio,
  DownloadHttpError,
  DownloadIntegrityError,
  DownloadNetworkError,
  DownloadTimeoutError,
  DownloadTrackConflictError,
} from './audio-download.engine';
import { DownloadFailed } from '../model/download-state.model';
import {
  createDownloadFailure,
  DownloadFailureCode,
  DownloadOutcome,
  DownloadOutcomeFailure,
} from '../model/download-outcome.model';
import {
  DownloadedTrackStore,
  DownloadedTrackStoreStatus,
} from '../storage/downloaded-track.store';
import { toStoredTrackFromPreche } from '../storage/stored-track.mapper';
import { StoredTrackStorageError } from '../storage/stored-track.store';
import { isAudioTrack, isStoredTrackDisplay } from '../storage/stored-track.validators';

export type CachedAudioLookup =
  | { status: 'found'; blob: Blob }
  | { status: 'missing' }
  | { status: 'unavailable' }
  | { status: 'invalid' };

/** Média minimal nécessaire aux opérations Cache API. */
type CacheableMedia = Pick<AudioTrack, 'audioUrl'>;

/** Piste minimale nécessaire à la suppression d'un téléchargement. */
type RemovableTrack = Pick<AudioTrack, 'library' | 'id' | 'audioUrl'>;

/**
 * Service historique de téléchargement, désormais adossé au stockage générique.
 *
 * Les métadonnées ne sont plus lues ni écrites directement dans
 * `warate_downloads` : `DownloadedTrackStore` reste l'unique source de vérité,
 * assure la migration `Preche[]` → collection version 2, la déduplication, la
 * quarantaine et les protections de lecture seule.
 *
 * Cette classe conserve les méthodes historiques (`downloadPreche`,
 * `removeDownload`, `isDownloaded`, `listPrecheDownloaded`,
 * `downloadedPreche$`) pour ne pas modifier les composants existants. Elle
 * ajoute les opérations génériques (`downloadTrack`, `removeTrack`,
 * `isTrackDownloaded`, `listDownloaded`) qui préparent les bibliothèques
 * Khassidas et Taissir.
 *
 * Cache Storage reste inchangé : les fichiers audio sont toujours indexés par
 * leur URL distante dans `audio-preches-cache`. L'identité composite
 * `library:id` ne concerne que les métadonnées.
 */
@Injectable({
  providedIn: 'root',
})
export class DownloadService {
  private readonly CACHE_NAME = AUDIO_DOWNLOAD_CACHE_NAME;
  private readonly metadata = inject(DownloadedTrackStore);
  private readonly engine = inject(AudioDownloadEngine);

  /** Dernier état publié par le moteur, toutes pistes confondues. */
  readonly downloadState = this.engine.state;

  /**
   * Clés `library:id` des téléchargements persistés, réactif.
   *
   * Source de vérité pour l'état « téléchargé » exposé à l'interface : le
   * signal n'est actualisé qu'après une écriture vérifiée dans
   * `DownloadedTrackStore`, jamais sur le seul état transitoire du moteur.
   */
  readonly downloadedKeys = this.metadata.downloadedKeys;

  /**
   * Génération de la dernière demande par piste.
   *
   * Une suppression incrémente la génération : une fin de téléchargement
   * antérieure ne peut plus réinsérer de métadonnées.
   */
  private readonly downloadGenerations = new Map<string, number>();

  /** Transferts demandés au moteur et pas encore résolus, par piste. */
  private readonly activeDownloads = new Map<string, { audioUrl: string; generation: number }>();

  /**
   * Dernière liste Prêches connue.
   *
   * `null` signifie « stockage indisponible » : dans ce cas aucune valeur
   * vide n'est émise, afin de ne pas présenter une panne comme une collection
   * vide. Le flux reste toutefois typé `Preche[]` pour les consommateurs.
   */
  private readonly downloadedSubject: BehaviorSubject<Preche[] | null>;

  downloadedPreche$: Observable<Preche[]>;

  constructor() {
    const initial = this.metadata.status.availability === 'unavailable' ? null : this.toPreches();
    this.downloadedSubject = new BehaviorSubject<Preche[] | null>(initial);
    this.downloadedPreche$ = this.downloadedSubject.pipe(
      filter((downloads): downloads is Preche[] => downloads !== null),
    );
  }

  /** Diagnostic réel du stockage de métadonnées. */
  get storageStatus(): DownloadedTrackStoreStatus {
    return this.metadata.status;
  }

  /**
   * Charge la liste des prêches téléchargés.
   *
   * Lève une erreur lorsque le stockage est inaccessible : une panne ne doit
   * jamais être confondue avec une collection vide.
   */
  listPrecheDownloaded(): Preche[] {
    this.assertStorageReadable();
    return this.toPreches();
  }

  /**
   * Télécharge le fichier audio d'une piste puis persiste ses métadonnées.
   *
   * Les métadonnées ne sont annoncées qu'après le succès de l'écriture dans
   * `DownloadedTrackStore`. Un échec d'écriture ne supprime jamais le fichier :
   * `localStorage` et Cache API ne fournissent pas de propriété exclusive, et
   * une autre opération concurrente peut utiliser la même URL. Les éventuels
   * fichiers orphelins sont conservés pour une réconciliation ultérieure.
   *
   * La synchronisation de l'état observable est isolée de la persistance :
   * une erreur de synchronisation après une écriture réussie ne remet pas en
   * cause les métadonnées et ne supprime aucun fichier.
   */
  async downloadTrack(track: AudioTrack, display?: StoredTrackDisplay): Promise<DownloadOutcome> {
    if (this.metadata.readOnly) {
      console.error(
        'Téléchargements en lecture seule : aucune métadonnée ne peut être enregistrée.',
      );
      return this.failureFor(track, 'read-only');
    }

    // Les mêmes validateurs que `DownloadedTrackStore.upsert` sont appliqués
    // avant tout transfert : un refus ultérieur laisserait un fichier dans le
    // cache sans métadonnées, réutilisé ensuite par chaque nouvelle tentative.
    if (!this.isPersistable(track, display)) {
      console.error('Téléchargement refusé : la piste ne peut pas être enregistrée.', track);
      return this.failureFor(track, 'invalid-track');
    }

    if (!this.isCacheSupported()) {
      return this.failureFor(track, 'unsupported');
    }

    const trackKey = audioTrackKey(track);
    const generation = this.beginDownload(trackKey, track.audioUrl);

    let result: Awaited<ReturnType<AudioDownloadEngine['download']>>;

    try {
      result = await this.engine.download(track);
    } catch (error) {
      // Le moteur convertit les erreurs opérationnelles en résultat `failed`.
      // Ce chemin couvre uniquement une erreur inattendue : aucune métadonnée
      // ne doit être enregistrée.
      this.endDownload(trackKey, generation);
      console.error('Erreur inattendue du moteur de téléchargement :', error);
      return this.failureFor(track, 'unknown', true, error);
    }

    this.endDownload(trackKey, generation);

    if (result.status === 'failed') {
      // Aucune métadonnée n'est modifiée : une métadonnée préexistante ne
      // doit pas être retirée sur la seule foi d'un échec réseau.
      console.error('Erreur lors de la mise en cache du téléchargement :', result.error);
      return this.toDownloadFailure(result);
    }

    if (result.status === 'cancelled') {
      return {
        status: 'cancelled',
        trackKey,
        audioUrl: track.audioUrl,
        loaded: result.loaded,
        total: result.total,
      };
    }

    // Une suppression intervenue pendant le transfert invalide cette
    // génération : l'ancienne opération ne doit jamais réinsérer la piste.
    if (this.downloadGenerations.get(trackKey) !== generation) {
      return {
        status: 'cancelled',
        trackKey,
        audioUrl: track.audioUrl,
        loaded: result.loaded,
        total: result.total,
      };
    }

    try {
      this.metadata.upsert(track, display);
    } catch (error) {
      // L'échec ne prouve pas que ce fichier nous appartient : une autre
      // opération concurrente peut l'utiliser. On le conserve donc toujours et
      // on documente l'éventuel orphelin pour une réconciliation ultérieure.
      console.error("Erreur lors de l'enregistrement des métadonnées du téléchargement :", error);
      return this.failureFor(track, 'storage', false, error, result.loaded, result.total);
    }

    // Une erreur de synchronisation ne remet pas en cause la persistance déjà
    // réussie : elle ne doit jamais déclencher de suppression de fichier.
    try {
      this.syncFromStore();
    } catch (error) {
      console.error('Erreur lors de la synchronisation de la liste des téléchargements :', error);
    }

    return {
      status: 'completed',
      trackKey,
      audioUrl: track.audioUrl,
      loaded: result.loaded,
      total: result.total,
      bytes: result.bytes,
    };
  }

  /** Variante historique de `downloadTrack` pour un prêche métier. */
  async downloadPreche(preche: Preche): Promise<DownloadOutcome> {
    const stored = toStoredTrackFromPreche(preche);
    return this.downloadTrack(stored.track, stored.display);
  }

  /**
   * Supprime les métadonnées d'une piste puis son fichier audio.
   *
   * La suppression des métadonnées est tentée en premier : si le stockage est
   * en lecture seule, le fichier n'est pas supprimé et l'état reste cohérent.
   *
   * Le fichier n'est retiré du cache que si plus aucune piste téléchargée,
   * toutes bibliothèques confondues, ne référence la même `audioUrl`. Cache
   * Storage étant indexé par URL, une piste d'une autre bibliothèque peut
   * partager le fichier.
   */
  async removeTrack(track: RemovableTrack): Promise<void> {
    try {
      this.metadata.remove(track);
    } catch (error) {
      // La suppression elle-même a échoué : ne pas annuler le transfert ni
      // toucher au fichier, car les métadonnées sont peut-être encore valides.
      console.error('Erreur lors de la suppression des métadonnées de téléchargement :', error);
      return;
    }

    const trackKey = audioTrackKey(track);

    // Invalide toute fin de téléchargement antérieure, puis arrête la demande
    // encore en vol. Une ancienne opération ne pourra plus réinsérer la piste.
    this.downloadGenerations.set(trackKey, (this.downloadGenerations.get(trackKey) ?? 0) + 1);
    this.engine.cancel(track);
    this.activeDownloads.delete(trackKey);

    // Une erreur de synchronisation ne remet pas en cause la suppression déjà
    // réussie : elle ne doit ni annuler l'invalidation ci-dessus ni bloquer le
    // nettoyage du fichier.
    try {
      this.syncFromStore();
    } catch (error) {
      console.error('Erreur lors de la synchronisation de la liste des téléchargements :', error);
    }

    // Le fichier reste nécessaire à une autre piste ou à un transfert actif.
    if (this.isAudioUrlInUse(track.audioUrl)) {
      return;
    }

    // Une écriture cache déjà commencée pour cette URL doit se terminer avant
    // la suppression : sinon elle recréerait le fichier après coup.
    await this.engine.whenCacheWriteSettled(track.audioUrl);

    // Une piste a pu démarrer pendant l'attente de l'écriture.
    if (this.isAudioUrlInUse(track.audioUrl)) {
      return;
    }

    await this.deleteCachedAudio(track, () => this.isAudioUrlInUse(track.audioUrl));
  }

  /** Variante historique de `removeTrack` pour un prêche métier. */
  async removeDownload(preche: Preche): Promise<void> {
    await this.removeTrack(toStoredTrackFromPreche(preche).track);
  }

  /** Indique si un prêche est enregistré comme téléchargé. */
  isDownloaded(preche: Preche): boolean {
    return this.metadata.isDownloaded({ library: 'preches', id: preche.id });
  }

  /** Indique si une piste générique est enregistrée comme téléchargée. */
  isTrackDownloaded(track: Pick<AudioTrack, 'library' | 'id'>): boolean {
    return this.metadata.isDownloaded(track);
  }

  /** Dernier état du moteur pour la piste demandée, ou `null` si inconnue. */
  downloadStateFor(track: Pick<AudioTrack, 'library' | 'id'>) {
    return this.engine.stateFor(track);
  }

  /**
   * Annule une demande en file ou active.
   *
   * Pour une URL partagée, les autres pistes abonnées au même transfert ne
   * sont pas interrompues.
   */
  cancelDownload(track: Pick<AudioTrack, 'library' | 'id'>): boolean {
    return this.engine.cancel(track);
  }

  /**
   * Liste les téléchargements persistés, éventuellement filtrés par
   * bibliothèque, dans leur ordre d'insertion.
   */
  listDownloaded(library?: AudioLibrary): StoredTrack[] {
    this.assertStorageReadable();

    const downloads = this.metadata.getDownloads();

    return library === undefined
      ? downloads
      : downloads.filter((item) => item.track.library === library);
  }

  /**
   * Vérifie la présence réelle du fichier dans Cache API et valide son média.
   *
   * - `found` : le fichier existe, est lisible et son média est valide ;
   * - `missing` : le fichier est absent du cache (métadonnées obsolètes) ;
   * - `unavailable` : le cache ou la réponse ne peut pas être lu (aucune
   *   preuve d'invalidité, aucune suppression) ;
   * - `invalid` : le fichier a été lu mais son type ou son intégrité est
   *   prouvée invalide ; il ne doit jamais être présenté comme trouvé.
   */
  async getCachedAudio(media: CacheableMedia): Promise<CachedAudioLookup> {
    if (!this.isCacheSupported()) {
      return { status: 'unavailable' };
    }

    let response: Response | undefined;

    try {
      const cache = await caches.open(this.CACHE_NAME);
      response = await cache.match(media.audioUrl);
    } catch (error) {
      console.error('Erreur de lecture du cache audio :', error);
      return { status: 'unavailable' };
    }

    if (response === undefined) {
      return { status: 'missing' };
    }

    let blob: Blob;

    try {
      blob = await response.blob();
    } catch (error) {
      // Une erreur de lecture ne prouve pas l'invalidité : ne jamais supprimer
      // l'entrée et laisser le lecteur retomber sur la source distante.
      console.error('Erreur de lecture du cache audio :', error);
      return { status: 'unavailable' };
    }

    try {
      assertStoredAudio(blob, response.headers);
    } catch (error) {
      // Entrée lue mais prouvée invalide (type non audio, corps vide, taille
      // incohérente) : ne pas la présenter comme trouvée, ne pas la supprimer
      // ici, et permettre le repli distant.
      console.error('Entrée audio en cache invalide :', error);
      return { status: 'invalid' };
    }

    return { status: 'found', blob };
  }

  /**
   * Recharge le stockage et réémet la liste Prêches.
   *
   * C'est le seul chemin qui peut rétablir l'écriture après un échec, car
   * `DownloadedTrackStore.refresh()` réévalue toutes les protections.
   */
  refresh(): DownloadedTrackStoreStatus {
    const status = this.metadata.refresh();
    this.syncFromStore();
    return status;
  }

  /**
   * Intègre passivement une modification du stockage réalisée par un autre
   * onglet.
   *
   * Aucune migration ni écriture n'est déclenchée : seule la collection
   * mémoire du store est actualisée, puis `downloadedPreche$` est réémis
   * lorsqu'une valeur a réellement changé. Un stockage indisponible ou
   * dégradé conserve la dernière liste connue.
   *
   * @returns `true` lorsque la collection persistée a changé.
   */
  syncFromExternalStorage(): boolean {
    const outcome = this.metadata.syncFromExternalStorage();

    if (!outcome.changed) {
      return false;
    }

    this.syncFromStore();
    return true;
  }

  /**
   * Vérifie qu'une piste peut être persistée par `DownloadedTrackStore.upsert`.
   *
   * Réutilise exactement les validateurs du store : aucune règle n'est
   * dupliquée et un futur durcissement du stockage reste automatiquement
   * aligné sur ce contrôle préalable.
   */
  private isPersistable(track: AudioTrack, display?: StoredTrackDisplay): boolean {
    return isAudioTrack(track) && (display === undefined || isStoredTrackDisplay(display));
  }

  /** Construit un échec applicatif sans exposer de détail technique. */
  private failureFor(
    track: Pick<AudioTrack, 'library' | 'id' | 'audioUrl'> | null | undefined,
    code: DownloadFailureCode,
    canRetry = false,
    cause?: unknown,
    loaded = 0,
    total: number | null = null,
  ): DownloadOutcomeFailure {
    const validTrack = track !== null && track !== undefined && typeof track === 'object';
    const trackKey = validTrack ? audioTrackKey(track) : '';
    const audioUrl = validTrack && typeof track.audioUrl === 'string' ? track.audioUrl : '';

    return createDownloadFailure(code, trackKey, audioUrl, {
      canRetry,
      cause,
      loaded,
      total,
    });
  }

  /** Traduit un échec moteur en code stable et message utilisateur. */
  private toDownloadFailure(result: DownloadFailed): DownloadOutcomeFailure {
    const cause = result.error;
    const common = {
      loaded: result.loaded,
      total: result.total,
      cause,
    };

    if (cause instanceof DownloadTimeoutError) {
      return createDownloadFailure('timeout', result.trackKey, result.audioUrl, {
        ...common,
        canRetry: true,
      });
    }

    if (cause instanceof DownloadNetworkError) {
      return createDownloadFailure('network', result.trackKey, result.audioUrl, {
        ...common,
        canRetry: true,
      });
    }

    if (cause instanceof DownloadHttpError) {
      return createDownloadFailure('http', result.trackKey, result.audioUrl, {
        ...common,
        canRetry: cause.status === 408 || cause.status === 429 || cause.status >= 500,
      });
    }

    if (cause instanceof DownloadIntegrityError) {
      return createDownloadFailure('integrity', result.trackKey, result.audioUrl, {
        ...common,
        canRetry: false,
      });
    }

    if (cause instanceof DownloadTrackConflictError) {
      return createDownloadFailure('conflict', result.trackKey, result.audioUrl, {
        ...common,
        canRetry: false,
      });
    }

    return createDownloadFailure('unknown', result.trackKey, result.audioUrl, {
      ...common,
      canRetry: true,
    });
  }

  private isCacheSupported(): boolean {
    return typeof caches !== 'undefined' && typeof caches.open === 'function';
  }

  /** Enregistre une demande active et retourne sa génération. */
  private beginDownload(trackKey: string, audioUrl: string): number {
    const generation = (this.downloadGenerations.get(trackKey) ?? 0) + 1;
    this.downloadGenerations.set(trackKey, generation);
    this.activeDownloads.set(trackKey, { audioUrl, generation });
    return generation;
  }

  /** Retire une demande active sans toucher à une génération plus récente. */
  private endDownload(trackKey: string, generation: number): void {
    const active = this.activeDownloads.get(trackKey);

    if (active !== undefined && active.generation === generation) {
      this.activeDownloads.delete(trackKey);
    }
  }

  /** Indique si une URL est encore référencée ou en cours de transfert. */
  private isAudioUrlInUse(audioUrl: string): boolean {
    const usedByMetadata = this.metadata
      .getDownloads()
      .some((item) => item.track.audioUrl === audioUrl);

    if (usedByMetadata) {
      return true;
    }

    for (const active of this.activeDownloads.values()) {
      if (active.audioUrl === audioUrl) {
        return true;
      }
    }

    return false;
  }

  private assertStorageReadable(): void {
    if (this.metadata.status.availability === 'unavailable') {
      throw new StoredTrackStorageError('Stockage des téléchargements indisponible.');
    }
  }

  /** Réémet la collection Prêches après une mutation réussie. */
  private syncFromStore(): void {
    if (this.metadata.status.availability === 'unavailable') {
      return;
    }

    this.downloadedSubject.next(this.toPreches());
  }

  /** Projette les téléchargements Prêches stockés vers le modèle historique. */
  private toPreches(): Preche[] {
    return this.metadata
      .getDownloads()
      .filter((item) => item.track.library === 'preches')
      .map((item) => this.toPreche(item));
  }

  /** Reconstruit un `Preche` complet à partir d'une entrée générique. */
  private toPreche(item: StoredTrack): Preche {
    return {
      id: item.track.id,
      audioUrl: item.track.audioUrl,
      titre: item.track.titre,
      imageUrl: item.track.imageUrl ?? '',
      oustaz: item.display?.author ?? item.track.interprete ?? '',
      theme: item.display?.category ?? '',
      duree: item.display?.duration ?? '',
    };
  }

  /** Supprime un fichier du cache sans jamais faire rejeter l'appelant. */
  private async deleteCachedAudio(
    media: CacheableMedia,
    stillInUse?: () => boolean,
  ): Promise<void> {
    if (!this.isCacheSupported()) {
      return;
    }

    try {
      const cache = await caches.open(this.CACHE_NAME);

      // Recontrôle après l'ouverture asynchrone : une piste a pu être ajoutée
      // ou un transfert démarré entre la décision et l'ouverture du cache.
      if (stillInUse !== undefined && stillInUse()) {
        return;
      }

      await cache.delete(media.audioUrl);
    } catch (error) {
      console.error('Erreur lors de la suppression du cache :', error);
    }
  }
}
