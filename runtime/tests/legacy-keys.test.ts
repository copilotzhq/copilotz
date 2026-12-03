/**
 * What was signed or sealed before 1.0, with keys derived from the names the
 * runtime had then, still opens: a link signed with the old salt; what the
 * other uses of the app's secret derived (visitors', MCP's ids), through
 * `secretsOf`; an account's tokens and a space's secrets sealed with the old
 * info. Nothing new is made with them.
 *
 * (scripts/rename-to-pairz.ts leaves this file as it is: it names the old
 * names on purpose.)
 */
import { assert, assertEquals, assertNotEquals, assertRejects } from "@std/assert";
import { keyOf, secretsOf, signLink, verifyLink } from "../mod.ts";
import * as accounts from "../../plugins/access/accounts/shared/seal.ts";
import * as environment from "../../plugins/compute/computers/shared/seal.ts";
import { test } from "../../testing/mod.ts";

const encoder = new TextEncoder();
const links = { origin: "https://app.example", secret: "a-secret-only-the-app-has-32-bytes!" };

/** A key for one use of `secret`, derived as before 1.0. */
async function keyBefore(secret: string, use: string) {
  const material = await crypto.subtle.importKey("raw", encoder.encode(secret), "HKDF", false, [
    "deriveKey",
  ]);
  return await crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: encoder.encode("copilotz"), info: encoder.encode(use) },
    material,
    { name: "HMAC", hash: "SHA-256", length: 256 },
    false,
    ["sign"],
  );
}

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");

/** An AES-GCM key from `secret`, stretched as a seal was before 1.0. */
async function sealKeyBefore(secret: string, info: string) {
  const material = await crypto.subtle.importKey("raw", encoder.encode(secret), "HKDF", false, [
    "deriveKey",
  ]);
  return await crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: encoder.encode(info) },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/** `value` sealed as it was before 1.0 (`v1.<iv>.<sealed>`), bound to `bound`. */
async function sealedBefore(secret: string, info: string, bound: string, value: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(bound) },
    await sealKeyBefore(secret, info),
    encoder.encode(value),
  );
  return `v1.${base64url(iv)}.${base64url(new Uint8Array(sealed))}`;
}

test("a link signed before 1.0 still opens; a link signed now is signed as now", async () => {
  const exp = String(Math.floor(Date.now() / 1000) + 600);
  const text = `${links.origin}\n/media/card?exp=${exp}&trip=123`;
  const sig = base64url(
    new Uint8Array(
      await crypto.subtle.sign(
        "HMAC",
        await keyBefore(links.secret, "links"),
        encoder.encode(text),
      ),
    ),
  );
  assertEquals(await verifyLink(links, "/media/card", { trip: "123", exp, sig }), { trip: "123" });
  // With the previous secret too.
  assertEquals(
    await verifyLink(
      { ...links, secret: "the-next-secret-of-the-app-32-bytes!", previous: links.secret },
      "/media/card",
      { trip: "123", exp, sig },
    ),
    { trip: "123" },
  );
  const now = new URL(await signLink(links, "/media/card", { trip: "123" }));
  const signed = Object.fromEntries(now.searchParams);
  const before = base64url(
    new Uint8Array(
      await crypto.subtle.sign(
        "HMAC",
        await keyBefore(links.secret, "links"),
        encoder.encode(`${links.origin}\n/media/card?exp=${signed.exp}&trip=123`),
      ),
    ),
  );
  assertNotEquals(signed.sig, before);
});

test("secretsOf: the app's own first, then each as before 1.0, whose keys are the old ones", async () => {
  const secrets = secretsOf({ ...links, previous: "the-one-before-it-also-32-bytes-long" });
  assertEquals(secrets.length, 4);
  assertEquals(secrets.slice(0, 2), [links.secret, "the-one-before-it-also-32-bytes-long"]);
  const data = encoder.encode("mcp contact");
  const sign = async (key: CryptoKey) =>
    base64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, data)));
  // What MCP's ids and visitors' secrets were made with, before 1.0.
  for (const use of ["mcp", "visitors", "email-sign-in"]) {
    assertEquals(
      await sign(await keyOf(secrets[2], use)),
      await sign(await keyBefore(links.secret, use)),
    );
    assertNotEquals(
      await sign(await keyOf(secrets[0], use)),
      await sign(await keyBefore(links.secret, use)),
    );
  }
});

test("an account's tokens sealed before 1.0 open; sealed again, they're sealed as now", async () => {
  const kept = await sealedBefore(
    "k",
    "copilotz accounts v1",
    "ana|chatgpt",
    JSON.stringify({ access: "a", account: "x" }),
  );
  assertEquals(await accounts.unseal("k", "ana|chatgpt", kept), { access: "a", account: "x" });
  // Bound to its account still.
  await assertRejects(() => accounts.unseal("k", "bob|chatgpt", kept));
  const now = await accounts.seal("k", "ana|chatgpt", { access: "a", account: "x" }) as string;
  const [, iv, sealed] = now.split(".");
  const from = (text: string) =>
    Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
  const opensBefore = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: from(iv), additionalData: encoder.encode("ana|chatgpt") },
    await sealKeyBefore("k", "copilotz accounts v1"),
    from(sealed),
  ).then(() => true, () => false);
  assert(!opensBefore, "sealed with the info now");
  assertEquals((await accounts.unseal("k", "ana|chatgpt", now)).access, "a");
});

test("a space's secret sealed before 1.0 opens; sealed again, it's sealed as now", async () => {
  const kept = await sealedBefore("k", "copilotz environment v1", "v1", "s3cret");
  assertEquals(await environment.unseal("k", "v1", kept), "s3cret");
  await assertRejects(() => environment.unseal("k", "v2", kept));
  await assertRejects(() => environment.unseal("another", "v1", kept));
  const now = await environment.seal("k", "v1", "s3cret");
  const [, iv, sealed] = now.split(".");
  const from = (text: string) =>
    Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
  const opensBefore = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: from(iv), additionalData: encoder.encode("v1") },
    await sealKeyBefore("k", "copilotz environment v1"),
    from(sealed),
  ).then(() => true, () => false);
  assert(!opensBefore, "sealed with the info now");
  assertEquals(await environment.unseal("k", "v1", now), "s3cret");
});
