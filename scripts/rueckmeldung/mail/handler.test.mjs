// Selbsttest des Email-Handlers (LLH-2517): node --test scripts/rueckmeldung/mail/handler.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleEmail } from './handler.mjs';

const ENV = {
  ZUNDER_URL: 'https://zunder.example',
  ZUNDER_EINGANG_TOKEN: 'zi_geheim',
  WEITERLEITEN_AN: 'postfach@example.net',
};

const EMAIL = {
  headers: [],
  from: { address: 'tester@example.org', name: 'Erika Tester' },
  subject: 'Rückmeldung',
  messageId: '<erst@example.org>',
  date: '2026-12-19T09:30:00.000Z',
  text: 'Version: 1.0.0\n\nDer Filter springt zurück.',
  attachments: [],
};

/** Eine Mail wie im Worker: `raw` als Strom, `forward` merkt sich Adresse und Köpfe. */
function message({ forwardFehler = null } = {}) {
  const weitergeleitet = [];
  return {
    raw: 'roh',
    weitergeleitet,
    async forward(adresse, koepfe) {
      if (forwardFehler) throw forwardFehler;
      weitergeleitet.push({ adresse, kopf: koepfe.get('X-Lifeline-Einwurf') });
    },
  };
}

function abhaengig({ email = EMAIL, parse, einwerfen } = {}) {
  const zeilen = [];
  const aufrufe = [];
  return {
    zeilen,
    aufrufe,
    parse: parse ?? (async () => email),
    einwerfen:
      einwerfen ??
      (async (einwurf, optionen) => {
        aufrufe.push({ einwurf, optionen });
        return { ok: true, status: 201, ref: 'LLHE-7' };
      }),
    log: (zeile) => zeilen.push(zeile),
  };
}

test('eingeworfen: Weiterleitung ans Postfach mit Kennung im Kopf', async () => {
  const m = message();
  const d = abhaengig();
  const ergebnis = await handleEmail(m, ENV, d);
  assert.equal(ergebnis, 'eingeworfen LLHE-7');
  assert.deepEqual(m.weitergeleitet, [{ adresse: 'postfach@example.net', kopf: 'eingeworfen LLHE-7' }]);
  assert.equal(d.aufrufe.length, 1);
  assert.deepEqual(d.aufrufe[0].optionen, { zunderUrl: 'https://zunder.example', token: 'zi_geheim' });
  assert.equal(d.aufrufe[0].einwurf.title, 'Der Filter springt zurück.');
});

test('Autoantwort: kein Einwurf, Weiterleitung mit „uebersprungen“', async () => {
  const m = message();
  const d = abhaengig({ email: { ...EMAIL, headers: [{ key: 'auto-submitted', value: 'auto-replied' }] } });
  assert.equal(await handleEmail(m, ENV, d), 'uebersprungen');
  assert.equal(d.aufrufe.length, 0);
  assert.equal(m.weitergeleitet[0].kopf, 'uebersprungen');
});

test('Zunder lehnt ab: Weiterleitung mit „fehlgeschlagen“', async () => {
  const m = message();
  const d = abhaengig({ einwerfen: async () => ({ ok: false, status: 401, fehler: 'Zunder antwortet 401' }) });
  assert.equal(await handleEmail(m, ENV, d), 'fehlgeschlagen');
  assert.equal(m.weitergeleitet[0].kopf, 'fehlgeschlagen');
  assert.ok(d.zeilen.some((zeile) => zeile.includes('401')));
});

test('Einwurf wirft: Weiterleitung trotzdem, „fehlgeschlagen“', async () => {
  const m = message();
  const d = abhaengig({
    einwerfen: async () => {
      throw new Error('kaputt');
    },
  });
  assert.equal(await handleEmail(m, ENV, d), 'fehlgeschlagen');
  assert.equal(m.weitergeleitet.length, 1);
});

test('Zerlegen scheitert: Weiterleitung trotzdem, „fehlgeschlagen“', async () => {
  const m = message();
  const d = abhaengig({
    parse: async () => {
      throw new Error('kein MIME');
    },
  });
  assert.equal(await handleEmail(m, ENV, d), 'fehlgeschlagen');
  assert.equal(m.weitergeleitet.length, 1);
});

test('ohne Token: kein Aufruf, „fehlgeschlagen“, Weiterleitung', async () => {
  const m = message();
  const d = abhaengig();
  assert.equal(await handleEmail(m, { ...ENV, ZUNDER_EINGANG_TOKEN: '' }, d), 'fehlgeschlagen');
  assert.equal(d.aufrufe.length, 0);
  assert.equal(m.weitergeleitet.length, 1);
});

test('Weiterleitung scheitert: der Handler wirft, der Absender stellt erneut zu', async () => {
  const m = message({ forwardFehler: new Error('Ziel nicht bestätigt') });
  await assert.rejects(handleEmail(m, ENV, abhaengig()), /Ziel nicht bestätigt/);
});

test('Protokoll ohne Absenderadresse, Text und Token', async () => {
  for (const einwerfen of [
    undefined,
    async () => ({ ok: false, status: 500, fehler: 'Zunder antwortet 500' }),
  ]) {
    const d = abhaengig({ einwerfen });
    await handleEmail(message(), ENV, d);
    const alles = d.zeilen.join('\n');
    assert.ok(d.zeilen.length > 0);
    assert.ok(!alles.includes('tester@example.org'));
    assert.ok(!alles.includes('Filter'));
    assert.ok(!alles.includes('zi_geheim'));
  }
});
