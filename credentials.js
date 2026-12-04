"use strict";

let providerStorageKey;

function openCredentialDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("rightpick-credentials", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("keys");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error("RightPick could not open its credential storage."));
  });
}

async function loadProviderStorageKey() {
  const newKey = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  const database = await openCredentialDatabase();
  try {
    return await new Promise((resolve, reject) => {
      let key;
      const transaction = database.transaction("keys", "readwrite");
      const keys = transaction.objectStore("keys");
      const request = keys.get("provider-storage");
      request.onsuccess = () => {
        key = request.result ?? newKey;
        if (!request.result) keys.add(key, "provider-storage");
      };
      transaction.oncomplete = () => resolve(key);
      transaction.onabort = () => reject(new Error("RightPick could not read or write its credential storage."));
    });
  } finally {
    database.close();
  }
}

function providerCipherKey() {
  return providerStorageKey ??= loadProviderStorageKey().catch(error => {
    providerStorageKey = undefined;
    throw error;
  });
}

const encodeCredentialBytes = bytes => btoa(String.fromCharCode(...bytes));
const decodeCredentialBytes = value => Uint8Array.from(atob(value), char => char.charCodeAt(0));

async function sealProviderKey(provider, apiKey) {
  const encoder = new TextEncoder();
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce, additionalData: encoder.encode(provider) },
    await providerCipherKey(), encoder.encode(apiKey)
  );
  return { version: 1, nonce: encodeCredentialBytes(nonce), cipher: encodeCredentialBytes(new Uint8Array(cipher)) };
}

async function unsealProviderKey(provider, credential) {
  try {
    if (credential.version !== 1) throw new Error("Unknown credential format.");
    const plaintext = await crypto.subtle.decrypt({
      name: "AES-GCM",
      iv: decodeCredentialBytes(credential.nonce),
      additionalData: new TextEncoder().encode(provider)
    }, await providerCipherKey(), decodeCredentialBytes(credential.cipher));
    return new TextDecoder().decode(plaintext);
  } catch {
    throw new Error("RightPick could not unlock saved API keys. Check that you are using the original browser profile.");
  }
}
