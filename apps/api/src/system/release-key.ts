import { createPublicKey, verify } from "crypto";

/**
 * Every version is signed with Nexternel's own key before it is published (release/build-release.sh). Homes
 * hold only this public half: it can check a signature, never make one. So a false update is refused even if
 * somebody could put it on GitHub. scripts/update.sh reads the key from this line too.
 */
export const RELEASE_KEY = "MCowBQYDK2VwAyEAGUuAeznjDp5qmmNI95ja7t56q7bNh7a3Gt2Y+o0y3BM=";

/** The key in use. Only the update test sets another one. */
export function releaseKey(): string {
  return process.env.UPDATE_PUBLIC_KEY || RELEASE_KEY;
}

/** Whether this file was signed with the key. `signature` is the text of the .sig file (base64). */
export function signedBy(key: string, file: Uint8Array, signature: string): boolean {
  try {
    const raw = Buffer.from(signature.trim(), "base64");
    return raw.length === 64 && verify(null, file, createPublicKey({ key: Buffer.from(key, "base64"), format: "der", type: "spki" }), raw);
  } catch {
    return false;
  }
}
