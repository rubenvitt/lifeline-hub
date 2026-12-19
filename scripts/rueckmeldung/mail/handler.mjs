/**
 * Email-Handler des Workers `rueckmeldung-mail` (LLH-2517): Mail zerlegen, in den Zunder-Eingang
 * einwerfen, ans Postfach weiterleiten. Die Abhängigkeiten (postal-mime, Zunder-Aufruf,
 * Protokoll) kommen herein, damit `node --test` den Ablauf ohne Cloudflare prüft; `worker.mjs`
 * setzt die echten ein. Regeln: `scripts/AGENTS.md`, „Rückmeldungen“.
 *
 * NICHTS GEHT VERLOREN: Der Einwurf steckt in `try/catch`, die Weiterleitung läuft immer, mit dem
 * Ergebnis im Kopf `X-Lifeline-Einwurf` (`eingeworfen LLHE-n`, `fehlgeschlagen`,
 * `uebersprungen`). Scheitert erst die Weiterleitung, wirft der Handler: Cloudflare meldet dem
 * Absender einen vorübergehenden Fehler, sein Server stellt erneut zu, und `external_id` hält
 * den zweiten Einwurf einfach.
 *
 * PROTOKOLL nur Ergebnis, Kennung und Fehlerart, nie Adresse, Text oder Token.
 */
import { EINWURF_KOPF, buildMailEinwurf, isAutoReply } from './einwurf-mail.mjs';

/** Wirft ein und liefert den Wert für den Kopf. Wirft selbst nie. */
async function submit(message, env, { parse, einwerfen, log }) {
  let email;
  try {
    email = await parse(message.raw);
  } catch (fehler) {
    log(`Mail nicht zerlegbar (${fehler?.name ?? 'Fehler'}), nicht eingeworfen.`);
    return 'fehlgeschlagen';
  }
  if (isAutoReply(email)) {
    log('Autoantwort oder Bounce, nicht eingeworfen.');
    return 'uebersprungen';
  }
  if (!env.ZUNDER_URL || !env.ZUNDER_EINGANG_TOKEN) {
    log('ZUNDER_URL oder ZUNDER_EINGANG_TOKEN fehlt am Worker, nicht eingeworfen.');
    return 'fehlgeschlagen';
  }
  try {
    const einwurf = await buildMailEinwurf(email);
    const ergebnis = await einwerfen(einwurf, { zunderUrl: env.ZUNDER_URL, token: env.ZUNDER_EINGANG_TOKEN });
    if (!ergebnis.ok) {
      log(`Nicht eingeworfen: ${ergebnis.fehler ?? `Status ${ergebnis.status}`}`);
      return 'fehlgeschlagen';
    }
    log(`Eingeworfen als ${ergebnis.ref ?? '(ohne Kennung)'} (${ergebnis.status}).`);
    return ergebnis.ref ? `eingeworfen ${ergebnis.ref}` : 'eingeworfen';
  } catch (fehler) {
    log(`Einwurf abgebrochen (${fehler?.name ?? 'Fehler'}).`);
    return 'fehlgeschlagen';
  }
}

/**
 * Verarbeitet eine eingehende Mail (`message` wie im Email Worker: `raw`, `forward`). Liefert
 * den Wert des Kopfes; wirft nur, wenn die Weiterleitung scheitert.
 */
export async function handleEmail(message, env, abhaengig) {
  const ergebnis = await submit(message, env, abhaengig);
  const koepfe = new Headers();
  koepfe.set(EINWURF_KOPF, ergebnis);
  await message.forward(env.WEITERLEITEN_AN, koepfe);
  return ergebnis;
}
