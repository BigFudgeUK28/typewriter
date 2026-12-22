import {
  protect,
  readProof,
  sameTag,
  verify,
  type Draft,
  type Proof,
} from './DraftIntegrity';

const storeName = 'drafts';
const draftKey = 'active';
const proofKey = 'integrity';

interface Snapshot {
  text: string;
  revision: number | null;
  proof: Proof | null;
}

export interface DraftStore {
  readonly initial: string;
  readonly state: 'verified' | 'unverified' | 'unavailable';
  save(expected: string, next: string): Promise<boolean>;
  clear(expected: string): Promise<boolean>;
  close(): void;
}

function openDatabase(version?: number): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('typewriter-app', version);
    let blocked = false;

    request.onupgradeneeded = (event) => {
      if (blocked || (version === 2 && event.oldVersion !== 1)) {
        request.transaction!.abort();
        return;
      }
      if (event.oldVersion === 0) request.result.createObjectStore(storeName);
    };
    request.onblocked = () => {
      blocked = true;
      reject(new Error('Database upgrade blocked'));
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;

      if (blocked || db.version > 2) {
        db.close();
        reject(new Error('Cannot open this draft database version'));
        return;
      }

      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

function decode(value: unknown, metadata: unknown): Snapshot {
  const proof = readProof(metadata);
  let text = '';
  let revision: number | null = null;

  if (value === undefined || typeof value === 'string') {
    // Revision zero identifies an old plain string or an unused database.
    // Neither is a verified draft in version 2.
    text = value ?? '';
    revision = 0;
  } else if (
    value &&
    typeof value === 'object' &&
    'text' in value &&
    typeof value.text === 'string'
  ) {
    text = value.text;
    if (
      'revision' in value &&
      typeof value.revision === 'number' &&
      Number.isSafeInteger(value.revision) &&
      value.revision > 0
    ) {
      revision = value.revision;
    }
  }

  return { text, revision, proof };
}

interface Change {
  expected: Snapshot;
  draft: Draft;
  proof: Proof;
}

// Compare and write both records in one transaction. Web Crypto runs outside
// this callback because awaiting it would let IndexedDB close the transaction.
function transact(db: IDBDatabase, change?: Change): Promise<Snapshot | null> {
  return new Promise((resolve, reject) => {
    const tx = change
      ? db.transaction(storeName, 'readwrite', { durability: 'strict' })
      : db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const read = store.get(draftKey);
    const metadata = store.get(proofKey);
    let result: Snapshot | null = null;

    tx.onabort = () => reject(tx.error ?? new Error('Draft transaction aborted'));
    tx.oncomplete = () => resolve(result);

    // Requests complete in order, so the draft is available here too.
    metadata.onsuccess = () => {
      try {
        const current = decode(read.result, metadata.result);

        if (!change) {
          result = current;
          return;
        }

        const { expected, draft, proof } = change;
        if (
          current.revision !== expected.revision ||
          current.text !== expected.text ||
          !sameTag(current.proof, expected.proof)
        ) {
          return;
        }

        result = { ...draft, proof };
        store.put(draft, draftKey);
        store.put(proof, proofKey);
      } catch (error) {
        reject(error);
        // The first write may already have aborted the whole transaction.
        try {
          tx.abort();
        } catch {
          // Already inactive. Preserve the original write error.
        }
      }
    };
  });
}

async function read(db: IDBDatabase): Promise<Snapshot> {
  const snapshot = await transact(db);
  if (!snapshot) throw new Error('Cannot read the draft');
  return snapshot;
}

// Establish the baseline while still on v1. An interrupted upgrade can retry.
// In v2 a missing proof always means recovery, even for an empty draft.
async function upgrade(db: IDBDatabase, legacy: Snapshot): Promise<IDBDatabase> {
  if (legacy.revision !== null && !legacy.proof) {
    const draft = { text: legacy.text, revision: legacy.revision || 1 };
    const proof = await protect(draft);
    if (!(await transact(db, { expected: legacy, draft, proof }))) {
      throw new Error('Draft changed during upgrade');
    }
  }
  db.close();
  return openDatabase(2);
}

export async function openDraftStore(): Promise<DraftStore> {
  let db = await openDatabase();
  try {
    let current = await read(db);
    let verified = false;
    try {
      if (db.version === 1) {
        db = await upgrade(db, current);
        current = await read(db);
      }
      const { text, revision, proof } = current;
      if (revision && proof) {
        verified = await verify({ text, revision }, proof);
      }
    } catch {
      // A transient storage or Web Crypto failure must not hide readable
      // writing or offer a destructive reset of a potentially healthy draft.
      db.close();
      return {
        initial: current.text,
        state: 'unavailable',
        save: async () => false,
        clear: async () => false,
        close: () => db.close(),
      };
    }

    async function replace(expected: string, next: string): Promise<boolean> {
      const snapshot = current;
      if (snapshot.text !== expected) return false;
      // A confirmed reset discards any untrusted revision and starts with a new key.
      const revision = verified ? (snapshot.revision ?? 0) + 1 : 1;
      if (!Number.isSafeInteger(revision)) throw new Error('Invalid draft revision');
      const draft = { text: next, revision };
      const proof = await protect(draft, verified ? snapshot.proof?.key : undefined);
      const updated = await transact(db, { expected: snapshot, draft, proof });
      if (!updated) return false;

      current = updated;
      verified = true;
      return true;
    }

    return {
      initial: current.text,
      state: verified ? 'verified' : 'unverified',
      async save(expected, next) {
        if (!verified) throw new Error('Cannot append to an unverified draft');
        if (!next.startsWith(expected)) throw new Error('Drafts are append-only');
        return replace(expected, next);
      },
      // Advance the revision even on clear to invalidate tabs that last saw empty text.
      clear: (expected) => replace(expected, ''),
      close: () => db.close(),
    };
  } catch (error) {
    db.close();
    throw error;
  }
}
