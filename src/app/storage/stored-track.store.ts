import { audioTrackKey } from '../model/audio-track.model';
import { StoredTrack, StoredTrackCollection } from '../model/stored-track.model';
import { toStoredTrackFromLegacyPreche } from './stored-track.mapper';
import { isStoredTrackCollection, partitionLegacyPrecheList } from './stored-track.validators';

/** Nature de la donnée trouvée sous la clé de stockage. */
export type StoredTrackStorageState =
  'missing' | 'current' | 'legacy' | 'corrupt' | 'invalid' | 'unknown-version' | 'unavailable';

/** Raison pour laquelle une donnée a été placée en quarantaine. */
export type StoredTrackQuarantineReason =
  | 'invalid-legacy'
  | 'duplicate'
  | 'corrupt-json'
  | 'invalid-structure'
  | 'unknown-version'
  | 'stale-backup'
  | 'orphan-backup';

/** Entrée conservée dans la clé de quarantaine. */
export interface StoredTrackQuarantineEntry {
  /** Cause du rejet, de l'écartement ou de la récupération. */
  reason: StoredTrackQuarantineReason;

  /** Donnée d'origine, conservée telle quelle. */
  value: unknown;
}

/** Résultat de la lecture d'une clé de stockage. */
export interface StoredTrackReadResult {
  /** Nature de la donnée trouvée. */
  state: StoredTrackStorageState;

  /** Collection toujours valide, éventuellement vide. */
  collection: StoredTrackCollection;

  /** Entrées legacy invalides, dans leur ordre d'origine. */
  rejected: unknown[];

  /** Entrées écartées parce que leur `audioTrackKey()` était déjà présente. */
  duplicates: StoredTrack[];

  /** Contenu brut de la clé, utile pour la quarantaine et le diagnostic. */
  raw: string | null;

  /** Erreur d'accès au stockage, uniquement pour l'état `unavailable`. */
  error?: unknown;
}

/** Résultat d'une tentative de migration. */
export type StoredTrackMigrationOutcome =
  'unchanged' | 'migrated' | 'normalized' | 'recovered' | 'preserved' | 'failed';

/** État de la quarantaine après une opération. */
export interface StoredTrackQuarantineStatus {
  /** Toutes les entrées demandées sont présentes dans la quarantaine. */
  satisfied: boolean;

  /** Une écriture a réellement eu lieu. */
  written: boolean;

  /** Erreur de lecture, d'écriture ou de vérification de la quarantaine. */
  error?: unknown;
}

/** État de la sauvegarde temporaire après une opération. */
export interface StoredTrackBackupStatus {
  /** Clé de sauvegarde utilisée. */
  key: string;

  /** Un backup existait avant l'opération. */
  existed: boolean;

  /** Un backup est encore présent après l'opération. */
  present: boolean;

  /** Erreur de lecture, d'écriture, de suppression ou de vérification. */
  error?: unknown;
}

/** État d'une tentative de restauration du contenu d'origine. */
export interface StoredTrackRestoreStatus {
  /** Une restauration a été tentée. */
  attempted: boolean;

  /** La restauration a réussi et a été vérifiée par relecture. */
  succeeded: boolean;

  /** Erreur de restauration ou de vérification. */
  error?: unknown;
}

/** Résultat détaillé d'une migration. */
export interface StoredTrackMigrationResult {
  /** `unchanged` : rien à faire ; `migrated` : legacy converti ; `normalized` : doublons v2 retirés ; `recovered` : backup orphelin restauré ou traité ; `preserved` : donnée non exploitable conservée en quarantaine ; `failed` : écriture, quarantaine ou restauration en échec. */
  outcome: StoredTrackMigrationOutcome;

  /** Collection valide connue après l'opération. */
  collection: StoredTrackCollection;

  /** Entrées invalides rencontrées. */
  rejected: unknown[];

  /** Entrées écartées pour cause de doublon. */
  duplicates: StoredTrack[];

  /** Clé de quarantaine associée à la clé d'origine. */
  quarantineKey: string;

  /** État de la quarantaine après l'opération. */
  quarantine: StoredTrackQuarantineStatus;

  /** État de la sauvegarde temporaire après l'opération. */
  backup: StoredTrackBackupStatus;

  /** État de la restauration, uniquement lorsqu'une restauration a été tentée. */
  restore?: StoredTrackRestoreStatus;

  /** Erreur principale à l'origine d'un résultat `failed` ou incomplet. */
  error?: unknown;
}

/** Erreur de stockage ou de validation d'une collection. */
export class StoredTrackStorageError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message, { cause });
    this.name = 'StoredTrackStorageError';
  }
}

/** Contenu exploitable ou non d'un backup orphelin. */
type StoredTrackBackupContent =
  | {
      kind: 'valid';
      collection: StoredTrackCollection;
      entries: StoredTrackQuarantineEntry[];
      rejected: unknown[];
      duplicates: StoredTrack[];
    }
  | { kind: 'empty' }
  | { kind: 'invalid' };

/** Structure interne de la clé de quarantaine. */
interface StoredTrackQuarantine {
  version: 1;
  sourceKey: string;
  entries: StoredTrackQuarantineEntry[];
}

const QUARANTINE_REASONS: readonly StoredTrackQuarantineReason[] = [
  'invalid-legacy',
  'duplicate',
  'corrupt-json',
  'invalid-structure',
  'unknown-version',
  'stale-backup',
  'orphan-backup',
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isQuarantineEntry(value: unknown): value is StoredTrackQuarantineEntry {
  if (!isRecord(value)) return false;

  return (
    QUARANTINE_REASONS.includes(value['reason'] as StoredTrackQuarantineReason) && 'value' in value
  );
}

function isQuarantine(value: unknown): value is StoredTrackQuarantine {
  if (!isRecord(value)) return false;
  if (value['version'] !== 1) return false;
  if (typeof value['sourceKey'] !== 'string') return false;
  if (!Array.isArray(value['entries'])) return false;

  return Array.from(value['entries']).every(isQuarantineEntry);
}

/** Signature stable utilisée pour ne pas dupliquer une entrée de quarantaine. */
function quarantineSignature(entry: StoredTrackQuarantineEntry): string {
  return `${entry.reason}:${JSON.stringify(entry.value) ?? 'undefined'}`;
}

/** Sépare les pistes uniques des doublons selon `audioTrackKey()`. */
function dedupeStoredTracks(items: readonly StoredTrack[]): {
  items: StoredTrack[];
  duplicates: StoredTrack[];
} {
  const seen = new Set<string>();
  const unique: StoredTrack[] = [];
  const duplicates: StoredTrack[] = [];

  for (const item of items) {
    const key = audioTrackKey(item.track);

    if (seen.has(key)) {
      duplicates.push(item);
      continue;
    }

    seen.add(key);
    unique.push(item);
  }

  return { items: unique, duplicates };
}

function emptyCollection(): StoredTrackCollection {
  return { version: 2, items: [] };
}

/**
 * Stockage générique et versionné d'une collection de `StoredTrack`.
 *
 * Le store ne connaît ni les favoris ni les téléchargements : il reçoit sa clé
 * en paramètre et peut donc être réutilisé par plusieurs services. Il accepte
 * en lecture l'ancien format `Preche[]` et ne produit jamais autre chose
 * qu'une `StoredTrackCollection` version 2 valide en écriture.
 *
 * Les données invalides ne sont jamais supprimées : elles sont copiées dans
 * une clé de quarantaine déterministe (`<clé>:quarantine`) avant tout
 * remplacement. Un backup temporaire (`<clé>:backup`) protège le contenu
 * d'origine pendant l'écriture. La migration reste idempotente : une seconde
 * exécution sur une collection déjà versionnée ne réécrit rien.
 *
 * Limites de `localStorage` : les écritures sont atomiques par clé, mais il
 * n'existe aucune transaction multi-clés. Une interruption entre deux écritures
 * peut donc laisser un backup ou une quarantaine temporairement désynchronisés.
 * Le store détecte et répare ces résidus à la prochaine migration.
 */
export class StoredTrackStore {
  constructor(
    private readonly storageKey: string,
    private readonly storage?: Storage,
  ) {}

  /** Clé d'origine du store. */
  get key(): string {
    return this.storageKey;
  }

  /** Clé de quarantaine, dérivée de façon déterministe de la clé d'origine. */
  get quarantineKey(): string {
    return `${this.storageKey}:quarantine`;
  }

  /** Clé de sauvegarde temporaire utilisée pendant une migration. */
  get backupKey(): string {
    return `${this.storageKey}:backup`;
  }

  /**
   * Indique si un backup est présent, sans lire son contenu.
   *
   * `known` vaut `false` lorsque le stockage lui-même est inaccessible : dans
   * ce cas, l'absence de backup ne peut pas être affirmée.
   */
  readBackupPresence(): { present: boolean; known: boolean } {
    try {
      const raw = this.target.getItem(this.backupKey);
      return { present: raw !== null, known: true };
    } catch {
      return { present: false, known: false };
    }
  }

  /** Stockage effectif, résolu à l'usage pour ne pas dépendre du constructeur. */
  private get target(): Storage {
    return this.storage ?? localStorage;
  }

  /**
   * Lit la clé sans jamais la modifier.
   *
   * Une collection version 2 valide est retournée telle quelle, après
   * déduplication. Un tableau contenant au moins une entrée valide est
   * interprété comme l'ancien format `Preche[]`. Un tableau non vide sans
   * aucune entrée valide est classé `invalid` et laissé intact.
   */
  load(): StoredTrackReadResult {
    let raw: string | null;

    try {
      raw = this.target.getItem(this.storageKey);
    } catch (error) {
      return {
        state: 'unavailable',
        collection: emptyCollection(),
        rejected: [],
        duplicates: [],
        raw: null,
        error,
      };
    }

    if (raw === null) {
      return {
        state: 'missing',
        collection: emptyCollection(),
        rejected: [],
        duplicates: [],
        raw: null,
      };
    }

    let parsed: unknown;

    try {
      parsed = JSON.parse(raw);
    } catch {
      return {
        state: 'corrupt',
        collection: emptyCollection(),
        rejected: [],
        duplicates: [],
        raw,
      };
    }

    if (Array.isArray(parsed)) {
      return this.readLegacy(parsed, raw);
    }

    if (isRecord(parsed) && 'version' in parsed && parsed['version'] !== 2) {
      return {
        state: 'unknown-version',
        collection: emptyCollection(),
        rejected: [],
        duplicates: [],
        raw,
      };
    }

    if (!isStoredTrackCollection(parsed)) {
      return {
        state: 'invalid',
        collection: emptyCollection(),
        rejected: [],
        duplicates: [],
        raw,
      };
    }

    const { items, duplicates } = dedupeStoredTracks(parsed.items);

    return {
      state: 'current',
      collection: { version: 2, items },
      rejected: [],
      duplicates,
      raw,
    };
  }

  /**
   * Écrit une collection version 2 valide.
   *
   * Une écriture n'est autorisée que si aucun backup n'est présent et si la
   * clé est absente ou contient déjà une collection version 2 valide sans
   * doublon. Toute autre donnée doit d'abord être migrée : cela empêche
   * `save()` d'écraser silencieusement un legacy, un contenu corrompu, une
   * structure invalide, une version inconnue ou un backup non réconcilié.
   */
  save(collection: StoredTrackCollection): StoredTrackCollection {
    let backupRaw: string | null;

    try {
      backupRaw = this.target.getItem(this.backupKey);
    } catch (error) {
      throw new StoredTrackStorageError('Stockage inaccessible : écriture refusée.', error);
    }

    if (backupRaw !== null) {
      throw new StoredTrackStorageError(
        'Écriture refusée : un backup existe ; migrer avant d’écrire.',
      );
    }

    const read = this.load();

    if (read.state === 'unavailable') {
      throw new StoredTrackStorageError('Stockage inaccessible : écriture refusée.', read.error);
    }

    if (read.state !== 'missing' && read.state !== 'current') {
      throw new StoredTrackStorageError(
        `Écriture refusée : une migration est requise avant de remplacer une donnée ${read.state}.`,
      );
    }

    if (read.duplicates.length > 0) {
      throw new StoredTrackStorageError(
        'Écriture refusée : la collection existante contient des doublons ; migrer avant d’écrire.',
      );
    }

    if (!isStoredTrackCollection(collection)) {
      throw new StoredTrackStorageError(
        'Collection invalide : seule une StoredTrackCollection version 2 peut être écrite.',
      );
    }

    const { items } = dedupeStoredTracks(collection.items);
    const normalized: StoredTrackCollection = { version: 2, items };

    this.target.setItem(this.storageKey, JSON.stringify(normalized));

    return normalized;
  }

  /**
   * Migre ou répare la clé sans perte silencieuse.
   *
   * - un legacy valide est converti ;
   * - des doublons v2 sont normalisés ;
   * - un backup orphelin valide est restauré dans la clé principale, puis
   *   supprimé après vérification ;
   * - un backup vide ou invalide est copié en quarantaine puis supprimé ;
   * - une donnée non exploitable est conservée à la fois sous sa clé
   *   d'origine et dans la quarantaine ;
   * - une écriture legacy n'est validée qu'après relecture ; en cas d'échec,
   *   le contenu d'origine est restauré et vérifié.
   */
  migrate(): StoredTrackMigrationResult {
    const read = this.load();

    switch (read.state) {
      case 'missing':
      case 'current':
        return this.migrateCurrentOrMissing(read);

      case 'legacy':
        return this.migrateLegacy(read);

      case 'corrupt':
      case 'invalid':
      case 'unknown-version':
        return this.preserve(read);

      case 'unavailable':
        return this.failed(
          read,
          this.emptyQuarantineStatus(),
          this.backupStatus(false, true, read.error),
          read.error,
        );
    }
  }

  private readLegacy(parsed: unknown[], raw: string): StoredTrackReadResult {
    const partition = partitionLegacyPrecheList(parsed);

    if (!partition) {
      return {
        state: 'invalid',
        collection: emptyCollection(),
        rejected: [],
        duplicates: [],
        raw,
      };
    }

    if (parsed.length > 0 && partition.valid.length === 0) {
      return {
        state: 'invalid',
        collection: emptyCollection(),
        rejected: partition.rejected,
        duplicates: [],
        raw,
      };
    }

    const converted = partition.valid.map(toStoredTrackFromLegacyPreche);
    const { items, duplicates } = dedupeStoredTracks(converted);

    return {
      state: 'legacy',
      collection: { version: 2, items },
      rejected: partition.rejected,
      duplicates,
      raw,
    };
  }

  /**
   * Traite une clé absente ou déjà versionnée.
   *
   * Lorsque la clé principale est absente et qu'un backup existe, le backup
   * est d'abord validé puis restauré dans la clé principale. Le backup n'est
   * supprimé qu'après une écriture et une relecture réussies. Si la clé
   * principale contient déjà une collection version 2, elle reste prioritaire :
   * le backup est seulement copié en quarantaine puis supprimé. Les doublons
   * v2 sont ensuite normalisés.
   */
  private migrateCurrentOrMissing(read: StoredTrackReadResult): StoredTrackMigrationResult {
    let existing: string | null;

    try {
      existing = this.target.getItem(this.backupKey);
    } catch (error) {
      return this.failed(
        read,
        this.emptyQuarantineStatus(),
        this.backupStatus(false, true, error),
        error,
      );
    }

    if (existing === null) {
      if (read.state === 'missing' || read.duplicates.length === 0) {
        return this.result(
          'unchanged',
          read,
          this.emptyQuarantineStatus(),
          this.backupStatus(false, false),
        );
      }

      return this.persistCollection(
        read,
        read.collection,
        this.duplicateEntries(read.duplicates),
        'normalized',
      );
    }

    if (read.state === 'missing') {
      return this.recoverMissingFromBackup(read, existing);
    }

    return this.recoverOrphanBackup(read, existing);
  }

  /**
   * Restaure un backup orphelin dans une clé principale absente.
   *
   * Seul un backup non vide et entièrement exploitable est restauré. Un backup
   * vide, illisible ou structurellement invalide est copié en quarantaine
   * puis supprimé sans écrire de collection vide dans la clé principale. En
   * cas d'échec d'écriture ou de relecture, le backup est conservé et la clé
   * principale est remise dans son état initial.
   */
  private recoverMissingFromBackup(
    read: StoredTrackReadResult,
    backupRaw: string,
  ): StoredTrackMigrationResult {
    const content = this.parseBackup(backupRaw);

    if (content.kind !== 'valid') {
      return this.preserveOrphanBackup(read, backupRaw);
    }

    const quarantine = this.quarantine(content.entries);

    if (!quarantine.satisfied) {
      return this.failed(read, quarantine, this.backupStatus(true, true), quarantine.error);
    }

    const serialized = JSON.stringify(content.collection);
    let mainWritten = false;

    try {
      this.target.setItem(this.storageKey, serialized);
      mainWritten = true;
      this.verifyCollection(content.collection);
    } catch (error) {
      const restore = this.restoreMissing(mainWritten);
      return this.failed(read, quarantine, this.backupStatus(true, true), error, restore);
    }

    const backup = this.removeBackup(true);

    return this.result(
      'recovered',
      {
        ...read,
        collection: content.collection,
        rejected: content.rejected,
        duplicates: content.duplicates,
      },
      quarantine,
      backup,
      backup.present ? backup.error : undefined,
      { attempted: true, succeeded: true },
    );
  }

  /**
   * Traite un backup présent alors que la clé principale contient déjà une
   * collection version 2 : la clé principale reste prioritaire et le backup
   * est copié en quarantaine avant d'être supprimé.
   */
  private recoverOrphanBackup(
    read: StoredTrackReadResult,
    backupRaw: string,
  ): StoredTrackMigrationResult {
    const quarantine = this.quarantine([{ reason: 'orphan-backup', value: backupRaw }]);

    if (!quarantine.satisfied) {
      return this.failed(read, quarantine, this.backupStatus(true, true), quarantine.error);
    }

    const backup = this.removeBackup(true);

    if (backup.present || read.duplicates.length === 0) {
      return this.result('recovered', read, quarantine, backup, backup.error);
    }

    const normalized = this.persistCollection(
      read,
      read.collection,
      this.duplicateEntries(read.duplicates),
      'normalized',
    );

    return {
      ...normalized,
      backup: { ...normalized.backup, existed: true },
    };
  }

  /**
   * Conserve un backup vide ou invalide en quarantaine sans prétendre l'avoir
   * restauré. La clé principale reste absente et aucune collection vide n'est
   * écrite.
   */
  private preserveOrphanBackup(
    read: StoredTrackReadResult,
    backupRaw: string,
  ): StoredTrackMigrationResult {
    const quarantine = this.quarantine([{ reason: 'orphan-backup', value: backupRaw }]);

    if (!quarantine.satisfied) {
      return this.failed(read, quarantine, this.backupStatus(true, true), quarantine.error);
    }

    const backup = this.removeBackup(true);

    return this.result(
      'preserved',
      read,
      quarantine,
      backup,
      backup.present ? backup.error : undefined,
    );
  }

  /**
   * Analyse le contenu d'un backup sans jamais le modifier.
   *
   * Un tableau legacy est converti entrée par entrée : les entrées valides
   * forment la collection restaurée, les entrées invalides et les doublons
   * sont signalés pour la quarantaine. Une collection version 2 valide est
   * reprise telle quelle après déduplication. Un backup vide est distingué
   * d'un backup invalide pour ne jamais écrire une collection vide à la place
   * d'une donnée récupérable.
   */
  private parseBackup(raw: string): StoredTrackBackupContent {
    let parsed: unknown;

    try {
      parsed = JSON.parse(raw);
    } catch {
      return { kind: 'invalid' };
    }

    if (Array.isArray(parsed)) {
      const partition = partitionLegacyPrecheList(parsed);

      if (!partition || (parsed.length > 0 && partition.valid.length === 0)) {
        return { kind: 'invalid' };
      }

      const converted = partition.valid.map(toStoredTrackFromLegacyPreche);
      const { items, duplicates } = dedupeStoredTracks(converted);
      const entries: StoredTrackQuarantineEntry[] = [
        ...partition.rejected.map((value) => ({ reason: 'invalid-legacy' as const, value })),
        ...this.duplicateEntries(duplicates),
      ];

      if (items.length === 0) {
        return { kind: 'empty' };
      }

      return {
        kind: 'valid',
        collection: { version: 2, items },
        entries,
        rejected: partition.rejected,
        duplicates,
      };
    }

    if (isStoredTrackCollection(parsed)) {
      const { items, duplicates } = dedupeStoredTracks(parsed.items);

      if (items.length === 0) {
        return { kind: 'empty' };
      }

      return {
        kind: 'valid',
        collection: { version: 2, items },
        entries: this.duplicateEntries(duplicates),
        rejected: [],
        duplicates,
      };
    }

    return { kind: 'invalid' };
  }

  private migrateLegacy(read: StoredTrackReadResult): StoredTrackMigrationResult {
    const entries: StoredTrackQuarantineEntry[] = [
      ...read.rejected.map((value) => ({ reason: 'invalid-legacy' as const, value })),
      ...this.duplicateEntries(read.duplicates),
    ];

    return this.persistCollection(read, read.collection, entries, 'migrated');
  }

  /**
   * Écrit une collection après avoir protégé l'original.
   *
   * La quarantaine est vérifiée avant toute écriture. Un backup préexistant
   * différent est d'abord copié en quarantaine. Après écriture, la collection
   * est relue et comparée ; en cas d'échec, l'original est restauré et vérifié.
   */
  private persistCollection(
    read: StoredTrackReadResult,
    collection: StoredTrackCollection,
    entries: StoredTrackQuarantineEntry[],
    successOutcome: 'migrated' | 'normalized',
  ): StoredTrackMigrationResult {
    const raw = read.raw;

    if (raw === null) {
      return this.failed(
        read,
        this.emptyQuarantineStatus(),
        this.backupStatus(false, false),
        new StoredTrackStorageError('Contenu introuvable pendant la migration.'),
      );
    }

    const quarantine = this.quarantine(entries);

    if (!quarantine.satisfied) {
      return this.failed(read, quarantine, this.readBackupStatus(), quarantine.error);
    }

    let existingBackup: string | null;

    try {
      existingBackup = this.target.getItem(this.backupKey);
    } catch (error) {
      return this.failed(read, quarantine, this.backupStatus(false, true, error), error);
    }

    const prepared = this.prepareBackup(raw, existingBackup);

    if (prepared.error !== undefined) {
      return this.failed(read, quarantine, prepared.status, prepared.error);
    }

    const serialized = JSON.stringify(collection);
    let mainWritten = false;

    try {
      this.target.setItem(this.storageKey, serialized);
      mainWritten = true;
      this.verifyCollection(collection);
    } catch (error) {
      if (!mainWritten) {
        const backup = this.removeBackup(prepared.status.existed);
        return this.failed(read, quarantine, backup, error);
      }

      const restore = this.restore(raw);

      if (restore.succeeded) {
        const backup = this.removeBackup(prepared.status.existed);
        return this.failed(read, quarantine, backup, error, restore);
      }

      return this.failed(
        read,
        quarantine,
        this.readBackupStatus(prepared.status.existed),
        error,
        restore,
      );
    }

    const backup = this.removeBackup(prepared.status.existed);

    return this.result(
      successOutcome,
      read,
      quarantine,
      backup,
      backup.present ? backup.error : undefined,
    );
  }

  /**
   * Prépare le backup sans jamais écraser une sauvegarde non réconciliée.
   *
   * Un backup identique au contenu courant est réutilisé. Un backup différent
   * est d'abord copié et vérifié en quarantaine. Si cette préservation échoue,
   * la migration est interrompue et le backup existant reste intact.
   */
  private prepareBackup(
    raw: string,
    existing: string | null,
  ): { status: StoredTrackBackupStatus; error?: unknown } {
    if (existing === raw) {
      return { status: this.backupStatus(true, true) };
    }

    if (existing !== null) {
      const preserved = this.quarantine([{ reason: 'stale-backup', value: existing }]);

      if (!preserved.satisfied) {
        return {
          status: this.backupStatus(true, true, preserved.error),
          error: preserved.error,
        };
      }
    }

    try {
      this.target.setItem(this.backupKey, raw);

      const verified = this.target.getItem(this.backupKey);

      if (verified !== raw) {
        const error = new StoredTrackStorageError(
          'Sauvegarde non vérifiée : le backup relu diffère du contenu d’origine.',
        );

        return { status: this.backupStatus(existing !== null, true, error), error };
      }
    } catch (error) {
      return {
        status: this.backupStatus(existing !== null, existing !== null, error),
        error,
      };
    }

    return { status: this.backupStatus(existing !== null, true) };
  }

  /** Vérifie que la collection écrite est relisible et strictement identique. */
  private verifyCollection(expected: StoredTrackCollection): void {
    const raw = this.target.getItem(this.storageKey);

    if (raw === null) {
      throw new StoredTrackStorageError('Collection absente après écriture.');
    }

    let parsed: unknown;

    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      throw new StoredTrackStorageError('Collection illisible après écriture.', error);
    }

    if (!isStoredTrackCollection(parsed)) {
      throw new StoredTrackStorageError('Collection invalide après écriture.');
    }

    if (JSON.stringify(parsed) !== JSON.stringify(expected)) {
      throw new StoredTrackStorageError('Collection écrite différente de la collection attendue.');
    }
  }

  /**
   * Restaure le contenu d'origine puis le relit pour vérifier l'écriture.
   *
   * Une restauration n'est déclarée réussie que si la relecture renvoie
   * exactement le contenu d'origine.
   */
  private restore(raw: string): StoredTrackRestoreStatus {
    try {
      this.target.setItem(this.storageKey, raw);
      const restored = this.target.getItem(this.storageKey);

      if (restored !== raw) {
        return {
          attempted: true,
          succeeded: false,
          error: new StoredTrackStorageError(
            'Restauration non vérifiée : le contenu relu diffère de l’original.',
          ),
        };
      }

      return { attempted: true, succeeded: true };
    } catch (error) {
      return { attempted: true, succeeded: false, error };
    }
  }

  /**
   * Remet la clé principale dans son état absent après un échec de
   * restauration.
   *
   * Retourne `undefined` si aucune écriture n'a eu lieu : il n'y a alors rien
   * à restaurer. Sinon, la suppression est vérifiée par relecture.
   */
  private restoreMissing(written: boolean): StoredTrackRestoreStatus | undefined {
    if (!written) return undefined;

    try {
      this.target.removeItem(this.storageKey);

      if (this.target.getItem(this.storageKey) !== null) {
        return {
          attempted: true,
          succeeded: false,
          error: new StoredTrackStorageError(
            'Restauration incomplète : la clé principale est toujours présente.',
          ),
        };
      }

      return { attempted: true, succeeded: true };
    } catch (error) {
      return { attempted: true, succeeded: false, error };
    }
  }

  /**
   * Conserve une donnée non exploitable, puis tente de restaurer un backup
   * valide lorsque la clé principale est corrompue, invalide ou d'une version
   * inconnue.
   *
   * La valeur principale est toujours copiée en quarantaine avant toute
   * écriture. Un backup inexploitable (vide, illisible ou structurellement
   * invalide) est conservé tel quel : il n'est jamais remplacé ni supprimé.
   * Une restauration n'est déclarée réussie qu'après relecture ; en cas
   * d'échec, la valeur principale d'origine est remise en place et le backup
   * est conservé.
   */
  private preserve(read: StoredTrackReadResult): StoredTrackMigrationResult {
    const raw = read.raw;

    if (raw === null) {
      return this.failed(
        read,
        this.emptyQuarantineStatus(),
        this.readBackupStatus(),
        new StoredTrackStorageError('Contenu introuvable pendant la préservation.'),
      );
    }

    let backupRaw: string | null;

    try {
      backupRaw = this.target.getItem(this.backupKey);
    } catch (error) {
      return this.failed(
        read,
        this.emptyQuarantineStatus(),
        this.backupStatus(false, true, error),
        error,
      );
    }

    const content = backupRaw === null ? null : this.parseBackup(backupRaw);
    const entries: StoredTrackQuarantineEntry[] = [
      {
        reason:
          read.state === 'corrupt'
            ? 'corrupt-json'
            : read.state === 'unknown-version'
              ? 'unknown-version'
              : 'invalid-structure',
        value: raw,
      },
      ...(content?.kind === 'valid' ? content.entries : []),
    ];
    const quarantine = this.quarantine(entries);

    if (!quarantine.satisfied) {
      return this.result(
        'preserved',
        read,
        quarantine,
        this.backupStatus(backupRaw !== null, backupRaw !== null),
        quarantine.error,
      );
    }

    if (backupRaw === null) {
      return this.result('preserved', read, quarantine, this.backupStatus(false, false));
    }

    if (content === null || content.kind !== 'valid') {
      return this.result('preserved', read, quarantine, this.backupStatus(true, true));
    }

    return this.restoreCorruptFromBackup(read, raw, content, quarantine);
  }

  /**
   * Restaure un backup valide à la place d'une valeur principale corrompue.
   *
   * La valeur d'origine a déjà été copiée en quarantaine. En cas d'échec
   * d'écriture ou de vérification, la valeur principale est remise dans son
   * état initial et le backup est conservé pour une nouvelle tentative.
   */
  private restoreCorruptFromBackup(
    read: StoredTrackReadResult,
    originalRaw: string,
    content: Extract<StoredTrackBackupContent, { kind: 'valid' }>,
    quarantine: StoredTrackQuarantineStatus,
  ): StoredTrackMigrationResult {
    const serialized = JSON.stringify(content.collection);
    let mainWritten = false;

    try {
      this.target.setItem(this.storageKey, serialized);
      mainWritten = true;
      this.verifyCollection(content.collection);
    } catch (error) {
      const restore = mainWritten ? this.restore(originalRaw) : undefined;

      return this.failed(read, quarantine, this.backupStatus(true, true), error, restore);
    }

    const backup = this.removeBackup(true);

    return this.result(
      'recovered',
      {
        ...read,
        state: 'current',
        collection: content.collection,
        rejected: content.rejected,
        duplicates: content.duplicates,
        raw: serialized,
      },
      quarantine,
      backup,
      backup.present ? backup.error : undefined,
      { attempted: true, succeeded: true },
    );
  }

  /** Copie des entrées en quarantaine et retourne un état exploitable. */
  private quarantine(entries: StoredTrackQuarantineEntry[]): StoredTrackQuarantineStatus {
    if (entries.length === 0) {
      return this.emptyQuarantineStatus();
    }

    try {
      const written = this.appendQuarantine(entries);
      return { satisfied: true, written };
    } catch (error) {
      return { satisfied: false, written: false, error };
    }
  }

  /**
   * Ajoute des entrées à la quarantaine en évitant les doublons.
   *
   * Une quarantaine existante illisible ou invalide interrompt l'opération :
   * la remplacer reviendrait à perdre les données qu'elle protège.
   *
   * Retourne `true` si une écriture a eu lieu, `false` si toutes les entrées
   * étaient déjà présentes.
   */
  private appendQuarantine(entries: StoredTrackQuarantineEntry[]): boolean {
    const existing = this.readQuarantine();
    const merged = [...existing];
    const seen = new Set(existing.map(quarantineSignature));
    let changed = false;

    for (const entry of entries) {
      const signature = quarantineSignature(entry);

      if (seen.has(signature)) continue;

      seen.add(signature);
      merged.push(entry);
      changed = true;
    }

    if (!changed) return false;

    const payload: StoredTrackQuarantine = {
      version: 1,
      sourceKey: this.storageKey,
      entries: merged,
    };

    this.target.setItem(this.quarantineKey, JSON.stringify(payload));
    this.verifyQuarantine(merged);

    return true;
  }

  private readQuarantine(): StoredTrackQuarantineEntry[] {
    const raw = this.target.getItem(this.quarantineKey);

    if (raw === null) return [];

    let parsed: unknown;

    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      throw new StoredTrackStorageError(
        'Quarantaine illisible : migration interrompue pour préserver les données.',
        error,
      );
    }

    if (!isQuarantine(parsed) || parsed.sourceKey !== this.storageKey) {
      throw new StoredTrackStorageError(
        'Quarantaine invalide : migration interrompue pour préserver les données.',
      );
    }

    return parsed.entries;
  }

  private verifyQuarantine(expected: StoredTrackQuarantineEntry[]): void {
    const raw = this.target.getItem(this.quarantineKey);

    if (raw === null) {
      throw new StoredTrackStorageError('Quarantaine absente après écriture.');
    }

    const parsed: unknown = JSON.parse(raw);

    if (!isQuarantine(parsed) || JSON.stringify(parsed.entries) !== JSON.stringify(expected)) {
      throw new StoredTrackStorageError(
        'Quarantaine écrite différente de la quarantaine attendue.',
      );
    }
  }

  /**
   * Supprime le backup puis vérifie son absence.
   *
   * Un échec est signalé dans l'état retourné ; le backup est alors conservé
   * et pourra être repris lors d'une prochaine migration.
   */
  private removeBackup(existed: boolean): StoredTrackBackupStatus {
    try {
      this.target.removeItem(this.backupKey);
      const present = this.target.getItem(this.backupKey) !== null;

      if (present) {
        return this.backupStatus(
          existed,
          true,
          new StoredTrackStorageError('Backup toujours présent après suppression.'),
        );
      }

      return this.backupStatus(existed, false);
    } catch (error) {
      return this.backupStatus(existed, true, error);
    }
  }

  private readBackupStatus(existed = false): StoredTrackBackupStatus {
    try {
      const raw = this.target.getItem(this.backupKey);
      return this.backupStatus(raw !== null, raw !== null);
    } catch (error) {
      return this.backupStatus(existed, true, error);
    }
  }

  private backupStatus(
    existed: boolean,
    present: boolean,
    error?: unknown,
  ): StoredTrackBackupStatus {
    return { key: this.backupKey, existed, present, ...(error !== undefined ? { error } : {}) };
  }

  private emptyQuarantineStatus(): StoredTrackQuarantineStatus {
    return { satisfied: true, written: false };
  }

  private duplicateEntries(duplicates: readonly StoredTrack[]): StoredTrackQuarantineEntry[] {
    return duplicates.map((value) => ({ reason: 'duplicate' as const, value }));
  }

  private result(
    outcome: StoredTrackMigrationOutcome,
    read: StoredTrackReadResult,
    quarantine: StoredTrackQuarantineStatus,
    backup: StoredTrackBackupStatus,
    error?: unknown,
    restore?: StoredTrackRestoreStatus,
  ): StoredTrackMigrationResult {
    return {
      outcome,
      collection: read.collection,
      rejected: read.rejected,
      duplicates: read.duplicates,
      quarantineKey: this.quarantineKey,
      quarantine,
      backup,
      ...(restore !== undefined ? { restore } : {}),
      ...(error !== undefined ? { error } : {}),
    };
  }

  private failed(
    read: StoredTrackReadResult,
    quarantine: StoredTrackQuarantineStatus,
    backup: StoredTrackBackupStatus,
    error: unknown,
    restore?: StoredTrackRestoreStatus,
  ): StoredTrackMigrationResult {
    return this.result('failed', read, quarantine, backup, error, restore);
  }
}
