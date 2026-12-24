/**
 * Referenz-Client für den Maschinenzugang der öffentlichen API von Lifeline Hub (ADR-0193,
 * Doku `docs/api/maschinenzugang.md`). Signiert hybrid: Ed25519 und ML-DSA-65 (FIPS 204). Nur
 * WebCrypto, keine Abhängigkeit, für Node ab 24.7 (ML-DSA in WebCrypto). Die API erlaubt kein
 * CORS; Browser-Clients fremder Seiten gibt es nicht.
 *
 * Geprüft gegen `docs/api/machine-auth-testvektoren.json` (Vitest im Frontend,
 * `frontend/src/api/machineClient.vektoren.test.ts`).
 */

export const TYP_REQUEST = "lifeline-machine+jwt";
export const TYP_RESPONSE = "lifeline-machine-response+jwt";
export const RESPONSE_HEADER = "Lifeline-Signature";
/** `typ` der Signatur einer Webhook-Zustellung (LLH-1656); sie steht im selben Kopf. */
export const TYP_EVENT = "lifeline-event+jwt";
/** Höchste Lebensdauer der Signatur einer Webhook-Zustellung in Sekunden. */
export const EVENT_LIFETIME_S = 300;
export const LIFETIME_S = 60;
export const CLOCK_TOLERANCE_S = 300;
export const SALT = "lifeline-machine-client/1";
/** `alg` einer hybriden Signatur: Ed25519 (64 Byte) ‖ ML-DSA-65 (3309 Byte). */
export const ALG_HYBRID = "EdDSA+ML-DSA-65";
/** `alg` einer reinen Ed25519-Signatur (Zugänge von vor ADR-0193, bis 1.0.0). */
export const ALG_EDDSA = "EdDSA";
export const ALG_MLDSA65 = "ML-DSA-65";
/** Domänentrennung der hybriden Signatur; dahinter `typ`, `\n` und die Eingabe. */
export const HYBRID_PREFIX = "lifeline-hub/hybrid/v1\n";
const ED25519_SIG = 64;
const MLDSA65_SIG = 3309;
const MLDSA65_PUBLIC = 1952;

/** Bytes auf einem gewöhnlichen `ArrayBuffer`, wie WebCrypto sie nimmt. */
export type Bytes = Uint8Array<ArrayBuffer>;

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const enc = new TextEncoder();

export function b64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function parseB64(text: string): Bytes {
  const s = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

async function sha256B64(data: Bytes): Promise<string> {
  return b64(new Uint8Array(await crypto.subtle.digest("SHA-256", data)));
}

/** Normalform: groß, ohne Leerzeichen und Bindestriche, O → 0, I/L → 1, genau 16 Zeichen. */
export function normalizeCode(input: string): string {
  let out = "";
  for (const roh of input.toUpperCase()) {
    if (roh === " " || roh === "-") continue;
    const c = roh === "O" ? "0" : roh === "I" || roh === "L" ? "1" : roh;
    if (!ALPHABET.includes(c)) throw new Error("Code hat ungültige Zeichen");
    out += c;
  }
  if (out.length !== 16) throw new Error("Code hat nicht 16 Zeichen");
  return out;
}

export interface CodeDerivation {
  lookup: string;
  kRedeemer: Bytes;
  kIssuer: Bytes;
}

async function hkdf(code: string, info: string): Promise<Bytes> {
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(code),
    "HKDF",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: enc.encode(SALT),
      info: enc.encode(info),
    },
    key,
    256,
  );
  return new Uint8Array(bits);
}

export async function deriveCode(code: string): Promise<CodeDerivation> {
  const n = normalizeCode(code);
  return {
    lookup: b64(await hkdf(n, "suche")),
    kRedeemer: await hkdf(n, "einloeser"),
    kIssuer: await hkdf(n, "aussteller"),
  };
}

/** Kennung, dann je Teil seine Länge (u32, Big Endian) und seine UTF-8-Bytes. */
function transcript(label: string, parts: string[]): Bytes {
  const stuecke = [enc.encode(label)];
  for (const p of parts) {
    const b = enc.encode(p);
    const laenge = new Uint8Array(4);
    new DataView(laenge.buffer).setUint32(0, b.length);
    stuecke.push(laenge, b);
  }
  const out = new Uint8Array(stuecke.reduce((n, s) => n + s.length, 0));
  let i = 0;
  for (const s of stuecke) {
    out.set(s, i);
    i += s.length;
  }
  return out;
}

/** Bindet beim Einlösen beide öffentlichen Schlüssel des Fremdsystems. */
export function transcriptRedeemer(
  lookup: string,
  publicKeyB64: string,
  publicKeyPqB64: string,
): Bytes {
  return transcript("machine-einloeser", [
    lookup,
    publicKeyB64,
    publicKeyPqB64,
  ]);
}

/** Bindet in der Antwort der Instanz dahinter die ML-DSA-Schlüssel beider Seiten. */
export function transcriptIssuer(
  lookup: string,
  publicKeyB64: string,
  instanzId: string,
  instanzPublicKeyB64: string,
  zugangId: string,
  publicKeyPqB64: string,
  instanzPublicKeyPqB64: string,
): Bytes {
  return transcript("machine-aussteller", [
    lookup,
    publicKeyB64,
    instanzId,
    instanzPublicKeyB64,
    zugangId,
    publicKeyPqB64,
    instanzPublicKeyPqB64,
  ]);
}

function concat(...teile: Uint8Array[]): Bytes {
  const out = new Uint8Array(teile.reduce((n, t) => n + t.length, 0));
  let i = 0;
  for (const t of teile) {
    out.set(t, i);
    i += t.length;
  }
  return out;
}

/** Was beide Teile einer hybriden Signatur unterschreiben. */
export function hybridMessage(typ: string, input: string): Bytes {
  return enc.encode(`${HYBRID_PREFIX}${typ}\n${input}`);
}

/** Privater ML-DSA-65-Schlüssel aus seinem 32-Byte-Seed (FIPS 204, ξ). */
function importMlDsaSeed(seed: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw-seed" as "raw",
    parseB64(seed),
    { name: ALG_MLDSA65 },
    true,
    ["sign"],
  );
}

/** Öffentlicher ML-DSA-65-Schlüssel (1952 Byte) zum Seed, als Base64url. */
export async function mlDsaPublicKey(seed: string): Promise<string> {
  const privat = await importMlDsaSeed(seed);
  const oeffentlich = await (
    crypto.subtle as SubtleCrypto & {
      getPublicKey(k: CryptoKey, usages: KeyUsage[]): Promise<CryptoKey>;
    }
  ).getPublicKey(privat, ["verify"]);
  const roh = await crypto.subtle.exportKey("raw-public" as "raw", oeffentlich);
  return b64(new Uint8Array(roh));
}

async function signEd25519(
  seed: string,
  publicKey: string,
  data: Bytes,
): Promise<Bytes> {
  const key = await crypto.subtle.importKey(
    "jwk",
    { kty: "OKP", crv: "Ed25519", d: seed, x: publicKey },
    "Ed25519",
    false,
    ["sign"],
  );
  return new Uint8Array(await crypto.subtle.sign("Ed25519", key, data));
}

async function verifyEd25519(
  publicKey: string,
  sig: Bytes,
  data: Bytes,
): Promise<boolean> {
  const key = await crypto.subtle.importKey(
    "raw",
    parseB64(publicKey),
    "Ed25519",
    false,
    ["verify"],
  );
  return crypto.subtle.verify("Ed25519", key, sig, data);
}

async function verifyMlDsa(
  publicKey: string,
  sig: Bytes,
  data: Bytes,
): Promise<boolean> {
  const roh = parseB64(publicKey);
  if (roh.length !== MLDSA65_PUBLIC) return false;
  const key = await crypto.subtle.importKey(
    "raw-public" as "raw",
    roh,
    { name: ALG_MLDSA65 },
    false,
    ["verify"],
  );
  return crypto.subtle.verify({ name: ALG_MLDSA65 }, key, sig, data);
}

/**
 * Prüft ein kompaktes JWS der Instanz und liefert die Claims. Kennt der Client den ML-DSA-Schlüssel
 * der Instanz, gilt nur hybrid und beide Teile müssen gelten; ohne ihn (Zugang von vor ADR-0193)
 * nur `EdDSA`. Wirft `Typ` oder `Signatur`.
 */
async function verifyCompact<C>(
  token: string,
  typ: string,
  instanzPublicKey: string,
  instanzPublicKeyPq: string | undefined,
): Promise<C> {
  const [h, c, s] = token.split(".");
  if (!h || !c || !s || token.split(".").length !== 3)
    throw new Error("Signatur unlesbar");
  const header = JSON.parse(new TextDecoder().decode(parseB64(h)));
  const alg = instanzPublicKeyPq ? ALG_HYBRID : ALG_EDDSA;
  if (header.alg !== alg || header.typ !== typ) throw new Error("Typ");
  const sig = parseB64(s);
  const eingabe = `${h}.${c}`;
  let ok: boolean;
  if (instanzPublicKeyPq) {
    const m = hybridMessage(typ, eingabe);
    ok =
      sig.length === ED25519_SIG + MLDSA65_SIG &&
      (await verifyEd25519(instanzPublicKey, sig.slice(0, ED25519_SIG), m)) &&
      (await verifyMlDsa(instanzPublicKeyPq, sig.slice(ED25519_SIG), m));
  } else {
    ok = await verifyEd25519(instanzPublicKey, sig, enc.encode(eingabe));
  }
  if (!ok) throw new Error("Signatur");
  return JSON.parse(new TextDecoder().decode(parseB64(c))) as C;
}

async function hmacB64(key: Bytes, data: Bytes): Promise<string> {
  const k = await crypto.subtle.importKey(
    "raw",
    key,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return b64(new Uint8Array(await crypto.subtle.sign("HMAC", k, data)));
}

export interface Jwk {
  kty: "OKP";
  crv: "Ed25519";
  x: string;
}

/** Öffentlicher ML-DSA-65-Schlüssel (JWK nach draft-ietf-cose-dilithium). */
export interface JwkPq {
  kty: "AKP";
  alg: "ML-DSA-65";
  pub: string;
}

export interface RedeemRequest {
  lookup: string;
  public_key: Jwk;
  public_key_pq: JwkPq;
  proof: string;
}

export interface RedeemResponse {
  zugang_id: string;
  instanz_id: string;
  instanz_public_key: Jwk;
  /** Fehlt bei einer Instanz von vor ADR-0193; dann scheitert das Einlösen. */
  instanz_public_key_pq?: JwkPq;
  proof: string;
}

/**
 * Schlüsseldatei; die privaten Schlüssel gehören nur dem Besitzer lesbar abgelegt. Eine Datei
 * von vor ADR-0193 hat keine `*_pq`-Felder und signiert bis 1.0.0 weiter `EdDSA`.
 */
export interface Credentials {
  zugang_id: string;
  instanz_id: string;
  base_url: string;
  private_key: string;
  public_key: string;
  instanz_public_key: string;
  private_key_pq?: string;
  public_key_pq?: string;
  instanz_public_key_pq?: string;
}

/** Schlüsselpaar als Base64url: je ein 32-Byte-Seed und die öffentlichen Schlüssel. */
export interface MachineKey {
  privateKey: string;
  publicKey: string;
  privateKeyPq: string;
  publicKeyPq: string;
}

/** Schlüsselpaar aus festen Seeds (Ed25519 und ML-DSA-65, je 32 Byte, Base64url). */
export async function keyFromSeeds(
  privateKey: string,
  privateKeyPq: string,
): Promise<MachineKey> {
  const ed = await crypto.subtle.importKey(
    "pkcs8",
    concat(
      Uint8Array.from([
        0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70,
        0x04, 0x22, 0x04, 0x20,
      ]),
      parseB64(privateKey),
    ),
    "Ed25519",
    true,
    ["sign"],
  );
  const jwk = await crypto.subtle.exportKey("jwk", ed);
  return {
    privateKey,
    publicKey: jwk.x!,
    privateKeyPq,
    publicKeyPq: await mlDsaPublicKey(privateKeyPq),
  };
}

/** Neues Schlüsselpaar aus dem Zufall des Systems. */
export async function generateKey(): Promise<MachineKey> {
  const seed = () => b64(crypto.getRandomValues(new Uint8Array(32)));
  return keyFromSeeds(seed(), seed());
}

export async function prepareRedeem(
  code: string,
  key: MachineKey,
): Promise<{ derivation: CodeDerivation; request: RedeemRequest }> {
  const derivation = await deriveCode(code);
  const proof = await hmacB64(
    derivation.kRedeemer,
    transcriptRedeemer(derivation.lookup, key.publicKey, key.publicKeyPq),
  );
  return {
    derivation,
    request: {
      lookup: derivation.lookup,
      public_key: { kty: "OKP", crv: "Ed25519", x: key.publicKey },
      public_key_pq: { kty: "AKP", alg: ALG_MLDSA65, pub: key.publicKeyPq },
      proof,
    },
  };
}

/** Prüft die Antwort aufs Einlösen; wirft, wenn die Instanz den Code nicht kennt. */
export async function finishRedeem(
  derivation: CodeDerivation,
  key: MachineKey,
  baseUrl: string,
  response: RedeemResponse,
): Promise<Credentials> {
  const pq = response.instanz_public_key_pq;
  if (!pq || pq.kty !== "AKP" || pq.alg !== ALG_MLDSA65)
    throw new Error("Instanz signiert nicht hybrid");
  const erwartet = await hmacB64(
    derivation.kIssuer,
    transcriptIssuer(
      derivation.lookup,
      key.publicKey,
      response.instanz_id,
      response.instanz_public_key.x,
      response.zugang_id,
      key.publicKeyPq,
      pq.pub,
    ),
  );
  if (erwartet !== response.proof)
    throw new Error("Prüfwert der Instanz passt nicht");
  return {
    zugang_id: response.zugang_id,
    instanz_id: response.instanz_id,
    base_url: baseUrl.replace(/\/+$/, ""),
    private_key: key.privateKey,
    public_key: key.publicKey,
    instanz_public_key: response.instanz_public_key.x,
    private_key_pq: key.privateKeyPq,
    public_key_pq: key.publicKeyPq,
    instanz_public_key_pq: pq.pub,
  };
}

/**
 * Signiert eine Anfrage; liefert den Wert für `Authorization`. `pathAndQuery` genau so, wie er
 * gesendet wird (`/api/v1/me`). Hybrid, sobald die Schlüsseldatei einen ML-DSA-Schlüssel hat.
 * WebCrypto signiert ML-DSA randomisiert: der ML-DSA-Teil ist bei jedem Aufruf ein anderer.
 */
export async function signRequest(
  cred: Credentials,
  method: string,
  pathAndQuery: string,
  body: Bytes,
  now: number,
  jti: string,
): Promise<string> {
  const hybrid = cred.private_key_pq !== undefined;
  const header = {
    alg: hybrid ? ALG_HYBRID : ALG_EDDSA,
    typ: TYP_REQUEST,
    kid: cred.zugang_id,
  };
  const claims = {
    iss: cred.zugang_id,
    aud: cred.instanz_id,
    iat: now,
    exp: now + LIFETIME_S,
    jti,
    htm: method.toUpperCase(),
    htu: pathAndQuery,
    bh: await sha256B64(body),
  };
  const eingabe = `${b64(enc.encode(JSON.stringify(header)))}.${b64(enc.encode(JSON.stringify(claims)))}`;
  if (!hybrid) {
    const sig = await signEd25519(
      cred.private_key,
      cred.public_key,
      enc.encode(eingabe),
    );
    return `Machine ${eingabe}.${b64(sig)}`;
  }
  const m = hybridMessage(TYP_REQUEST, eingabe);
  const ed = await signEd25519(cred.private_key, cred.public_key, m);
  const pq = new Uint8Array(
    await crypto.subtle.sign(
      { name: ALG_MLDSA65 },
      await importMlDsaSeed(cred.private_key_pq!),
      m,
    ),
  );
  return `Machine ${eingabe}.${b64(concat(ed, pq))}`;
}

interface ResponseClaims {
  iss: string;
  aud: string;
  iat: number;
  exp: number;
  jti: string;
  req: string;
  status: number;
  bh: string;
}

export interface WebhookClaims {
  iss: string;
  aud: string;
  iat: number;
  exp: number;
  jti: string;
  bh: string;
}

/** Prüft die Antwortsignatur (Kopf `Lifeline-Signature`); wirft mit dem Grund. */
export async function verifyResponse(
  cred: Credentials,
  token: string,
  requestJti: string,
  status: number,
  body: Bytes,
  now: number,
): Promise<void> {
  const claims = await verifyCompact<ResponseClaims>(
    token,
    TYP_RESPONSE,
    cred.instanz_public_key,
    cred.instanz_public_key_pq,
  );
  if (claims.iss !== cred.instanz_id || claims.aud !== cred.zugang_id)
    throw new Error("Ziel");
  if (claims.req !== requestJti) throw new Error("Bezug");
  if (claims.status !== status) throw new Error("Status");
  if (claims.bh !== (await sha256B64(body))) throw new Error("Body");
  const lebt =
    claims.exp > claims.iat &&
    claims.exp - claims.iat <= LIFETIME_S &&
    claims.iat <= now + CLOCK_TOLERANCE_S &&
    claims.exp >= now - CLOCK_TOLERANCE_S;
  if (!lebt) throw new Error("Zeit");
}

/**
 * Prüft eine eingehende Webhook-Zustellung (LLH-1656): `token` ist der Kopf `Lifeline-Signature`,
 * `body` die empfangenen Bytes, `webhookId` die Kennung des Webhooks von der Seite
 * „Anbindungen“. Wirft mit dem Grund (`Typ`, `Signatur`, `Absender`, `Ziel`, `Body`, `Zeit`).
 * Erst danach den Body parsen; doppelt zugestellte Ereignisse über `id` im Body erkennen.
 * `instanzPublicKeyPq` aus der Schlüsseldatei: mit ihm gilt nur hybrid, ohne ihn nur `EdDSA`.
 */
export async function verifyWebhook(
  instanzPublicKey: string,
  instanzPublicKeyPq: string | undefined,
  instanzId: string,
  webhookId: string,
  token: string,
  body: Bytes,
  now: number,
): Promise<WebhookClaims> {
  const claims = await verifyCompact<WebhookClaims>(
    token,
    TYP_EVENT,
    instanzPublicKey,
    instanzPublicKeyPq,
  );
  if (claims.iss !== instanzId) throw new Error("Absender");
  if (claims.aud !== webhookId) throw new Error("Ziel");
  if (claims.bh !== (await sha256B64(body))) throw new Error("Body");
  const lebt =
    claims.exp > claims.iat &&
    claims.exp - claims.iat <= EVENT_LIFETIME_S &&
    claims.iat <= now + CLOCK_TOLERANCE_S &&
    claims.exp >= now - CLOCK_TOLERANCE_S;
  if (!lebt) throw new Error("Zeit");
  return claims;
}
