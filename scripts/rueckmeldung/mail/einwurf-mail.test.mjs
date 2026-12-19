// Selbsttest des Mail-Einwurfs (LLH-2517): node --test scripts/rueckmeldung/mail/einwurf-mail.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BESCHREIBUNG_MAX, TITEL_MAX } from '../zunder.mjs';
import { buildMailEinwurf, findThreadStart, isAutoReply } from './einwurf-mail.mjs';

/** Die Angaben, wie die App sie in die vorbefüllte Mail schreibt (`rueckmeldung/adresse.ts`). */
const ANGABEN = 'Version: 1.0.0-beta.1\nOberfläche: Desktop-App (macOS)\nBereich der App: /einsatz/:id/etb';

/** Eine Mail, wie postal-mime sie zerlegt. */
function mail(mehr = {}) {
  return {
    headers: [],
    from: { address: 'tester@example.org', name: 'Erika Tester' },
    subject: 'Rückmeldung',
    messageId: '<erst@example.org>',
    date: '2026-12-19T09:30:00.000Z',
    text: `${ANGABEN}\n\nDer Filter springt zurück.\nNach dem Speichern steht er wieder auf „Alle“.\n`,
    attachments: [],
    ...mehr,
  };
}

test('Standardbetreff: Titel ist die erste Zeile der Beobachtung, Angaben stehen im Kontext', async () => {
  const einwurf = await buildMailEinwurf(mail());
  assert.equal(einwurf.title, 'Der Filter springt zurück.');
  assert.ok(!einwurf.description.includes('Version: 1.0.0'), 'Angabe-Zeile bleibt nicht im Text');
  assert.ok(einwurf.description.startsWith('Der Filter springt zurück.\nNach dem Speichern'));
  assert.match(einwurf.description, /\*\*Version:\*\* `1\.0\.0-beta\.1`/);
  assert.match(einwurf.description, /\*\*Oberfläche:\*\* Desktop-App \(macOS\)/);
  assert.match(einwurf.description, /\*\*Bereich:\*\* `\/einsatz\/:id\/etb`/);
  assert.match(einwurf.description, /\*\*Art:\*\* Rückmeldung per E-Mail/);
});

test('eigener Betreff wird der Titel', async () => {
  const einwurf = await buildMailEinwurf(mail({ subject: 'Filter springt zurück' }));
  assert.equal(einwurf.title, 'Filter springt zurück');
});

test('„AW:“/„Re:“ vor dem Standardbetreff zählt wie der Standardbetreff', async () => {
  for (const subject of ['AW: Rückmeldung', 'Re: Re: Rückmeldung', 'WG: rückmeldung ', 'Fwd: Rückmeldung']) {
    const einwurf = await buildMailEinwurf(mail({ subject }));
    assert.equal(einwurf.title, 'Der Filter springt zurück.', subject);
  }
});

test('Sicherheitsmeldung: Titel beginnt mit „Sicherheit:“, Art ist markiert', async () => {
  const einwurf = await buildMailEinwurf(mail({ subject: 'AW: Sicherheit: Skript im ETB-Eintrag' }));
  assert.equal(einwurf.title, 'Sicherheit: Skript im ETB-Eintrag');
  assert.match(einwurf.description, /\*\*Art:\*\* Sicherheitsmeldung/);
});

test('nur HTML: Titel und Angaben kommen aus dem HTML', async () => {
  const einwurf = await buildMailEinwurf(
    mail({
      text: undefined,
      html: '<div><p>Version: 1.0.0</p><p>Karte bleibt <b>leer</b></p><p>Seit gestern.</p></div>',
    }),
  );
  assert.equal(einwurf.title, 'Karte bleibt leer');
  assert.match(einwurf.description, /\*\*Version:\*\* `1\.0\.0`/);
  assert.ok(!einwurf.description.includes('<p>'), 'keine Tags in der Beschreibung');
  assert.match(einwurf.description, /Karte bleibt leer\n+Seit gestern\./);
});

test('ohne Text und mit Standardbetreff: Ersatztitel', async () => {
  const einwurf = await buildMailEinwurf(mail({ text: ANGABEN }));
  assert.equal(einwurf.title, 'Rückmeldung per E-Mail');
});

test('zitierte Zeilen werden nie der Titel', async () => {
  const einwurf = await buildMailEinwurf(
    mail({ text: '> Am 18.12. schrieb jemand:\n> Wie sieht es aus?\n\nImmer noch kaputt.' }),
  );
  assert.equal(einwurf.title, 'Immer noch kaputt.');
});

test('Fadenanfang: erste ID aus References, sonst In-Reply-To, sonst die eigene', () => {
  assert.equal(findThreadStart(mail({ references: '<a@x> <b@x>', inReplyTo: '<b@x>' })), '<a@x>');
  assert.equal(findThreadStart(mail({ references: ['<a@x>', '<b@x>'] })), '<a@x>');
  assert.equal(findThreadStart(mail({ inReplyTo: '<b@x>' })), '<b@x>');
  assert.equal(findThreadStart(mail()), '<erst@example.org>');
});

test('Antwort im Faden trifft dieselbe external_id wie die erste Mail', async () => {
  const erste = await buildMailEinwurf(mail());
  const antwort = await buildMailEinwurf(
    mail({
      messageId: '<antwort@example.org>',
      inReplyTo: '<ruben@example.net>',
      references: '<erst@example.org> <ruben@example.net>',
      subject: 'Re: Rückmeldung',
      text: 'Noch ein Bild dazu.',
    }),
  );
  assert.match(erste.external_id, /^mail-[0-9a-f]{32}$/);
  assert.equal(antwort.external_id, erste.external_id);
  const andere = await buildMailEinwurf(mail({ messageId: '<zwei@example.org>' }));
  assert.notEqual(andere.external_id, erste.external_id);
});

test('ohne Message-ID: stabile ID aus Absender, Datum und Betreff', async () => {
  const a = await buildMailEinwurf(mail({ messageId: undefined }));
  const b = await buildMailEinwurf(mail({ messageId: undefined }));
  assert.match(a.external_id, /^mail-[0-9a-f]{32}$/);
  assert.equal(a.external_id, b.external_id);
});

test('Kontext nennt Absender und Anhänge nur mit Namen', async () => {
  const einwurf = await buildMailEinwurf(
    mail({
      attachments: [
        { filename: 'bildschirm.png', mimeType: 'image/png', content: new Uint8Array([1, 2, 3]) },
        { filename: null, mimeType: 'text/plain', content: 'x' },
      ],
    }),
  );
  assert.match(einwurf.description, /\*\*Von:\*\* Erika Tester <tester@example\.org>/);
  assert.match(einwurf.description, /\*\*Anhänge:\*\* bildschirm\.png, \(ohne Namen\)/);
  assert.match(einwurf.description, /\*\*Eingang:\*\* E-Mail vom 19\.12\.2026, 10:30 an rueckmeldung@/);
});

test('zu langer Text wird gekürzt, der Kontext bleibt', async () => {
  const einwurf = await buildMailEinwurf(mail({ text: `Anfang\n${'x'.repeat(30_000)}` }));
  assert.ok(einwurf.description.length <= BESCHREIBUNG_MAX);
  assert.match(einwurf.description, /… gekürzt, vollständig im Postfach\./);
  assert.match(einwurf.description, /\*\*Von:\*\*/);
});

test('Titel ist einzeilig, ohne Steuerzeichen und höchstens 200 Zeichen lang', async () => {
  const einwurf = await buildMailEinwurf(mail({ subject: `Fehler\t\u0007${'y'.repeat(300)}` }));
  assert.ok(einwurf.title.length <= TITEL_MAX);
  assert.ok(!/[\u0000-\u001f]/.test(einwurf.title));
});

test('kein type und keine links an das Eingangsprojekt', async () => {
  const einwurf = await buildMailEinwurf(mail());
  assert.deepEqual(Object.keys(einwurf).sort(), ['description', 'external_id', 'title']);
});

test('Autoantworten und Bounces werden erkannt', () => {
  const kopf = (key, value) => mail({ headers: [{ key, value }] });
  assert.equal(isAutoReply(kopf('auto-submitted', 'auto-replied')), true);
  assert.equal(isAutoReply(kopf('auto-submitted', 'no')), false);
  assert.equal(isAutoReply(kopf('precedence', 'bulk')), true);
  assert.equal(isAutoReply(kopf('precedence', 'Auto_Reply')), true);
  assert.equal(isAutoReply(kopf('x-autoreply', 'yes')), true);
  assert.equal(isAutoReply(kopf('return-path', '<>')), true);
  assert.equal(isAutoReply(mail({ from: { address: 'MAILER-DAEMON@mx.example.org', name: '' } })), true);
  assert.equal(isAutoReply(mail({ from: { address: 'postmaster@example.org', name: '' } })), true);
  assert.equal(isAutoReply(mail()), false);
});
