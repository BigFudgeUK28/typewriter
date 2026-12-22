export interface Draft {
  text: string;
  revision: number;
}

export interface Proof {
  key: CryptoKey;
  tag: ArrayBuffer;
}

// Encode both fields unambiguously, without normalising the writer's Unicode.
function payload(draft: Draft) {
  return new TextEncoder().encode(
    JSON.stringify(['typewriter-draft-v1', draft.revision, draft.text]),
  );
}

export async function protect(draft: Draft, existingKey?: CryptoKey): Promise<Proof> {
  const key =
    existingKey ??
    (await crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256' }, false, [
      'sign',
      'verify',
    ]));
  const tag = await crypto.subtle.sign('HMAC', key, payload(draft));
  return { key, tag };
}

export function readProof(value: unknown): Proof | null {
  if (
    value &&
    typeof value === 'object' &&
    'tag' in value &&
    value.tag instanceof ArrayBuffer &&
    value.tag.byteLength === 32 &&
    'key' in value &&
    value.key instanceof CryptoKey &&
    !value.key.extractable &&
    value.key.algorithm.name === 'HMAC' &&
    (value.key.algorithm as HmacKeyAlgorithm).hash.name === 'SHA-256' &&
    value.key.usages.includes('sign') &&
    value.key.usages.includes('verify')
  ) {
    return { key: value.key, tag: value.tag };
  }
  return null;
}

export function verify(draft: Draft, proof: Proof): Promise<boolean> {
  return crypto.subtle.verify('HMAC', proof.key, proof.tag, payload(draft));
}

// IndexedDB returns a new structured clone on every read. Compare its tag with
// the one verified on open or produced by our last successful transaction.
export function sameTag(a: Proof | null, b: Proof | null): boolean {
  if (!a || !b) return a === b;
  const other = new Uint8Array(b.tag);
  return new Uint8Array(a.tag).every((byte, i) => byte === other[i]);
}
