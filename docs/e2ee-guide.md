# End-to-End Encryption (E2EE) Guide

This document provides a comprehensive technical guide to the **End-to-End Encryption (E2EE)** security model in **Web Agent Proxy (WAP)**.

---

## Architectural Purpose & Zero-Knowledge Model

Web Agent Proxy is designed so that AI agents can route web requests through browser runners without exposing target URLs, HTTP headers, authentication cookies, or page contents to intermediate network infrastructure (such as the Bridge Server).

When E2EE is enabled:
- **Client Encryption**: The SDK encrypts request payloads before transmission.
- **Blind Relay**: The Bridge Server receives an encrypted JSON envelope. It validates structural metadata (`encrypted: true`, Base64 strings) and forwards the blob directly to an assigned browser runner. The Bridge **never possesses** the shared passphrase and **cannot decrypt** or inspect payloads.
- **Runner Decryption & Response Encryption**: The browser runner decrypts the request using the shared passphrase, executes the automation task against the target website, encrypts the response, and returns it through the Bridge Server.
- **Client Decryption**: The SDK decrypts the response payload and returns unpacked data to the agent application.

---

## Cryptographic Envelope Specification (AES-256-GCM)

WAP implements standard **AES-256-GCM** (Galois/Counter Mode) encryption across JS SDK, Python SDK, Browser Runner, and Dashboard UI.

### 1. Key Derivation Function (KDF)
- **Input**: User-provided passphrase string (`encryptionKey` / `encryption_key`).
- **Algorithm**: PBKDF2-HMAC-SHA256.
- **Salt**: 128-bit (`16 bytes`) cryptographically random, generated once per client and sent in the envelope.
- **Iterations**: 600,000 (the OWASP recommendation for PBKDF2-HMAC-SHA256).
- **Output**: 256-bit (`32 bytes`) symmetric key.

Every component derives identically — the JS SDK and simulator via Node's `pbkdf2Sync`, the Python SDK via `cryptography`'s `PBKDF2HMAC`, and the dashboard via `crypto.subtle.deriveKey`. A pinned test vector is asserted in both the JS and Python test suites so the implementations cannot silently drift apart.

**Why the salt is per client rather than per message.** A salt is not a nonce; its job is to stop one precomputed table from attacking every user. Per-message uniqueness comes from the IV, which is fresh for every request and response. Deriving once per client and reusing the result keeps the 600,000-iteration cost to a single hit at client construction instead of on every request — the runner caches by salt for the same reason, and echoes the requester's salt back on the response so the client can decrypt with the key it already holds.

> **Note on passphrase strength.** PBKDF2 at 600k iterations makes offline guessing expensive, but it does not make a bad passphrase safe. A short or predictable passphrase is still the weakest link. Generate one randomly — `openssl rand -hex 32` — and treat it as a secret, not as something to memorise.

### 2. Initialization Vector (IV)
- **Size**: 96 bits (`12 bytes`).
- **Generation**: Cryptographically secure random bytes (`crypto.getRandomValues()` in Web Crypto API / Node.js `crypto.randomBytes()` / Python `os.urandom(12)`).
- **Uniqueness**: A fresh, random IV is generated for every single request and response message.

### 3. Cipher & Authentication Tag
- **Algorithm**: AES-256-GCM.
- **Auth Tag Size**: 128 bits (`16 bytes`).
- **Integrity Guarantee**: Provides confidentiality and authenticated data integrity. If payload contents or tags are tampered with during transmission, decryption fails with an authentication error.

### 4. Encrypted JSON Envelope Payload Format

When E2EE is active, the HTTP `POST /api/request` payload sent to the Bridge Server has the following JSON structure:

```json
{
  "url": "[Encrypted]",
  "encrypted": true,
  "kdf": "pbkdf2-sha256",
  "salt": "BwcHBwcHBwcHBwcHBwcHBw==",
  "iterations": 600000,
  "iv": "dGVzdC1pdi0xMjM0NTY3OA==",
  "tag": "YXV0aC10YWctMTIzNDU2Nzg=",
  "data": "ZW5jcnlwdGVkLXBheWxvYWQtZGF0YS1zdHJpbmc=",
  "clientId": "auto"
}
```

- **`url`**: Masked to `"[Encrypted]"` so intermediate server logs do not leak sensitive URLs.
- **`encrypted`**: Boolean flag set to `true`.
- **`kdf`**: Key derivation identifier. Currently only `"pbkdf2-sha256"` is accepted; the bridge rejects anything else.
- **`salt`**: Base64-encoded 16-byte derivation salt.
- **`iterations`**: PBKDF2 iteration count used to derive the key.
- **`iv`**: Base64-encoded 12-byte IV string.
- **`tag`**: Base64-encoded 16-byte GCM authentication tag string.
- **`data`**: Base64-encoded ciphertext payload string containing serialized JSON (`url`, `method`, `headers`, `cookies`, `action`, `steps`).

The `kdf`, `salt`, and `iterations` fields are **not secret** — they are derivation parameters, and carrying them in the clear is standard for PBKDF2. They are also required: the bridge rejects an encrypted request that omits any of them, and the runner refuses to decrypt one whose `kdf` it does not recognise. Responses echo the same three fields back.

---

## Implementation Examples

### 1. JavaScript / TypeScript SDK (`@web-agent-proxy/sdk-js`)

To enable E2EE in the JS/TS SDK, pass `encryptionKey` during client initialization:

```typescript
import { WebAgentProxyClient } from "@web-agent-proxy/sdk-js";

async function main() {
  const proxy = new WebAgentProxyClient({
    bridgeUrl: "http://localhost:8080",
    encryptionKey: "my-super-secret-e2ee-passphrase", // Enables AES-256-GCM E2EE
  });

  try {
    // Both request URL and response HTML remain opaque to the bridge server
    const html = await proxy.scrape("https://example.com/sensitive-internal-dashboard");
    console.log("Decrypted HTML content length:", html.length);

    const screenshotDataUri = await proxy.captureScreenshot("https://example.com/sensitive-report");
    console.log("Decrypted screenshot data URI length:", screenshotDataUri.length);
  } catch (error) {
    console.error("E2EE request failed:", error);
  }
}

main();
```

---

### 2. Python SDK (`web-agent-proxy`)

To enable E2EE in Python, pass `encryption_key`. No extra is required — `cryptography` is a hard dependency of the package:

```bash
pip install web-agent-proxy
```

```python
from web_agent_proxy import WebAgentProxyClient

def main():
    proxy = WebAgentProxyClient(
        bridge_url="http://localhost:8080",
        encryption_key="my-super-secret-e2ee-passphrase", # Enables AES-256-GCM E2EE
    )

    try:
        html = proxy.scrape("https://example.com/sensitive-internal-dashboard")
        print("Decrypted HTML content length:", len(html))
    except Exception as e:
        print("E2EE request failed:", e)

if __name__ == "__main__":
    main()
```

---

### 3. Interactive Web Dashboard Playground Testing

The Web Dashboard (`http://localhost:8080`) features a client-side E2EE toggle built using the Web Crypto API (`window.crypto.subtle`):

1. Open `http://localhost:8080`.
2. Locate the **Interactive Test Request Generator** panel.
3. Toggle the **End-to-End Encryption (E2EE)** switch to **ON**.
4. Enter your shared passphrase string in the **Passphrase** input field.
5. Click **Send Test Request**.
6. The dashboard derives the key, encrypts the request payload client-side in the browser, sends the encrypted JSON envelope to the bridge server, receives the encrypted response, decrypts it in the browser, and renders the decrypted HTML or screenshot preview.

---

## Security Verification Checklist

To independently verify zero-knowledge relay behavior:

1. Launch Bridge Server and Playwright Simulator with an E2EE-enabled agent request.
2. Inspect Bridge Server terminal logs: verify that `POST /api/request` logs show `url: "[Encrypted]"` and `encrypted: true`.
3. Inspect network traffic on port `8080`: confirm that target URLs, headers, and cookies are nowhere present in unencrypted plaintext inside HTTP headers or bodies.
4. Verify that altering a single character in the `data` ciphertext or `tag` causes GCM authentication tag verification to fail during runner or client decryption.
