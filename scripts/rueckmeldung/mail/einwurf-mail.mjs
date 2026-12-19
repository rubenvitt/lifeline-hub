/**
 * Rückmeldung aus einer E-Mail an rueckmeldung@lifeline-hub.de für den Zunder-Eingang bauen
 * (LLH-2517). Reine Funktionen über eine von postal-mime zerlegte Mail; den Worker drumherum
 * stellt `handler.mjs`, Regeln in `scripts/AGENTS.md`, „Rückmeldungen“.
 *
 * DIE MAIL: Die App öffnet sie mit Betreff „Rückmeldung“ und den Zeilen `Version:`,
 * `Oberfläche:` und `Bereich der App:` im Text (`frontend/src/rueckmeldung/adresse.ts`). Die
 * Angaben wandern in den Kontextblock, der Titel kommt aus dem Betreff, wenn er mehr sagt als
 * „Rückmeldung“, sonst aus der ersten Zeile der Beobachtung.
 *
 * EIN FADEN, EINE AUFGABE: `external_id` hängt an der Message-ID des Fadenanfangs. Antworten
 * und Ergänzungen treffen damit die vorhandene Aufgabe (Zunder antwortet 200) und bleiben im
 * Postfach.
 *
 * KEIN `type`, KEINE `links` (Lehre aus IDA-251, wie der GitHub-Weg). Fremder Text geht nur als
 * Daten in JSON.
 */
import { BESCHREIBUNG_MAX, TITEL_MAX, einzeilig } from '../zunder.mjs';

/** Kopf an der weitergeleiteten Mail mit dem Ergebnis des Einwurfs. */
export const EINWURF_KOPF = 'X-Lifeline-Einwurf';

/** Titel, wenn weder Betreff noch Text etwas hergeben. */
const ERSATZTITEL = 'Rückmeldung per E-Mail';

/** Die Angaben der App, je Zeile `Name: Wert`; die Namen wie in `adresse.ts`. */
const ANGABEN = { version: 'Version', oberflaeche: 'Oberfläche', bereich: 'Bereich der App' };

/** Vorsilben von Antworten und Weiterleitungen, auch deutsch (Outlook). */
const VORSILBE = /^\s*(?:(?:re|aw|antw|wg|fw|fwd|wtr)\s*:\s*)+/i;

/** Betreff ohne Vorsilben. */
function bareSubject(subject) {
  return einzeilig(String(subject ?? '').replace(VORSILBE, ''), 1000);
}

/** Message-IDs aus einem Kopf: Text mit `<…>`-Teilen oder schon eine Liste (postal-mime). */
function messageIds(wert) {
  if (Array.isArray(wert)) return wert.flatMap(messageIds);
  const text = String(wert ?? '');
  const treffer = text.match(/<[^<>\s]+>/g);
  if (treffer) return treffer;
  return text.trim() ? text.trim().split(/\s+/) : [];
}

/** Message-ID des Fadenanfangs: erste aus `References`, sonst `In-Reply-To`, sonst die eigene. */
export function findThreadStart(email) {
  return messageIds(email.references)[0] ?? messageIds(email.inReplyTo)[0] ?? messageIds(email.messageId)[0] ?? '';
}

/** Wert eines Kopfes (postal-mime: `headers` = `[{ key, value }]`, `key` klein geschrieben). */
function header(email, name) {
  const eintrag = (email.headers ?? []).find(({ key }) => String(key).toLowerCase() === name);
  return eintrag ? String(eintrag.value ?? '').trim() : null;
}

/**
 * Autoantwort oder Bounce (RFC 3834, übliche Köpfe von Abwesenheitsnotizen, leerer Rückweg,
 * Systemabsender). Solche Mails werden weitergeleitet, aber nicht eingeworfen.
 */
export function isAutoReply(email) {
  const auto = header(email, 'auto-submitted');
  if (auto && auto.toLowerCase() !== 'no') return true;
  if (header(email, 'x-autoreply') !== null || header(email, 'x-autorespond') !== null) return true;
  if (/^(bulk|junk|list|auto_reply)$/i.test(header(email, 'precedence') ?? '')) return true;
  if ((header(email, 'return-path') ?? '').replace(/\s/g, '') === '<>') return true;
  return /^(mailer-daemon|postmaster)@/i.test(email.from?.address ?? '');
}

/** HTML grob als Text: Blöcke werden Absätze, Tags fallen weg, Entitäten werden Zeichen. */
function htmlToText(html) {
  return String(html)
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote)>/gi, '\n\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Zerlegt den Text in Angaben (`{ version, oberflaeche, bereich }`) und die Beobachtung. */
function splitAngaben(text) {
  const angaben = {};
  const rest = [];
  for (const zeile of text.replace(/\r\n/g, '\n').split('\n')) {
    const treffer = /^\s*([^:>]+?)\s*:\s*(.*)$/.exec(zeile);
    const id = treffer && Object.keys(ANGABEN).find((schluessel) => ANGABEN[schluessel] === treffer[1]);
    if (id && !(id in angaben)) angaben[id] = treffer[2].trim();
    else rest.push(zeile);
  }
  return { angaben, beobachtung: rest.join('\n').trim() };
}

/** Erste Zeile der Beobachtung, die weder leer noch zitiert ist. */
function firstLine(beobachtung) {
  return beobachtung.split('\n').find((zeile) => zeile.trim() && !zeile.trimStart().startsWith('>'))?.trim() ?? '';
}

/** Inline-Code, der einen Backtick im Wert übersteht. */
function code(wert) {
  return `\`${einzeilig(wert).replace(/`/g, "'")}\``;
}

/** Datum der Mail in deutscher Ortszeit, z. B. „19.12.2026, 10:30“; leer, wenn ungültig. */
function formatDate(wert) {
  const datum = new Date(wert ?? '');
  if (Number.isNaN(datum.getTime())) return '';
  return new Intl.DateTimeFormat('de-DE', {
    timeZone: 'Europe/Berlin',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(datum);
}

/** SHA-256 als Hex, über Web Crypto (Node und Worker). */
async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Baut den Body für `POST /intake/v1/tasks` aus einer zerlegten Mail. */
export async function buildMailEinwurf(email) {
  const text = email.text?.trim() ? email.text : htmlToText(email.html ?? '');
  const { angaben, beobachtung } = splitAngaben(text);

  const betreff = bareSubject(email.subject);
  const sicherheit = /^sicherheit\s*:/i.test(betreff);
  const standard = !betreff || betreff.toLowerCase() === 'rückmeldung';
  const titel = einzeilig(standard ? firstLine(beobachtung) : betreff, TITEL_MAX) || ERSATZTITEL;

  const absender = [einzeilig(email.from?.name), email.from?.address ? `<${einzeilig(email.from.address)}>` : '']
    .filter(Boolean)
    .join(' ');
  const ort = [];
  if (angaben.version) ort.push(`**Version:** ${code(angaben.version)}`);
  if (angaben.oberflaeche) ort.push(`**Oberfläche:** ${einzeilig(angaben.oberflaeche)}`);
  if (angaben.bereich) ort.push(`**Bereich:** ${code(angaben.bereich)}`);
  const datum = formatDate(email.date);
  const anhaenge = (email.attachments ?? []).map(({ filename }) => einzeilig(filename) || '(ohne Namen)');
  const kontext = [
    `**Art:** ${sicherheit ? 'Sicherheitsmeldung' : 'Rückmeldung per E-Mail'}`,
    `**Von:** ${absender || 'unbekannt'}`,
    ort.length ? ort.join(' · ') : null,
    `**Eingang:** E-Mail${datum ? ` vom ${datum}` : ''} an rueckmeldung@`,
    anhaenge.length ? `**Anhänge:** ${anhaenge.join(', ')}` : null,
  ]
    .filter(Boolean)
    .join('  \n');

  const fuss = `\n\n---\n\n${kontext}`;
  let inhalt = beobachtung || '(ohne Text)';
  const platz = BESCHREIBUNG_MAX - fuss.length;
  if (inhalt.length > platz) {
    const hinweis = '\n\n… gekürzt, vollständig im Postfach.';
    inhalt = inhalt.slice(0, platz - hinweis.length) + hinweis;
  }

  const faden = findThreadStart(email) || `${email.from?.address ?? ''}|${email.date ?? ''}|${betreff}`;
  return {
    external_id: `mail-${(await sha256Hex(faden)).slice(0, 32)}`,
    title: titel,
    description: inhalt + fuss,
  };
}
