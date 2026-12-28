const ALPHABET = '0123456789abcdefghijkmnpqrstuvwxyz';

let counter = 0;

/** Short unique id. The prefix makes saved files readable. */
export function newId(prefix = 'e'): string {
  const bytes = new Uint8Array(7);
  crypto.getRandomValues(bytes);
  let out = '';
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  counter = (counter + 1) % 1296;
  return `${prefix}_${out}${counter.toString(36)}`;
}

/** Ids that repeat from run to run, for generated designs and tests. */
export function idSequence(prefix = 'g'): (kind?: string) => string {
  let n = 0;
  return (kind = 'e') => `${prefix}_${kind}${(n++).toString(36)}`;
}
