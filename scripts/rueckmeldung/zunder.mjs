/**
 * Der Aufruf des Zunder-Eingangs (`POST /intake/v1/tasks`), gemeinsam für den GitHub-Weg
 * (`einwurf.mjs`, LLH-1549) und den Mail-Weg (`mail/`, LLH-2517). Ohne `node:`-Importe, damit
 * derselbe Code im Cloudflare-Worker läuft. Regeln: `scripts/AGENTS.md`, „Rückmeldungen“.
 */

/** Grenzen des Zunder-Eingangs (Vertrag 3.3): Titel 200, Beschreibung 20 000 Zeichen. */
export const TITEL_MAX = 200;
export const BESCHREIBUNG_MAX = 20_000;

/** Eine Zeile des Kontextblocks: Steuerzeichen und Zeilenumbrüche raus, Länge begrenzt. */
export function einzeilig(wert, max = 120) {
  const flach = String(wert ?? '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return flach.length > max ? `${flach.slice(0, max - 1)}…` : flach;
}

/** Frist je Anfrage (inklusive Antwortkörper) und Versuche beim Zunder-Eingang. */
export const FRIST_MS = 20_000;
export const VERSUCHE = 3;
/** Längste Wartezeit aus `Retry-After`, die noch abgewartet wird; sonst gleich aufgeben. */
const WARTE_MAX_MS = 30_000;

/** Wartet `ms` Millisekunden. */
export const schlafen = (ms) => new Promise((fertig) => setTimeout(fertig, ms));

/**
 * `Retry-After` in Millisekunden: Sekunden oder HTTP-Datum (RFC 9110). `null`, wenn der Kopf
 * fehlt oder ungültig ist; ein Datum in der Vergangenheit ergibt 0.
 */
export function warteAus(kopf, jetzt = Date.now()) {
  const wert = String(kopf ?? '').trim();
  if (!wert) return null;
  if (/^\d+$/.test(wert)) return Number(wert) * 1000;
  const datum = Date.parse(wert);
  return Number.isFinite(datum) ? Math.max(0, datum - jetzt) : null;
}

/**
 * Ein Versuch: `{ status, daten, warteMs }`, Status 0 bei Netzfehler oder abgelaufener Frist
 * (dann mit `grund`). `gegenueber` nennt die Gegenstelle in der Meldung.
 */
async function versuch(adresse, optionen, abruf, frist, gegenueber) {
  try {
    const antwort = await abruf(adresse, { ...optionen, signal: AbortSignal.timeout(frist) });
    let daten = null;
    try {
      daten = await antwort.json();
    } catch (fehler) {
      // kein JSON reicht, eine abgelaufene Frist beim Lesen nicht
      if (fehler?.name === 'TimeoutError' || fehler?.name === 'AbortError') throw fehler;
    }
    return { status: antwort.status, daten, warteMs: warteAus(antwort.headers?.get?.('retry-after')) };
  } catch (fehler) {
    const grund = fehler?.name === 'TimeoutError' ? `keine Antwort in ${frist / 1000} s` : (fehler?.message ?? fehler);
    return { status: 0, daten: null, warteMs: null, grund: `${gegenueber} nicht erreichbar: ${grund}` };
  }
}

/**
 * Wiederholt `versuch`, solange der Fehler vorübergehend ist: Netzfehler, Frist, 5xx und 429 mit
 * gültigem, kurzem `Retry-After` (ohne Angabe wäre jeder Versuch geraten). Höchstens `versuche`
 * Versuche; `fertig(status)` sagt, welcher Status kein Fehler ist. Liefert den letzten Versuch.
 */
export async function wiederholt(adresse, optionen, { abruf, frist, versuche, warte, gegenueber, fertig }) {
  let letzter;
  for (let nr = 1; nr <= versuche; nr += 1) {
    letzter = await versuch(adresse, optionen, abruf, frist, gegenueber);
    const { status, warteMs } = letzter;
    if (fertig(status)) return letzter;
    const kurzGedrosselt = status === 429 && warteMs !== null && warteMs <= WARTE_MAX_MS;
    const voruebergehend = status === 0 || status >= 500 || kurzGedrosselt;
    if (!voruebergehend || nr === versuche) break;
    await warte(status === 429 ? warteMs : 2_000 * nr);
  }
  return letzter;
}

/**
 * Schickt den Einwurf an Zunder. Ergebnis `{ ok, status, ref?, fehler? }`; wirft nie, damit der
 * Aufrufer das Issue in jedem Fall kennzeichnen kann.
 *
 * Jeder Versuch hat eine Frist (`FRIST_MS`, inklusive Antwortkörper), wiederholt wird nur
 * Vorübergehendes (`wiederholt`). Höchstens `VERSUCHE` Versuche, zusammen gut eine Minute, damit
 * im 5-Minuten-Job Zeit für die Kennzeichnung bleibt. Wiederholen ist sicher, weil
 * `external_id` den Einwurf idempotent macht.
 */
export async function einwerfen(
  einwurf,
  { zunderUrl, token, abruf = fetch, frist = FRIST_MS, versuche = VERSUCHE, warte = schlafen },
) {
  if (!zunderUrl || !token) {
    return { ok: false, status: 0, fehler: 'ZUNDER_URL oder ZUNDER_EINGANG_TOKEN fehlt.' };
  }
  const adresse = `${zunderUrl.replace(/\/+$/, '')}/intake/v1/tasks`;
  const optionen = {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(einwurf),
  };
  const fertig = (status) => status === 200 || status === 201;
  const { status, daten, grund } = await wiederholt(adresse, optionen, {
    abruf,
    frist,
    versuche,
    warte,
    gegenueber: 'Zunder',
    fertig,
  });
  if (fertig(status)) return { ok: true, status, ref: daten?.ref ?? null };
  const fehler = grund ?? `Zunder antwortet ${status} ${daten?.message ?? daten?.error ?? ''}`.trim();
  return { ok: false, status, fehler };
}
