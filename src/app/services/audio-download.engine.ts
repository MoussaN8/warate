import { Injectable, signal } from '@angular/core';

import { AudioTrack, audioTrackKey } from '../model/audio-track.model';
import { DownloadResult, DownloadState } from '../model/download-state.model';

/** Cache audio historique, partagé par les trois bibliothèques. */
export const AUDIO_DOWNLOAD_CACHE_NAME = 'audio-preches-cache';

/** Nombre maximal de transferts réseau simultanés par instance de moteur. */
export const MAX_CONCURRENT_AUDIO_DOWNLOADS = 3;

/** Délai maximal d'attente des en-têtes de réponse d'une tentative. */
export const AUDIO_CONNECT_TIMEOUT_MS = 30_000;

/** Délai maximal sans nouveau chunk pendant la lecture du flux. */
export const AUDIO_STREAM_IDLE_TIMEOUT_MS = 30_000;

/** Nombre maximal de tentatives : une initiale et deux reprises. */
export const AUDIO_MAX_ATTEMPTS = 3;

/** Délai de base du backoff exponentiel entre deux tentatives. */
export const AUDIO_RETRY_BASE_DELAY_MS = 500;

/** Plafond du délai de backoff entre deux tentatives. */
export const AUDIO_RETRY_MAX_DELAY_MS = 5_000;

/** Phase d'une tentative audio interrompue par un délai dépassé. */
export type DownloadTimeoutPhase = 'connection' | 'stream';

/** Une tentative audio n'a pas abouti dans le délai imparti. */
export class DownloadTimeoutError extends Error {
  constructor(
    readonly phase: DownloadTimeoutPhase,
    readonly timeoutMs: number,
  ) {
    super(
      phase === 'connection'
        ? 'Délai de connexion audio dépassé.'
        : 'Flux audio interrompu par inactivité.',
    );
    this.name = 'DownloadTimeoutError';
  }
}

/** Erreur réseau ou de lecture du flux, distincte d'une erreur d'intégrité. */
export class DownloadNetworkError extends Error {
  constructor(
    message: string,
    override readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'DownloadNetworkError';
  }
}

/** Statut HTTP refusé par le moteur. */
export class DownloadHttpError extends Error {
  constructor(readonly status: number) {
    super(`Le serveur audio a répondu avec le statut ${status}.`);
    this.name = 'DownloadHttpError';
  }
}

/**
 * Réponse audio inutilisable : statut partiel, type non audio ou taille
 * incohérente avec les octets réellement reçus.
 */
export class DownloadIntegrityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DownloadIntegrityError';
  }
}

/** Deux demandes incompatibles visent la même piste avec des URL différentes. */
export class DownloadTrackConflictError extends Error {
  constructor(
    readonly trackKey: string,
    readonly requestedUrl: string,
    readonly activeUrl: string,
  ) {
    super(`La piste ${trackKey} est déjà en cours avec une autre URL audio.`);
    this.name = 'DownloadTrackConflictError';
  }
}

/** Demande d'une piste, partagée entre les appels identiques. */
interface DownloadRequest {
  readonly trackKey: string;
  readonly audioUrl: string;
  /** Génération de la demande, pour ignorer les callbacks d'une demande caduque. */
  readonly generation: number;
  readonly promise: Promise<DownloadResult>;
  readonly resolve: (result: DownloadResult) => void;
  job: TransferJob | null;
  settled: boolean;
}

/**
 * Transfert réseau d'une URL.
 *
 * Plusieurs pistes (`trackKey`) peuvent s'abonner au même job : un seul
 * `fetch()` et une seule écriture de cache sont alors effectués.
 */
interface TransferJob {
  readonly audioUrl: string;
  readonly subscribers: Set<string>;
  /** Contrôleur de la tentative en cours, recréé à chaque reprise. */
  controller: AbortController;
  loaded: number;
  total: number | null;
  started: boolean;
  settled: boolean;
  /** Lecture en cours d'une entrée de cache, utile pour différer l'annulation. */
  cacheRead: Promise<TransferOutcome> | null;
  /** Écriture cache en cours, pour coordonner une suppression concurrente. */
  cacheWrite: Promise<void> | null;
  /** Annulation utilisateur demandée : ne jamais confondre avec un timeout. */
  cancelled: boolean;
  /** Timeout de la tentative en cours, positionné avant d'avorter. */
  timeoutError: DownloadTimeoutError | null;
  /** Numéro de la tentative en cours (1-based). */
  attempt: number;
  connectionTimer: ReturnType<typeof setTimeout> | null;
  streamTimer: ReturnType<typeof setTimeout> | null;
  retryTimer: ReturnType<typeof setTimeout> | null;
  /** Réveille un backoff en cours lors d'une annulation. */
  retryResolve: (() => void) | null;
}

/** Résultat interne d'un transfert, avant duplication par piste. */
type TransferOutcome =
  | { status: 'completed'; loaded: number; total: number | null; bytes: number }
  | {
      status: 'failed';
      loaded: number;
      total: number | null;
      error: unknown;
      /**
       * Preuve d'invalidité d'une entrée de cache (type non audio, corps vide,
       * taille incohérente). Absent pour une simple erreur de lecture, qui ne
       * prouve rien et ne doit jamais autoriser une suppression.
       */
      invalidCacheEntry?: true;
    }
  | { status: 'cancelled'; loaded: number; total: number | null };

/**
 * Moteur de téléchargement audio (B11.3).
 *
 * Responsabilités :
 * - télécharger une URL avec `fetch()` et lire le corps via `ReadableStream` ;
 * - exposer la progression en octets réellement reçus ;
 * - n'écrire dans Cache Storage qu'une fois le corps entièrement reçu ;
 * - réutiliser une entrée valide sans la réécrire ;
 * - retirer une entrée prouvée invalide pour permettre un nouveau téléchargement ;
 * - ne jamais supprimer une entrée sur une simple erreur de lecture, ni une
 *   entrée dont la propriété n'est pas démontrable ;
 * - limiter à `MAX_CONCURRENT_AUDIO_DOWNLOADS` transferts actifs ;
 * - mettre les autres demandes dans une file FIFO ;
 * - dédupliquer les demandes par `trackKey` et par `audioUrl` ;
 * - n'interrompre un transfert partagé que lorsque son dernier abonné annule.
 *
 * Limite inter-onglets : le pool de 3 et la file sont propres à chaque
 * instance, donc à chaque onglet. Deux onglets peuvent télécharger jusqu'à
 * 3 fichiers chacun. Cache API n'offre ni transaction ni compare-and-swap :
 * les vérifications avant `cache.put()` réduisent la fenêtre de course sans
 * fournir de garantie globale. Un verrou inter-onglets serait hors périmètre.
 */
@Injectable({
  providedIn: 'root',
})
export class AudioDownloadEngine {
  private readonly stateSignal = signal<DownloadState | null>(null);

  /** Demandes non terminées, indexées par `trackKey`. */
  private readonly requests = new Map<string, DownloadRequest>();

  /** Transferts non terminés, indexés par `audioUrl`. */
  private readonly jobs = new Map<string, TransferJob>();

  /** File FIFO des transferts en attente. */
  private readonly queue: TransferJob[] = [];

  /** Transferts effectivement démarrés, dans la limite du pool. */
  private readonly running = new Set<TransferJob>();

  /**
   * Jobs annulés dont l'URL n'est pas encore libérée.
   *
   * Une nouvelle demande sur cette URL doit attendre la libération du slot
   * plutôt que de rejoindre le job mourant.
   */
  private readonly draining = new Map<string, TransferJob>();

  /** Dernier état publié par piste, conservé après nettoyage des structures. */
  private readonly lastStates = new Map<string, DownloadState>();

  /** Dernière génération de demande par piste, tous états confondus. */
  private readonly trackGenerations = new Map<string, number>();

  private pumping = false;

  /** Dernier état connu, ou `null` avant tout transfert. */
  readonly state = this.stateSignal.asReadonly();

  /** Dernier état publié pour la piste demandée, ou `null` si inconnue. */
  stateFor(track: Pick<AudioTrack, 'library' | 'id'>): DownloadState | null {
    const state = this.lastStates.get(audioTrackKey(track));
    return state === undefined ? null : { ...state };
  }

  /**
   * Annule une demande, qu'elle soit en file ou active.
   *
   * Sans argument, annule toutes les demandes connues. Avec une piste, seule
   * cette piste est annulée : un transfert partagé par plusieurs URL continue
   * tant qu'au moins un abonné reste intéressé.
   *
   * Retourne `true` si au moins une annulation a été demandée.
   */
  cancel(track?: Pick<AudioTrack, 'library' | 'id'>): boolean {
    if (track !== undefined) {
      return this.cancelRequest(audioTrackKey(track));
    }

    let cancelled = false;

    for (const trackKey of [...this.requests.keys()]) {
      cancelled = this.cancelRequest(trackKey) || cancelled;
    }

    return cancelled;
  }

  /**
   * Attend la fin d'une écriture cache éventuellement en cours pour cette URL.
   *
   * Seule l'écriture est attendue, jamais le transfert réseau : si aucun
   * `cache.put` n'est en cours, la méthode rend la main immédiatement. Une
   * suppression doit l'appeler avant de retirer le fichier, sinon une écriture
   * tardive recréerait l'entrée après la suppression.
   */
  async whenCacheWriteSettled(audioUrl: string): Promise<void> {
    const writes: Promise<void>[] = [];

    for (const job of [this.jobs.get(audioUrl), this.draining.get(audioUrl)]) {
      if (job?.cacheWrite != null) {
        writes.push(job.cacheWrite);
      }
    }

    if (writes.length > 0) {
      await Promise.allSettled(writes);
    }
  }

  /**
   * Demande le téléchargement d'une piste.
   *
   * Une demande identique (même `trackKey`, même `audioUrl`) partage la
   * promesse existante. Un même `trackKey` avec une autre URL est un conflit :
   * la seconde demande échoue sans être fusionnée. Deux `trackKey` différents
   * partageant une URL partagent le transfert réseau.
   */
  download(track: AudioTrack): Promise<DownloadResult> {
    const trackKey = audioTrackKey(track);
    const current = this.requests.get(trackKey);

    if (current !== undefined) {
      if (current.audioUrl === track.audioUrl) {
        return current.promise;
      }

      return Promise.resolve({
        status: 'failed',
        trackKey,
        audioUrl: track.audioUrl,
        loaded: 0,
        total: null,
        error: new DownloadTrackConflictError(trackKey, track.audioUrl, current.audioUrl),
      });
    }

    const generation = (this.trackGenerations.get(trackKey) ?? 0) + 1;
    this.trackGenerations.set(trackKey, generation);

    let resolveResult!: (result: DownloadResult) => void;
    const promise = new Promise<DownloadResult>((resolve) => {
      resolveResult = resolve;
    });

    const request: DownloadRequest = {
      trackKey,
      audioUrl: track.audioUrl,
      generation,
      promise,
      resolve: resolveResult,
      job: null,
      settled: false,
    };

    this.requests.set(trackKey, request);
    this.publishState(trackKey, track.audioUrl, 'queued', 0, null);

    let job = this.jobs.get(track.audioUrl);

    if (job === undefined) {
      job = {
        audioUrl: track.audioUrl,
        controller: new AbortController(),
        subscribers: new Set<string>(),
        loaded: 0,
        total: null,
        started: false,
        settled: false,
        cacheRead: null,
        cacheWrite: null,
        cancelled: false,
        timeoutError: null,
        attempt: 0,
        connectionTimer: null,
        streamTimer: null,
        retryTimer: null,
        retryResolve: null,
      };
      this.jobs.set(track.audioUrl, job);
      this.queue.push(job);
    }

    job.subscribers.add(trackKey);
    request.job = job;

    // Un transfert identique est déjà actif : reprendre sa progression réelle
    // plutôt que repartir de zéro.
    if (job.started) {
      this.publishState(trackKey, job.audioUrl, 'downloading', job.loaded, job.total);
    }

    this.pump();

    return promise;
  }

  /** Démarre les transferts en file dans la limite du pool. */
  private pump(): void {
    if (this.pumping) {
      return;
    }

    this.pumping = true;

    try {
      while (this.running.size < MAX_CONCURRENT_AUDIO_DOWNLOADS && this.queue.length > 0) {
        // Ignorer une URL encore en drainage sans bloquer les jobs
        // indépendants placés derrière : la file reste FIFO entre jobs
        // éligibles, mais un job bloqué ne fige plus tout le monde.
        const index = this.queue.findIndex(
          (candidate) => !candidate.settled && !this.draining.has(candidate.audioUrl),
        );

        if (index === -1) {
          // Retirer les jobs déjà finalisés restants.
          for (let i = this.queue.length - 1; i >= 0; i -= 1) {
            if (this.queue[i].settled) {
              this.queue.splice(i, 1);
            }
          }
          break;
        }

        const [job] = this.queue.splice(index, 1);

        if (job.subscribers.size === 0) {
          this.finishJob(job, { status: 'cancelled', loaded: job.loaded, total: job.total });
          continue;
        }

        job.started = true;
        this.running.add(job);
        this.publishJob(job, 'downloading');
        void this.runJob(job);
      }
    } finally {
      this.pumping = false;
    }
  }

  /**
   * Exécute un job, avec reprises bornées dans le même slot.
   *
   * Chaque tentative repart d'un contrôleur neuf, de compteurs remis à zéro
   * et d'une nouvelle vérification du cache. Le job n'est finalisé qu'une
   * fois, à la fin de la dernière tentative ou sur annulation.
   */
  private async runJob(job: TransferJob): Promise<void> {
    for (let attempt = 1; attempt <= AUDIO_MAX_ATTEMPTS; attempt += 1) {
      if (job.settled) {
        return;
      }

      if (job.cancelled || job.subscribers.size === 0) {
        this.finishJob(job, { status: 'cancelled', loaded: job.loaded, total: job.total });
        return;
      }

      job.attempt = attempt;
      job.timeoutError = null;
      job.controller = new AbortController();
      job.loaded = 0;
      job.total = null;
      this.publishJob(job, 'downloading');

      try {
        const outcome = await this.runAttempt(job);
        this.finishJob(job, outcome);
        return;
      } catch (error) {
        // L'annulation utilisateur prime toujours sur un éventuel timeout :
        // c'est elle qui décide du statut `cancelled`.
        if (job.cancelled) {
          this.finishJob(job, { status: 'cancelled', loaded: job.loaded, total: job.total });
          return;
        }

        const failure = job.timeoutError ?? error;

        if (!isRetryable(failure) || attempt >= AUDIO_MAX_ATTEMPTS) {
          this.finishJob(job, {
            status: 'failed',
            loaded: job.loaded,
            total: job.total,
            error: failure,
          });
          return;
        }

        await this.waitForRetry(job, attempt);

        if (job.settled) {
          return;
        }

        if (job.cancelled || job.subscribers.size === 0) {
          this.finishJob(job, { status: 'cancelled', loaded: job.loaded, total: job.total });
          return;
        }
      } finally {
        this.clearAttemptTimers(job);
      }
    }
  }

  /** Exécute une tentative complète : cache, fetch, lecture et écriture. */
  private async runAttempt(job: TransferJob): Promise<TransferOutcome> {
    const { controller } = job;

    if (!this.isCacheSupported()) {
      throw new Error('Cache Storage indisponible.');
    }

    const cache = await caches.open(AUDIO_DOWNLOAD_CACHE_NAME);

    // Le fichier est déjà là : une entrée valide est réutilisée sans refetch.
    // Une entrée prouvée invalide (type non audio, corps vide, taille
    // incohérente) est retirée pour permettre un nouveau téléchargement. Une
    // simple erreur de lecture, elle, n'est pas une preuve d'invalidité et ne
    // mène donc jamais à une suppression.
    const existing = await cache.match(job.audioUrl);

    if (existing !== undefined) {
      const cached = await this.readCacheEntry(job, existing);

      if (cached.status !== 'failed' || cached.invalidCacheEntry !== true) {
        return cached;
      }

      // Le job est seul propriétaire de cette URL : les transferts sont
      // indexés par `audioUrl` et `pump()` ne démarre pas un job dont l'URL
      // est encore en drainage. Aucune écriture concurrente de la même URL ne
      // peut donc être écrasée ici.
      await cache.delete(job.audioUrl);
    }

    throwIfAborted(controller.signal);

    // Le timer couvre l'attente des en-têtes. Il est annulé dès que `fetch()`
    // se règle, succès ou échec.
    const connectionTimer = setTimeout(() => {
      if (job.settled || job.cancelled || job.controller !== controller) {
        return;
      }

      job.timeoutError = new DownloadTimeoutError('connection', AUDIO_CONNECT_TIMEOUT_MS);
      controller.abort();
    }, AUDIO_CONNECT_TIMEOUT_MS);

    job.connectionTimer = connectionTimer;

    let response: Response;

    try {
      // Encapsule les véritables erreurs réseau de `fetch()` dans
      // DownloadNetworkError pour une classification cohérente dans
      // isRetryable(). Les annulations (AbortError/AbortController) sont
      // préservées et ne déclenchent aucun retry.
      try {
        response = await fetch(job.audioUrl, { signal: controller.signal });
      } catch (error) {
        // Annulation volontaire : ne jamais l'encapsuler ni la retenter.
        // `controller.signal.aborted` couvre le cas où `fetch()` rejette avec
        // une erreur qui n'est pas explicitement nommée `AbortError`.
        if (controller.signal.aborted || isAbortError(error)) {
          throw error;
        }

        // Seules les véritables erreurs réseau de `fetch()` (un `TypeError`)
        // sont encapsulées dans `DownloadNetworkError`. Les autres erreurs
        // (TypeError générique, cache, quota, etc.) restent telles quelles et
        // ne sont donc jamais retentées.
        if (error instanceof TypeError) {
          throw new DownloadNetworkError('Échec de la requête réseau audio.', error);
        }

        throw error;
      }
    } finally {
      clearTimeout(connectionTimer);

      if (job.connectionTimer === connectionTimer) {
        job.connectionTimer = null;
      }
    }

    // Un timeout peut avoir été enregistré juste avant la résolution.
    if (job.timeoutError !== null) {
      throw job.timeoutError;
    }

    throwIfAborted(controller.signal);

    // `response.ok` couvre 206 : une réponse partielle ne doit jamais être
    // enregistrée comme un fichier audio complet.
    if (response.status === 206) {
      throw new DownloadIntegrityError('Réponse HTTP 206 partielle inattendue.');
    }

    if (response.status === 204) {
      throw new DownloadIntegrityError('Réponse HTTP 204 sans contenu audio.');
    }

    if (!response.ok) {
      throw new DownloadHttpError(response.status);
    }

    if (response.body === null) {
      throw new Error('La réponse audio ne contient aucun corps lisible.');
    }

    // Un portail captif ou une page d'erreur CDN répond souvent 200 en
    // `text/html` : refuser avant de consommer le corps.
    try {
      assertAudioContentType(response.headers);
    } catch (error) {
      void response.body.cancel().catch(() => undefined);
      throw error;
    }

    job.total = parseContentLength(response.headers.get('content-length'));
    this.publishJob(job, 'downloading');

    const headers = new Headers();
    const contentType = response.headers.get('content-type');

    if (contentType !== null) {
      headers.set('content-type', contentType);
    }

    const buffer = await this.readBody(job, controller, response.body, (received) => {
      job.loaded = received;
      this.publishJob(job, 'downloading');
    });

    throwIfAborted(controller.signal);

    if (job.timeoutError !== null) {
      throw job.timeoutError;
    }

    // Fenêtre d'écriture cache : une suppression concurrente doit attendre la
    // fin de `cache.put` avant de retirer le fichier, sinon une écriture
    // tardive recréerait une entrée orpheline.
    const endCacheWrite = this.beginCacheWrite(job);
    let existingAfterTransfer: Response | undefined;

    try {
      // Une autre opération a pu écrire cette URL pendant le transfert.
      // Dans ce cas, son entrée est complète : ne pas l'écraser.
      existingAfterTransfer = await cache.match(job.audioUrl);

      if (existingAfterTransfer === undefined) {
        // Le corps doit être non vide et correspondre à `Content-Length` quand
        // cette comparaison est fiable. Une réponse invalide ne doit jamais
        // remplacer une entrée de cache existante.
        const received = buffer.byteLength;
        assertNonEmptyBody(received);
        assertContentLengthMatches(response.headers, received, job.total);

        // Écriture atomique du point de vue de l'appelant : le cache ne reçoit
        // le média qu'une fois le flux entièrement consommé.
        await cache.put(job.audioUrl, new Response(buffer, { headers }));
      }
    } finally {
      endCacheWrite();
    }

    if (existingAfterTransfer !== undefined) {
      return this.readCacheEntry(job, existingAfterTransfer);
    }

    if (controller.signal.aborted) {
      // L'écriture ne peut pas être interrompue : ne jamais supprimer ou
      // remplacer une entrée dont la propriété n'est pas démontrable.
      throw abortError();
    }

    if (job.timeoutError !== null) {
      throw job.timeoutError;
    }

    return {
      status: 'completed',
      loaded: job.loaded,
      total: job.total,
      bytes: buffer.byteLength,
    };
  }

  /**
   * Lit une entrée de cache existante en exposant la promesse au chemin
   * d'annulation, puis retourne son résultat sans finaliser le job.
   */
  private async readCacheEntry(job: TransferJob, existing: Response): Promise<TransferOutcome> {
    const read = this.readCachedEntry(existing, job.controller.signal);
    job.cacheRead = read;

    try {
      return await read;
    } finally {
      job.cacheRead = null;
    }
  }

  /** Attend le backoff avant la tentative suivante, sans immobiliser le job. */
  private waitForRetry(job: TransferJob, failedAttempt: number): Promise<void> {
    const delay = retryDelayMs(failedAttempt);

    return new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        if (job.retryTimer === timer) {
          job.retryTimer = null;
        }

        if (job.retryResolve === resolve) {
          job.retryResolve = null;
        }

        resolve();
      }, delay);

      job.retryTimer = timer;
      job.retryResolve = resolve;
    });
  }

  /** Réveille immédiatement un backoff, notamment lors d'une annulation. */
  private wakeRetry(job: TransferJob): void {
    if (job.retryTimer !== null) {
      clearTimeout(job.retryTimer);
      job.retryTimer = null;
    }

    const resolve = job.retryResolve;
    job.retryResolve = null;
    resolve?.();
  }

  /** Annule les timers d'une tentative, sans toucher au backoff. */
  private clearAttemptTimers(job: TransferJob): void {
    if (job.connectionTimer !== null) {
      clearTimeout(job.connectionTimer);
      job.connectionTimer = null;
    }

    if (job.streamTimer !== null) {
      clearTimeout(job.streamTimer);
      job.streamTimer = null;
    }
  }

  /** Annule tous les timers du job, y compris un backoff en attente. */
  private clearAllTimers(job: TransferJob): void {
    this.clearAttemptTimers(job);
    this.wakeRetry(job);
  }

  /** Finalise une entrée de cache existante sans la modifier. */
  private async readCachedEntry(existing: Response, signal: AbortSignal): Promise<TransferOutcome> {
    const total = parseContentLength(existing.headers.get('content-length'));

    // Une entrée historique peut avoir été écrite avant la validation : elle
    // ne doit être considérée téléchargée que si son type est exploitable.
    try {
      assertAudioContentType(existing.headers);
    } catch (error) {
      return { status: 'failed', loaded: 0, total, error, invalidCacheEntry: true };
    }

    let bytes: number;

    try {
      bytes = (await existing.clone().blob()).size;
    } catch (error) {
      if (signal.aborted || isAbortError(error)) {
        return { status: 'cancelled', loaded: 0, total };
      }

      // L'entrée existe mais n'est pas lisible : ne pas annoncer un
      // téléchargement réussi et ne jamais supprimer l'entrée du cache.
      return { status: 'failed', loaded: 0, total, error };
    }

    // La lecture du Blob est asynchrone : une annulation survenue pendant
    // cette fenêtre doit être signalée sans toucher à l'entrée existante.
    if (signal.aborted) {
      return { status: 'cancelled', loaded: bytes, total };
    }

    try {
      assertNonEmptyBody(bytes);
      assertContentLengthMatches(existing.headers, bytes, total);
    } catch (error) {
      // L'entrée est prouvée inutilisable : elle pourra être retirée pour
      // laisser place à un nouveau téléchargement.
      return { status: 'failed', loaded: bytes, total, error, invalidCacheEntry: true };
    }

    return { status: 'completed', loaded: bytes, total, bytes };
  }

  /**
   * Ouvre la fenêtre d'écriture cache et retourne sa fonction de fermeture.
   *
   * La fenêtre est posée avant la vérification post-transfert afin qu'une
   * suppression concurrente ne puisse pas s'intercaler entre cette
   * vérification et `cache.put`.
   */
  private beginCacheWrite(job: TransferJob): () => void {
    let resolveWrite!: () => void;
    const write = new Promise<void>((resolve) => {
      resolveWrite = resolve;
    });

    job.cacheWrite = write;

    return () => {
      if (job.cacheWrite === write) {
        job.cacheWrite = null;
      }

      resolveWrite();
    };
  }

  /** Annule une demande précise et détache son abonnement au transfert. */
  private cancelRequest(trackKey: string): boolean {
    const request = this.requests.get(trackKey);

    if (request === undefined || request.settled) {
      return false;
    }

    request.settled = true;
    this.requests.delete(trackKey);

    const job = request.job;

    if (job !== null) {
      job.subscribers.delete(trackKey);
    }

    const loaded = job?.loaded ?? 0;
    const total = job?.total ?? null;
    const cacheRead = job?.cacheRead ?? null;

    this.publishState(trackKey, request.audioUrl, 'cancelled', loaded, total);

    if (cacheRead !== null) {
      // La taille réelle n'est connue qu'après la lecture du Blob : différer
      // le résultat sans jamais modifier l'entrée du cache.
      void cacheRead.then((outcome) => {
        // Une demande plus récente pour la même piste peut déjà exister :
        // l'ancien callback ne doit pas écraser son état, mais l'ancienne
        // promesse doit toujours être résolue.
        if (this.trackGenerations.get(trackKey) === request.generation) {
          this.publishState(trackKey, request.audioUrl, 'cancelled', outcome.loaded, outcome.total);
        }

        request.resolve({
          status: 'cancelled',
          trackKey,
          audioUrl: request.audioUrl,
          loaded: outcome.loaded,
          total: outcome.total,
        });
      });
    } else {
      request.resolve({
        status: 'cancelled',
        trackKey,
        audioUrl: request.audioUrl,
        loaded,
        total,
      });
    }

    // Ne jamais interrompre un transfert encore utile à un autre abonné.
    if (job !== null && !job.settled && job.subscribers.size === 0) {
      job.cancelled = true;

      if (job.started) {
        // Détacher immédiatement le job de son URL : une nouvelle demande
        // doit créer un nouveau job, jamais rejoindre celui qui s'annule.
        this.detachJob(job);
        this.draining.set(job.audioUrl, job);
        this.wakeRetry(job);
        job.controller.abort();
      } else {
        this.removeFromQueue(job);
        this.finishJob(job, { status: 'cancelled', loaded, total });
      }
    }

    return true;
  }

  /** Résout chaque abonné avec son propre résultat et libère le pool. */
  private finishJob(job: TransferJob, outcome: TransferOutcome): void {
    if (job.settled) {
      return;
    }

    job.settled = true;
    job.loaded = outcome.loaded;
    job.total = outcome.total;

    this.clearAllTimers(job);

    this.running.delete(job);
    this.removeFromQueue(job);

    this.detachJob(job);

    // Seul le job réellement en cours de drainage libère son URL : un job
    // remplaçant annulé avant démarrage ne doit pas lever ce verrou.
    if (this.draining.get(job.audioUrl) === job) {
      this.draining.delete(job.audioUrl);
    }

    const trackKeys = [...job.subscribers];
    job.subscribers.clear();

    for (const trackKey of trackKeys) {
      const request = this.requests.get(trackKey);

      if (request === undefined || request.job !== job || request.settled) {
        continue;
      }

      request.settled = true;
      this.requests.delete(trackKey);

      const error = outcome.status === 'failed' ? outcome.error : undefined;
      this.publishState(
        trackKey,
        job.audioUrl,
        outcome.status,
        outcome.loaded,
        outcome.total,
        error,
      );
      request.resolve(this.buildResult(trackKey, job.audioUrl, outcome));
    }

    this.pump();
  }

  private buildResult(
    trackKey: string,
    audioUrl: string,
    outcome: TransferOutcome,
  ): DownloadResult {
    switch (outcome.status) {
      case 'completed':
        return {
          status: 'completed',
          trackKey,
          audioUrl,
          loaded: outcome.loaded,
          total: outcome.total,
          bytes: outcome.bytes,
        };

      case 'failed':
        return {
          status: 'failed',
          trackKey,
          audioUrl,
          loaded: outcome.loaded,
          total: outcome.total,
          error: outcome.error,
        };

      case 'cancelled':
        return {
          status: 'cancelled',
          trackKey,
          audioUrl,
          loaded: outcome.loaded,
          total: outcome.total,
        };
    }
  }

  /**
   * Consomme le flux par chunks et signale chaque progression.
   *
   * Un timer d'inactivité est réarmé à chaque chunk : un transfert lent mais
   * qui progresse n'est jamais interrompu, alors qu'un flux silencieux l'est.
   */
  private async readBody(
    job: TransferJob,
    controller: AbortController,
    body: ReadableStream<Uint8Array>,
    onProgress: (loaded: number) => void,
  ): Promise<ArrayBuffer> {
    const signal = controller.signal;
    const reader = body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;
    let streamTimer: ReturnType<typeof setTimeout> | null = null;

    const clearStreamTimer = (): void => {
      if (streamTimer === null) {
        return;
      }

      clearTimeout(streamTimer);

      if (job.streamTimer === streamTimer) {
        job.streamTimer = null;
      }

      streamTimer = null;
    };

    const armStreamTimer = (): void => {
      clearStreamTimer();

      const timer = setTimeout(() => {
        if (job.settled || job.cancelled || job.controller !== controller) {
          return;
        }

        job.timeoutError = new DownloadTimeoutError('stream', AUDIO_STREAM_IDLE_TIMEOUT_MS);
        controller.abort();
      }, AUDIO_STREAM_IDLE_TIMEOUT_MS);

      streamTimer = timer;
      job.streamTimer = timer;
    };

    // `fetch()` annule normalement le flux via le signal, mais un faux flux
    // de test ou une implémentation partielle ne le fait pas toujours :
    // `reader.cancel()` garantit qu'une lecture en attente se dénoue.
    const onAbort = () => {
      void reader.cancel().catch(() => undefined);
    };

    // Un abandon survenu avant l'enregistrement du listener ne déclencherait
    // jamais l'événement : le vérifier dès l'entrée ferme cette course.
    if (signal.aborted) {
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
      throw abortError();
    }

    signal.addEventListener('abort', onAbort, { once: true });

    // Revérifier après l'enregistrement : l'abandon a pu se produire entre
    // les deux instructions.
    if (signal.aborted) {
      onAbort();
    }

    try {
      armStreamTimer();

      while (true) {
        let result: ReadableStreamReadResult<Uint8Array>;

        try {
          result = await reader.read();
        } catch (error) {
          if (signal.aborted || isAbortError(error)) {
            throw error;
          }

          // Une erreur de lecture est une erreur réseau réessayable, pas une
          // erreur d'intégrité du fichier.
          throw new DownloadNetworkError('Échec de lecture du flux audio.', error);
        }

        const { done, value } = result;

        if (done) {
          break;
        }

        // Un chunk vide reste une preuve d'activité du serveur.
        armStreamTimer();

        if (value === undefined || value.byteLength === 0) {
          continue;
        }

        // Copie défensive : le buffer du chunk peut être partagé ou réutilisé
        // par l'implémentation du flux.
        chunks.push(new Uint8Array(value));
        loaded += value.byteLength;
        onProgress(loaded);
      }
    } finally {
      clearStreamTimer();
      signal.removeEventListener('abort', onAbort);
      reader.releaseLock();
    }

    throwIfAborted(signal);

    if (job.timeoutError !== null) {
      throw job.timeoutError;
    }

    const bytes = new Uint8Array(loaded);
    let offset = 0;

    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }

    return bytes.buffer;
  }

  /** Publie la progression d'un transfert à tous ses abonnés. */
  private publishJob(job: TransferJob, phase: 'downloading'): void {
    for (const trackKey of job.subscribers) {
      this.publishState(trackKey, job.audioUrl, phase, job.loaded, job.total);
    }
  }

  /** Enregistre le dernier état d'une piste, même après nettoyage du job. */
  private publishState(
    trackKey: string,
    audioUrl: string,
    phase: DownloadState['phase'],
    loaded: number,
    total: number | null,
    error?: unknown,
  ): void {
    const state: DownloadState = {
      trackKey,
      audioUrl,
      phase,
      loaded,
      total,
      ...(error !== undefined ? { error } : {}),
    };

    this.lastStates.set(trackKey, state);
    this.stateSignal.set(state);
  }

  /** Retire un job de l'index par URL sans toucher à un éventuel remplaçant. */
  private detachJob(job: TransferJob): void {
    if (this.jobs.get(job.audioUrl) === job) {
      this.jobs.delete(job.audioUrl);
    }
  }

  private removeFromQueue(job: TransferJob): void {
    const index = this.queue.indexOf(job);

    if (index !== -1) {
      this.queue.splice(index, 1);
    }
  }

  private isCacheSupported(): boolean {
    return typeof caches !== 'undefined' && typeof caches.open === 'function';
  }
}

/** Types non `audio/*` acceptés comme média téléchargeable. */
const AUDIO_CONTENT_TYPES = new Set([
  'application/octet-stream',
  'binary/octet-stream',
  'application/ogg',
]);

/** Refuse un type MIME qui ne peut pas être un fichier audio. */
function assertAudioContentType(headers: Headers): void {
  const raw = headers.get('content-type');

  // Absence de type : aucune preuve d'invalidité, compatibilité avec les
  // serveurs qui n'annoncent pas de `Content-Type`.
  if (raw === null) {
    return;
  }

  const type = (raw.split(';', 1)[0] ?? '').trim().toLowerCase();

  // On rejette le cas où le type est exactement "audio/" sans sous-type.
  if (type === 'audio/') {
    throw new DownloadIntegrityError('Type de contenu audio incomplet.');
  }

  if (type.startsWith('audio/') || AUDIO_CONTENT_TYPES.has(type)) {
    return;
  }

  throw new DownloadIntegrityError(
    type === '' ? 'Type de contenu vide.' : `Type de contenu non audio : ${type}.`,
  );
}

/** Refuse un corps audio vide. */
function assertNonEmptyBody(bytes: number): void {
  if (bytes === 0) {
    throw new DownloadIntegrityError('La réponse audio est vide (0 octet).');
  }
}

/**
 * Compare les octets reçus à `Content-Length`.
 *
 * La comparaison n'est fiable que si le navigateur expose les octets bruts.
 * Avec `Content-Encoding` (`gzip`, `br`, ...), la taille annoncée porte sur
 * le corps compressé alors que `ReadableStream` expose le corps décompressé :
 * une différence est alors normale et ne doit pas invalider le fichier.
 */
function assertContentLengthMatches(headers: Headers, loaded: number, total: number | null): void {
  if (total === null || !isRawContentLength(headers)) {
    return;
  }

  if (loaded !== total) {
    throw new DownloadIntegrityError(
      `Taille audio incohérente : ${loaded} octet(s) reçu(s) pour ${total} annoncé(s).`,
    );
  }
}

/** Indique si `Content-Length` décrit les octets exposés par le navigateur. */
function isRawContentLength(headers: Headers): boolean {
  const encoding = headers.get('content-encoding');

  if (encoding === null) {
    return true;
  }

  return encoding.trim().toLowerCase() === 'identity';
}

/** Analyse `Content-Length` sans inventer de total. */
function parseContentLength(value: string | null): number | null {
  if (value === null) {
    return null;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

/**
 * Valide un média audio déjà stocké (en-têtes d'origine + corps lu).
 *
 * Réutilise exactement les règles du moteur : type exploitable, corps non vide
 * et `Content-Length` cohérent lorsqu'il est fiable. Lève
 * `DownloadIntegrityError` si l'entrée est prouvée invalide. Une absence de
 * `Content-Type` reste acceptée (aucune preuve d'invalidité).
 */
export function assertStoredAudio(blob: Blob, headers: Headers): void {
  assertAudioContentType(headers);
  assertNonEmptyBody(blob.size);
  assertContentLengthMatches(headers, blob.size, parseContentLength(headers.get('content-length')));
}

/**
 * Indique si une erreur justifie une nouvelle tentative.
 *
 * Les erreurs d'intégrité, les autres 4xx, les annulations et les erreurs
 * de cache/quota ne sont jamais réessayées.
 */
function isRetryable(error: unknown): boolean {
  if (error instanceof DownloadTimeoutError || error instanceof DownloadNetworkError) {
    return true;
  }

  if (error instanceof DownloadHttpError) {
    return error.status === 408 || error.status === 429 || error.status >= 500;
  }

  // Ne retente jamais les TypeError génériques, les erreurs Cache Storage
  // ni les erreurs non classées. Seuls DownloadNetworkError explicites,
  // DownloadTimeoutError et les HTTP 408/429/5xx sont retryables.
  return false;
}

/** Backoff entre deux tentatives : 500 ms, puis 1 500 ms. */
function retryDelayMs(failedAttempt: number): number {
  return Math.min(AUDIO_RETRY_BASE_DELAY_MS * 3 ** (failedAttempt - 1), AUDIO_RETRY_MAX_DELAY_MS);
}

/** Lève une erreur d'annulation standard. */
function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw abortError();
  }
}

/** Construit une erreur dont le nom est `AbortError`, sans dépendre de `DOMException`. */
function abortError(): Error {
  const error = new Error('Téléchargement audio annulé.');
  error.name = 'AbortError';
  return error;
}

function isAbortError(error: unknown): boolean {
  return (error as { name?: string } | null)?.name === 'AbortError';
}
