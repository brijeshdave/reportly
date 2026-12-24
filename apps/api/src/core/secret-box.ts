// Author: Brijesh Dave <https://github.com/brijeshdave>
// Encrypting a credential this installation has to be able to use again.
//
// A password is hashed because nobody needs it back. Another system's API token has
// to be sent to that system, so it is sealed instead — with a key derived from
// BETTER_AUTH_SECRET, which is in the environment and never in a database dump. A
// stolen backup therefore carries nothing that opens anything.
//
// The consequence, on purpose: change that secret and stored tokens no longer open.
// They have to be typed in again, and the caller says so.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

import { env } from "@/core/env.js";

const VERSION = "v1";

function key(purpose: string): Buffer {
  return Buffer.from(
    hkdfSync("sha256", env.BETTER_AUTH_SECRET, "reportly-secret-box", purpose, 32),
  );
}

/** Seal a value. `purpose` binds it, so one feature's secret never opens as another's. */
export function sealSecret(purpose: string, plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(purpose), iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [VERSION, iv, cipher.getAuthTag(), body]
    .map((part) => (typeof part === "string" ? part : part.toString("base64url")))
    .join(".");
}

/** Open one, or null when it cannot be — a changed secret, or a damaged value. */
export function openSecret(purpose: string, sealed: string): string | null {
  const [version, iv, tag, body] = sealed.split(".");
  if (version !== VERSION || !iv || !tag || body === undefined) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key(purpose), Buffer.from(iv, "base64url"), {
      authTagLength: 16,
    });
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(body, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return null;
  }
}
