/**
 * Prüft den TypeScript-Referenz-Client (`docs/api/clients/typescript/machineClient.ts`) gegen die
 * Testvektoren des Maschinenzugangs (LLH-1652, design.md D9; hybrid seit LLH-2654). Dieselbe Datei
 * prüfen Server, Rust-Client und Python-Beispiel; ein abweichendes JWS heißt, dass die Doku nicht
 * reicht. WebCrypto signiert ML-DSA randomisiert: Kopf, Claims und Ed25519-Teil sind bytegleich,
 * der ML-DSA-Teil muss gelten.
 */
import { describe, expect, it } from 'vitest';
import vektoren from '../../../docs/api/machine-auth-testvektoren.json';
import {
  ALG_EDDSA,
  b64,
  deriveCode,
  finishRedeem,
  hybridMessage,
  keyFromSeeds,
  parseB64,
  prepareRedeem,
  signRequest,
  TYP_REQUEST,
  verifyResponse,
  verifyWebhook,
  type Credentials,
  type RedeemResponse,
} from '../../../docs/api/clients/typescript/machineClient';

const enc = new TextEncoder();
const schluessel = () => keyFromSeeds(vektoren.client_private_key, vektoren.client_private_key_pq);
const cred: Credentials = {
  zugang_id: vektoren.zugang_id,
  instanz_id: vektoren.instanz_id,
  base_url: 'https://hub.example',
  private_key: vektoren.client_private_key,
  public_key: vektoren.client_public_key,
  instanz_public_key: vektoren.instanz_public_key,
  private_key_pq: vektoren.client_private_key_pq,
  public_key_pq: vektoren.client_public_key_pq,
  instanz_public_key_pq: vektoren.instanz_public_key_pq,
};

async function mlDsaGilt(oeffentlich: string, sig: Uint8Array, nachricht: Uint8Array) {
  const key = await crypto.subtle.importKey(
    'raw-public' as 'raw',
    parseB64(oeffentlich),
    { name: 'ML-DSA-65' },
    false,
    ['verify'],
  );
  return crypto.subtle.verify(
    { name: 'ML-DSA-65' },
    key,
    new Uint8Array(sig),
    new Uint8Array(nachricht),
  );
}

describe('Maschinenzugang: TypeScript-Client gegen die Testvektoren', () => {
  it('leitet aus den Seeds dieselben öffentlichen Schlüssel ab', async () => {
    const k = await schluessel();
    expect(k.publicKey).toBe(vektoren.client_public_key);
    expect(k.publicKeyPq).toBe(vektoren.client_public_key_pq);
    const i = await keyFromSeeds(vektoren.instanz_private_key, vektoren.instanz_private_key_pq);
    expect(i.publicKeyPq).toBe(vektoren.instanz_public_key_pq);
  });

  it('leitet aus dem Code dieselben Werte ab und baut dieselbe Einlöse-Anfrage', async () => {
    const d = await deriveCode(vektoren.code);
    expect(d.lookup).toBe(vektoren.redeem_request.lookup);
    const { request } = await prepareRedeem(vektoren.code, await schluessel());
    expect(request).toEqual(vektoren.redeem_request);
  });

  it('prüft die Antwort aufs Einlösen und lehnt eine fremde oder nicht hybride ab', async () => {
    const d = await deriveCode(vektoren.code);
    const k = await schluessel();
    const antwort = vektoren.redeem_response as RedeemResponse;
    const c = await finishRedeem(d, k, 'https://hub.example/', antwort);
    expect(c).toEqual(cred);
    await expect(
      finishRedeem(d, k, 'https://x', { ...antwort, zugang_id: 'anderer' }),
    ).rejects.toThrow('Prüfwert');
    await expect(
      finishRedeem(d, k, 'https://x', {
        ...antwort,
        instanz_public_key_pq: { ...antwort.instanz_public_key_pq!, pub: k.publicKeyPq },
      }),
    ).rejects.toThrow('Prüfwert');
    await expect(
      finishRedeem(d, k, 'https://x', { ...antwort, instanz_public_key_pq: undefined }),
    ).rejects.toThrow('hybrid');
  });

  it('signiert jede Anfrage hybrid: alles bytegleich bis auf den ML-DSA-Teil, und der gilt', async () => {
    for (const a of vektoren.requests) {
      const auth = await signRequest(cred, a.method, a.path, enc.encode(a.body), a.iat, a.jti);
      const jws = auth.replace(/^Machine /, '');
      const [h, c, s] = jws.split('.');
      const [vh, vc, vs] = a.jws.split('.');
      expect(`${h}.${c}`).toBe(`${vh}.${vc}`);
      const sig = parseB64(s!);
      expect(b64(sig.slice(0, 64))).toBe(b64(parseB64(vs!).slice(0, 64)));
      const m = hybridMessage(TYP_REQUEST, `${h}.${c}`);
      expect(await mlDsaGilt(vektoren.client_public_key_pq, sig.slice(64), m)).toBe(true);
      expect(await mlDsaGilt(vektoren.client_public_key_pq, parseB64(vs!).slice(64), m)).toBe(true);
    }
  });

  it('signiert mit einer Schlüsseldatei von vor LLH-2654 weiter EdDSA', async () => {
    const alt: Credentials = { ...cred, private_key_pq: undefined, public_key_pq: undefined };
    const a = vektoren.requests[0]!;
    const auth = await signRequest(alt, a.method, a.path, enc.encode(a.body), a.iat, a.jti);
    const kopf = JSON.parse(new TextDecoder().decode(parseB64(auth.split(' ')[1]!.split('.')[0]!)));
    expect(kopf.alg).toBe(ALG_EDDSA);
  });

  it('prüft die Antwortsignatur der Instanz', async () => {
    const r = vektoren.response;
    await verifyResponse(cred, r.jws, r.req, r.status, enc.encode(r.body), r.iat);
    await expect(
      verifyResponse(cred, r.jws, 'andere', r.status, enc.encode(r.body), r.iat),
    ).rejects.toThrow('Bezug');
    // Ohne ML-DSA-Schlüssel der Instanz gilt nur EdDSA: eine hybride Antwort ist dann ein Typfehler.
    await expect(
      verifyResponse(
        { ...cred, instanz_public_key_pq: undefined },
        r.jws,
        r.req,
        r.status,
        enc.encode(r.body),
        r.iat,
      ),
    ).rejects.toThrow('Typ');
  });

  it('prüft Webhook-Zustellungen und meldet je ungültigem Fall den Grund (LLH-1656)', async () => {
    const w = vektoren.webhooks;
    for (const f of w.faelle) {
      const pruefung = verifyWebhook(
        vektoren.instanz_public_key,
        vektoren.instanz_public_key_pq,
        vektoren.instanz_id,
        f.webhook_id,
        f.jws,
        enc.encode(f.body),
        f.now,
      );
      if (f.fehler == null)
        await expect(pruefung, f.name).resolves.toMatchObject({ aud: w.webhook_id });
      else await expect(pruefung, f.name).rejects.toThrow(f.fehler);
    }
  });
});
