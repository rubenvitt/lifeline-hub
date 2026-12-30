#!/usr/bin/env python3
"""Referenz-Beispiel für den Maschinenzugang der öffentlichen API von Lifeline Hub (ADR-0193,
Doku docs/api/maschinenzugang.md). Signiert hybrid: Ed25519 und ML-DSA-65 (FIPS 204). Braucht
nur `cryptography` mit ML-DSA (ab 47, pip install "cryptography>=47").

    python3 machine_client.py --selftest          # gegen docs/api/machine-auth-testvektoren.json
    python3 machine_client.py redeem URL CODE     # löst einen Code ein, schreibt lifeline-zugang.json
    python3 machine_client.py me lifeline-zugang.json
"""
import base64, hashlib, hmac, json, os, struct, sys, time, urllib.request

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
from cryptography.hazmat.primitives.asymmetric.mldsa import MLDSA65PrivateKey, MLDSA65PublicKey
from cryptography.hazmat.primitives.kdf.hkdf import HKDFExpand
from cryptography.hazmat.primitives import hashes, serialization

ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
SALT = b"lifeline-machine-client/1"
ALG_HYBRID = "EdDSA+ML-DSA-65"
HYBRID_PREFIX = b"lifeline-hub/hybrid/v1\n"


def b64(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def unb64(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def normalize_code(code: str) -> str:
    out = "".join({"O": "0", "I": "1", "L": "1"}.get(c, c) for c in code.upper() if c not in " -")
    if len(out) != 16 or any(c not in ALPHABET for c in out):
        raise ValueError("Code hat nicht 16 gültige Zeichen")
    return out


def derive_code(code: str):
    prk = hmac.new(SALT, normalize_code(code).encode(), hashlib.sha256).digest()  # HKDF-Extract
    exp = lambda info: HKDFExpand(hashes.SHA256(), 32, info).derive(prk)
    return b64(exp(b"suche")), exp(b"einloeser"), exp(b"aussteller")


def transcript(label: bytes, *parts: str) -> bytes:
    return label + b"".join(struct.pack(">I", len(p.encode())) + p.encode() for p in parts)


def mac(key: bytes, data: bytes) -> str:
    return b64(hmac.new(key, data, hashlib.sha256).digest())


def compact(obj) -> bytes:
    return json.dumps(obj, separators=(",", ":"), ensure_ascii=False).encode()


def hybrid_message(typ: str, eingabe: str) -> bytes:
    return HYBRID_PREFIX + typ.encode() + b"\n" + eingabe.encode()


def verify_compact(token: str, typ: str, ed_pub: str, pq_pub: str) -> dict:
    """Prüft ein hybrides JWS der Instanz: beide Teile müssen gelten, kein Rückfall auf EdDSA."""
    try:
        h, c, s = token.split(".")
        kopf = json.loads(unb64(h))
    except ValueError as e:
        raise ValueError("Signatur unlesbar") from e
    if kopf.get("alg") != ALG_HYBRID or kopf.get("typ") != typ:
        raise ValueError("Typ")
    sig, m = unb64(s), hybrid_message(typ, h + "." + c)
    try:
        if len(sig) != 64 + 3309:
            raise InvalidSignature
        Ed25519PublicKey.from_public_bytes(unb64(ed_pub)).verify(sig[:64], m)
        MLDSA65PublicKey.from_public_bytes(unb64(pq_pub)).verify(sig[64:], m)
    except InvalidSignature as e:
        raise ValueError("Signatur") from e
    return json.loads(unb64(c))


def sign_request(cred: dict, method: str, path: str, body: bytes, now: int, jti: str) -> str:
    """Signiert hybrid; ML-DSA signiert hier randomisiert, der Teil ist jedes Mal ein anderer."""
    typ = "lifeline-machine+jwt"
    header = {"alg": ALG_HYBRID, "typ": typ, "kid": cred["zugang_id"]}
    claims = {"iss": cred["zugang_id"], "aud": cred["instanz_id"], "iat": now, "exp": now + 60,
              "jti": jti, "htm": method.upper(), "htu": path,
              "bh": b64(hashlib.sha256(body).digest())}
    eingabe = b64(compact(header)) + "." + b64(compact(claims))
    m = hybrid_message(typ, eingabe)
    ed = Ed25519PrivateKey.from_private_bytes(unb64(cred["private_key"])).sign(m)
    pq = MLDSA65PrivateKey.from_seed_bytes(unb64(cred["private_key_pq"])).sign(m)
    return "Machine " + eingabe + "." + b64(ed + pq)


def verify_response(cred: dict, token: str, req_jti: str, status: int, body: bytes, now: int):
    cl = verify_compact(token, "lifeline-machine-response+jwt", cred["instanz_public_key"],
                        cred["instanz_public_key_pq"])
    ok = (cl["iss"] == cred["instanz_id"] and cl["aud"] == cred["zugang_id"]
          and cl["req"] == req_jti and cl["status"] == status
          and cl["bh"] == b64(hashlib.sha256(body).digest())
          and 0 < cl["exp"] - cl["iat"] <= 60 and cl["iat"] <= now + 300 and cl["exp"] >= now - 300)
    if not ok:
        raise ValueError("Antwortsignatur passt nicht")


def verify_webhook(instanz_public_key: str, instanz_public_key_pq: str, instanz_id: str,
                   webhook_id: str, token: str, body: bytes, now: int) -> dict:
    """Prüft eine eingehende Webhook-Zustellung (LLH-1656): `token` ist der Kopf
    `Lifeline-Signature`, `body` die empfangenen Bytes, `webhook_id` die Kennung des Webhooks von
    der Seite „Anbindungen“. Wirft ValueError mit dem Grund (Typ, Signatur, Absender, Ziel, Body,
    Zeit). Erst danach den Body parsen; doppelt zugestellte Ereignisse über `id` erkennen."""
    cl = verify_compact(token, "lifeline-event+jwt", instanz_public_key, instanz_public_key_pq)
    if cl["iss"] != instanz_id:
        raise ValueError("Absender")
    if cl["aud"] != webhook_id:
        raise ValueError("Ziel")
    if cl["bh"] != b64(hashlib.sha256(body).digest()):
        raise ValueError("Body")
    if not (0 < cl["exp"] - cl["iat"] <= 300 and cl["iat"] <= now + 300 and cl["exp"] >= now - 300):
        raise ValueError("Zeit")
    return cl


def public_keys(ed_seed: bytes, pq_seed: bytes) -> tuple[str, str]:
    raw = (serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    ed = Ed25519PrivateKey.from_private_bytes(ed_seed).public_key().public_bytes(*raw)
    pq = MLDSA65PrivateKey.from_seed_bytes(pq_seed).public_key().public_bytes_raw()
    return b64(ed), b64(pq)


def redeem_request(code: str, ed_seed: bytes, pq_seed: bytes):
    pub, pub_pq = public_keys(ed_seed, pq_seed)
    lookup, k_redeemer, k_issuer = derive_code(code)
    anfrage = {"lookup": lookup, "public_key": {"kty": "OKP", "crv": "Ed25519", "x": pub},
               "public_key_pq": {"kty": "AKP", "alg": "ML-DSA-65", "pub": pub_pq},
               "proof": mac(k_redeemer, transcript(b"machine-einloeser", lookup, pub, pub_pq))}
    return anfrage, k_issuer


def redeem(base_url: str, code: str) -> dict:
    ed_seed, pq_seed = os.urandom(32), os.urandom(32)
    anfrage, k_issuer = redeem_request(code, ed_seed, pq_seed)
    req = urllib.request.Request(base_url.rstrip("/") + "/api/v1/access/redeem", data=compact(anfrage),
                                 headers={"Content-Type": "application/json"}, method="POST")
    antwort = json.load(urllib.request.urlopen(req))
    return finish_redeem(anfrage, k_issuer, ed_seed, pq_seed, base_url, antwort)


def finish_redeem(anfrage, k_issuer, ed_seed, pq_seed, base_url, a) -> dict:
    pq = a.get("instanz_public_key_pq")
    if not pq or pq.get("kty") != "AKP" or pq.get("alg") != "ML-DSA-65":
        raise ValueError("Instanz signiert nicht hybrid")
    pub, pub_pq = anfrage["public_key"]["x"], anfrage["public_key_pq"]["pub"]
    t = transcript(b"machine-aussteller", anfrage["lookup"], pub, a["instanz_id"],
                   a["instanz_public_key"]["x"], a["zugang_id"], pub_pq, pq["pub"])
    if not hmac.compare_digest(mac(k_issuer, t), a["proof"]):
        raise ValueError("Prüfwert der Instanz passt nicht")
    return {"zugang_id": a["zugang_id"], "instanz_id": a["instanz_id"], "base_url": base_url.rstrip("/"),
            "private_key": b64(ed_seed), "public_key": pub, "instanz_public_key": a["instanz_public_key"]["x"],
            "private_key_pq": b64(pq_seed), "public_key_pq": pub_pq, "instanz_public_key_pq": pq["pub"]}


def me(cred: dict) -> dict:
    jti, now = b64(os.urandom(16)), int(time.time())
    req = urllib.request.Request(cred["base_url"] + "/api/v1/me",
                                 headers={"Authorization": sign_request(cred, "GET", "/api/v1/me", b"", now, jti)})
    with urllib.request.urlopen(req) as r:
        body = r.read()
        verify_response(cred, r.headers["Lifeline-Signature"], jti, r.status, body, now)
    return json.loads(body)


def selftest(pfad: str) -> None:
    v = json.load(open(pfad, encoding="utf-8"))
    ed_seed, pq_seed = unb64(v["client_private_key"]), unb64(v["client_private_key_pq"])
    anfrage, k_issuer = redeem_request(v["code"], ed_seed, pq_seed)
    assert anfrage == v["redeem_request"], "Einlöse-Anfrage"
    cred = finish_redeem(anfrage, k_issuer, ed_seed, pq_seed, "https://hub.example", v["redeem_response"])
    assert cred["instanz_public_key_pq"] == v["instanz_public_key_pq"]
    client_pq = MLDSA65PublicKey.from_public_bytes(unb64(v["client_public_key_pq"]))
    for a in v["requests"]:
        # Bytegleich bis auf den randomisierten ML-DSA-Teil; der muss gelten, auch der des Vektors.
        auth = sign_request(cred, a["method"], a["path"], a["body"].encode(), a["iat"], a["jti"])
        eingabe, sig = auth.removeprefix("Machine ").rsplit(".", 1)
        v_eingabe, v_sig = a["jws"].rsplit(".", 1)
        assert eingabe == v_eingabe, "JWS " + a["path"]
        assert unb64(sig)[:64] == unb64(v_sig)[:64], "Ed25519-Teil " + a["path"]
        m = hybrid_message("lifeline-machine+jwt", eingabe)
        client_pq.verify(unb64(sig)[64:], m)
        client_pq.verify(unb64(v_sig)[64:], m)
    r = v["response"]
    verify_response(cred, r["jws"], r["req"], r["status"], r["body"].encode(), r["iat"])
    for f in v["webhooks"]["faelle"]:
        try:
            verify_webhook(v["instanz_public_key"], v["instanz_public_key_pq"], v["instanz_id"],
                           f["webhook_id"], f["jws"], f["body"].encode(), f["now"])
            fehler = None
        except ValueError as e:
            fehler = str(e)
        assert fehler == f["fehler"], f"Webhook {f['name']}: {fehler} statt {f['fehler']}"
    print("Testvektoren: ok")


if __name__ == "__main__":
    args = sys.argv[1:]
    if args[:1] == ["--selftest"]:
        selftest(args[1] if len(args) > 1 else os.path.join(os.path.dirname(__file__), "..", "..",
                                                            "machine-auth-testvektoren.json"))
    elif args[:1] == ["redeem"] and len(args) == 3:
        ziel = "lifeline-zugang.json"
        # Die Datei entsteht VOR dem Einlösen: danach ist der Code verbraucht, und ein privater
        # Schlüssel, der nirgends landet, wäre verloren.
        try:
            fd = os.open(ziel, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        except FileExistsError:
            sys.exit(ziel + " gibt es schon; nicht überschrieben")
        try:
            cred = redeem(args[1], args[2])
        except Exception:
            os.close(fd)
            os.remove(ziel)
            raise
        with os.fdopen(fd, "w") as f:
            json.dump(cred, f, indent=2)
        print("Eingelöst: Zugang", cred["zugang_id"], "→", ziel)
    elif args[:1] == ["me"] and len(args) == 2:
        print(json.dumps(me(json.load(open(args[1]))), indent=2, ensure_ascii=False))
    else:
        sys.exit(__doc__)
