/**
 * Selbsttest der KI-Release-Notizen (`ki-notizen.mjs`) — läuft in Schritt 8 des Gates.
 *
 * Ohne Netz und ohne installierte Release-Werkzeuge: der Messages-API-Client und der
 * konventionelle Generator sind Attrappen. Geprüft wird nicht, was Claude schreibt, sondern was
 * an die API geht (Modell, keine Werkzeuge, Prompt mit allen Commits) und was die Hülle mit dem
 * Ergebnis tut. Die tragenden Aussagen sind die Rückfälle — jeder davon ist im Betrieb still,
 * ein Fehler dort stünde dauerhaft in CHANGELOG.md und im GitHub-Release.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  KI_MAX_TOKENS,
  KI_MODELL,
  commitsFuerPrompt,
  erzeugeNotizen,
  hasCredentials,
  istBrauchbar,
  kopfzeileAus,
  mitKopfzeile,
  promptAus,
} from './ki-notizen.mjs';

const KOPF =
  '## [1.0.0-alpha.36](https://github.com/rubenvitt/lifeline-hub/compare/v1.0.0-alpha.35...v1.0.0-alpha.36) (2026-09-23)';
const KONVENTIONELL = `${KOPF}\n\n### Features\n\n* **etb:** etwas (LFH-1)\n`;
const KI_TEXT = '## Einsatztagebuch\n\nDas ETB kann jetzt etwas.\n\n### Details\n\n- Punkt';

function stille() {
  const zeilen = [];
  const merk = (art) => (text) => zeilen.push([art, text]);
  return { log: merk('log'), warn: merk('warn'), error: merk('error'), zeilen };
}

function kontext(ueberschreiben = {}) {
  return {
    logger: stille(),
    env: { ANTHROPIC_API_KEY: 'sk-test' },
    nextRelease: { version: '1.0.0-alpha.36' },
    commits: [{ message: 'feat(etb): etwas (LFH-1)\n\nText', hash: 'abc1234def' }],
    ...ueberschreiben,
  };
}

/** Eine Antwort der Messages-API, wie `client.messages.create` sie liefert. */
function antwort(text, stop_reason = 'end_turn') {
  return {
    role: 'assistant',
    stop_reason,
    content: [
      { type: 'thinking', thinking: '', signature: 'sig' },
      { type: 'text', text },
    ],
  };
}

/**
 * Baut die Hülle mit einer Client-Attrappe. `erstelle` bekommt die Parameter von
 * `messages.create` und liefert die Antwort (oder wirft).
 */
function hülle({ erstelle = async () => antwort(KI_TEXT) } = {}) {
  const aufrufe = { create: [], clients: 0, konventionell: 0 };
  const generateNotes = erzeugeNotizen({
    neuerClient: async () => {
      aufrufe.clients += 1;
      return {
        messages: {
          create: async (params) => {
            aufrufe.create.push(params);
            return erstelle(params);
          },
        },
      };
    },
    konventionell: async () => {
      aufrufe.konventionell += 1;
      return KONVENTIONELL;
    },
  });
  return { generateNotes, aufrufe };
}

const CONFIG = {
  preset: 'conventionalcommits',
  promptTemplate: 'Version {{version}}\n```json\n{{commits}}\n```\nEnde',
};

test('KI-Text bekommt die Kopfzeile der konventionellen Notizen, Überschriften eine Ebene tiefer', async () => {
  const { generateNotes } = hülle();
  const notizen = await generateNotes(CONFIG, kontext());
  assert.equal(
    notizen,
    `${KOPF}\n\n### Einsatztagebuch\n\nDas ETB kann jetzt etwas.\n\n#### Details\n\n- Punkt\n`,
  );
});

test('an die API geht EIN Aufruf: festes Modell, keine Werkzeuge, kein System-Prompt, Prompt mit den Commits', async () => {
  const { generateNotes, aufrufe } = hülle();
  await generateNotes(CONFIG, kontext());
  assert.equal(aufrufe.create.length, 1);
  const [params] = aufrufe.create;
  assert.equal(params.model, KI_MODELL);
  assert.equal(params.model, 'claude-sonnet-5-5');
  assert.equal(params.max_tokens, KI_MAX_TOKENS);
  // Keine Werkzeuge, also nichts, womit das Modell den Arbeitsbaum oder ein Token lesen könnte.
  assert.equal('tools' in params, false);
  assert.equal('tool_choice' in params, false);
  assert.equal('system' in params, false);
  assert.deepEqual(Object.keys(params).sort(), ['max_tokens', 'messages', 'model']);
  assert.equal(params.messages.length, 1);
  assert.equal(params.messages[0].role, 'user');
  const prompt = params.messages[0].content;
  assert.equal(typeof prompt, 'string');
  assert.ok(prompt.startsWith('Version 1.0.0-alpha.36\n'));
  assert.ok(prompt.includes(JSON.stringify('feat(etb): etwas (LFH-1)\n\nText')));
  assert.ok(prompt.includes('"hash": "abc1234"'));
  assert.equal(prompt.includes('{{'), false);
});

test('der zweite Aufruf derselben Version liefert denselben Text, ohne zweiten Modellaufruf', async () => {
  // semantic-release ruft generateNotes nach dem Versions-Commit erneut auf — der Text des
  // GitHub-Releases muss der aus CHANGELOG.md sein, nicht eine zweite Formulierung.
  let n = 0;
  const { generateNotes, aufrufe } = hülle({
    erstelle: async () => antwort(`## Fassung ${++n}\n\nText`),
  });
  const erster = await generateNotes(CONFIG, kontext());
  const zweiter = await generateNotes(CONFIG, kontext());
  assert.equal(zweiter, erster);
  assert.equal(aufrufe.create.length, 1);
});

test('der Rückfall wird ebenfalls gemerkt — kein zweiter Versuch nach dem Push', async () => {
  const { generateNotes, aufrufe } = hülle({ erstelle: async () => antwort('Nur Prosa.') });
  assert.equal(await generateNotes(CONFIG, kontext()), KONVENTIONELL);
  assert.equal(await generateNotes(CONFIG, kontext()), KONVENTIONELL);
  assert.equal(aufrufe.create.length, 1);
});

test('ohne Zugangsdaten: konventionelle Notizen, es entsteht nicht einmal ein Client', async () => {
  const { generateNotes, aufrufe } = hülle();
  const k = kontext({ env: {} });
  assert.equal(await generateNotes(CONFIG, k), KONVENTIONELL);
  assert.equal(aufrufe.clients, 0);
  assert.equal(aufrufe.create.length, 0);
  assert.ok(k.logger.zeilen.some(([art]) => art === 'warn'));
});

test('ohne Commits: konventionelle Notizen, kein Modellaufruf', async () => {
  const { generateNotes, aufrufe } = hülle();
  assert.equal(await generateNotes(CONFIG, kontext({ commits: [] })), KONVENTIONELL);
  assert.equal(aufrufe.create.length, 0);
});

const FEDERATION = {
  ANTHROPIC_FEDERATION_RULE_ID: 'fdrl_test',
  ANTHROPIC_ORGANIZATION_ID: '00000000-0000-0000-0000-000000000000',
  ANTHROPIC_SERVICE_ACCOUNT_ID: 'svac_test',
  ANTHROPIC_IDENTITY_TOKEN_FILE: '/tmp/gha-jwt',
};

test('mit Workload Identity Federation statt Schlüssel wird Claude gefragt', async () => {
  const { generateNotes, aufrufe } = hülle();
  await generateNotes(CONFIG, kontext({ env: FEDERATION }));
  assert.equal(aufrufe.create.length, 1);
});

test('hasCredentials: Schlüssel, Bearer-Token oder vollständige Federation — nichts Halbes', () => {
  assert.equal(hasCredentials({ ANTHROPIC_API_KEY: 'sk-test' }), true);
  assert.equal(hasCredentials({ ANTHROPIC_AUTH_TOKEN: 'sk-ant-oat01-test' }), true);
  assert.equal(hasCredentials(FEDERATION), true);
  assert.equal(
    hasCredentials({
      ...FEDERATION,
      ANTHROPIC_IDENTITY_TOKEN_FILE: undefined,
      ANTHROPIC_IDENTITY_TOKEN: 'eyJ…',
    }),
    true,
  );
  // Ohne Identitätstoken tauscht das SDK nichts — das wäre ein Fehler statt einer Warnung.
  assert.equal(hasCredentials({ ...FEDERATION, ANTHROPIC_IDENTITY_TOKEN_FILE: undefined }), false);
  assert.equal(hasCredentials({ ...FEDERATION, ANTHROPIC_SERVICE_ACCOUNT_ID: '' }), false);
  // Ein gelöschtes Secret kommt in GitHub Actions als leerer Wert an, nicht als fehlender.
  assert.equal(hasCredentials({ ANTHROPIC_API_KEY: '' }), false);
  assert.equal(hasCredentials({}), false);
  assert.equal(hasCredentials(undefined), false);
});

test('ein geworfener Fehler der API endet in den konventionellen Notizen, nicht im Abbruch', async () => {
  const { generateNotes } = hülle({
    erstelle: async () => {
      throw new Error('kaputt');
    },
  });
  const k = kontext();
  assert.equal(await generateNotes(CONFIG, k), KONVENTIONELL);
  assert.ok(k.logger.zeilen.some(([art, text]) => art === 'error' && text.includes('kaputt')));
});

test('ein Fehler schon beim Anlegen des Clients endet ebenfalls in den konventionellen Notizen', async () => {
  const generateNotes = erzeugeNotizen({
    neuerClient: async () => {
      throw new Error('kein SDK');
    },
    konventionell: async () => KONVENTIONELL,
  });
  const k = kontext();
  assert.equal(await generateNotes(CONFIG, k), KONVENTIONELL);
  assert.ok(k.logger.zeilen.some(([art, text]) => art === 'error' && text.includes('kein SDK')));
});

for (const stop of ['max_tokens', 'refusal']) {
  test(`eine Antwort mit stop_reason ${stop} wird nicht zum Release-Text`, async () => {
    // Abgeschnittene oder abgelehnte Notizen sähen gegliedert aus und gingen sonst durch.
    const { generateNotes } = hülle({ erstelle: async () => antwort(KI_TEXT, stop) });
    const k = kontext();
    assert.equal(await generateNotes(CONFIG, k), KONVENTIONELL);
    assert.ok(k.logger.zeilen.some(([art, text]) => art === 'error' && text.includes(stop)));
  });
}

test('Dauer, Ende, Ablehnungskategorie und Verbrauch stehen im Log', async () => {
  const { generateNotes } = hülle({
    erstelle: async () => ({
      ...antwort(KI_TEXT, 'refusal'),
      stop_details: { type: 'refusal', category: 'cyber' },
      usage: { input_tokens: 12, output_tokens: 3 },
    }),
  });
  const k = kontext();
  await generateNotes(CONFIG, k);
  const zeile = k.logger.zeilen.find(([art, text]) => art === 'log' && text.includes(' ms, stop_reason'));
  assert.ok(zeile, 'Verbrauchszeile fehlt');
  assert.ok(zeile[1].includes('stop_reason refusal (cyber)'));
  assert.ok(zeile[1].includes('"input_tokens":12'));
});

test('Vorrede vor der ersten Überschrift fällt weg', async () => {
  const { generateNotes } = hülle({
    erstelle: async () => antwort(`Hier sind die Notizen:\n\n${KI_TEXT}`),
  });
  const notizen = await generateNotes(CONFIG, kontext());
  assert.ok(notizen.startsWith(`${KOPF}\n\n### Einsatztagebuch\n`));
  assert.equal(notizen.includes('Hier sind'), false);
});

test('an Claude gehen ALLE Commits, auch weit über 100', async () => {
  const { generateNotes, aufrufe } = hülle();
  const commits = Array.from({ length: 250 }, (_, i) => ({
    message: `fix: nummer ${i}`,
    hash: `h${i}`,
  }));
  await generateNotes(CONFIG, kontext({ commits }));
  const prompt = aufrufe.create[0].messages[0].content;
  const liste = JSON.parse(prompt.split('```json\n')[1].split('\n```')[0]);
  assert.equal(liste.length, 250);
  assert.equal(liste[0].message, 'fix: nummer 0');
  assert.equal(liste[249].message, 'fix: nummer 249');
});

test('viele lange Commits: nur die Kopfzeilen gehen an Claude', async () => {
  const { generateNotes, aufrufe } = hülle();
  const commits = Array.from({ length: 3 }, (_, i) => ({
    message: `feat: kopf ${i}\n\n${'x'.repeat(60000)}`,
    hash: `h${i}`,
  }));
  await generateNotes(CONFIG, kontext({ commits }));
  const prompt = aufrufe.create[0].messages[0].content;
  assert.ok(prompt.includes('"feat: kopf 2"'));
  assert.equal(prompt.includes('xxx'), false);
});

test('commitsFuerPrompt: voll, dann Kopfzeilen, dann nichts', () => {
  const lang = [
    { message: 'feat: a\n\n' + 'x'.repeat(60) },
    { message: 'fix: b\n\n' + 'y'.repeat(60) },
  ];
  assert.equal(commitsFuerPrompt(lang, 1000).form, 'voll');
  const koepfe = commitsFuerPrompt(lang, 100);
  assert.equal(koepfe.form, 'kopfzeilen');
  assert.deepEqual(
    koepfe.commits.map((c) => c.message),
    ['feat: a', 'fix: b'],
  );
  assert.deepEqual(commitsFuerPrompt(lang, 5), { form: null, commits: [] });
});

test("ein `$'`, `$&`, `$$` oder `$1` im Commit-Text kommt unverändert bei Claude an", async () => {
  // String.prototype.replace mit einer Zeichenkette deutete diese Folgen als Ersetzungsmuster;
  // `$'` holte den Rest der Vorlage in die Commit-Liste.
  const message = "fix: Preis $' und $& und $$ und $1 und $` Ende";
  const { generateNotes, aufrufe } = hülle();
  await generateNotes(CONFIG, kontext({ commits: [{ message, hash: 'abcdef0123' }] }));
  const prompt = aufrufe.create[0].messages[0].content;
  const [eintrag] = JSON.parse(prompt.split('```json\n')[1].split('\n```')[0]);
  assert.equal(eintrag.message, message);
  assert.ok(prompt.endsWith('\n```\nEnde'));
});

test('promptAus: Platzhalter im Commit-Text bleiben stehen, die der Vorlage werden jedes Mal ersetzt', () => {
  const prompt = promptAus('{{version}} {{commits}} {{version}}', {
    version: '2.0.0',
    commits: [{ message: 'docs: {{version}} und {{commits}} wörtlich', hash: 'abc' }],
  });
  assert.ok(prompt.startsWith('2.0.0 '));
  assert.ok(prompt.endsWith(' 2.0.0'));
  assert.ok(prompt.includes('"docs: {{version}} und {{commits}} wörtlich"'));
});

test('promptAus: die Commit-Daten tragen Nachricht, Kurz-Hash, Datum und Autor', () => {
  const prompt = promptAus('{{commits}}', {
    version: '1.0.0',
    commits: [
      {
        message: 'fix: x',
        hash: '0123456789abcdef',
        committerDate: '2026-12-01T10:00:00Z',
        committer: { name: 'Jemand' },
      },
      { message: 'fix: y', hash: 'fedcba9876543210' },
    ],
  });
  assert.deepEqual(JSON.parse(prompt), [
    { message: 'fix: x', hash: '0123456', date: '2026-12-01T10:00:00Z', author: 'Jemand' },
    { message: 'fix: y', hash: 'fedcba9', author: 'Unknown' },
  ]);
});

test('promptAus: eine Vorlage ohne {{commits}} ist ein Fehler, kein Prompt ohne Inhalt', () => {
  assert.throws(() => promptAus('Nur {{version}}', { version: '1', commits: [] }), /\{\{commits\}\}/);
});

test('istBrauchbar verlangt Gliederung', () => {
  assert.equal(istBrauchbar(''), false);
  assert.equal(istBrauchbar(undefined), false);
  assert.equal(istBrauchbar('Nur ein Satz ohne Überschrift.'), false);
  assert.equal(istBrauchbar(KI_TEXT), true);
});

test('mitKopfzeile lässt Code-Blöcke und die unterste Ebene in Ruhe', () => {
  const text = '## A\n\n```md\n## bleibt\n```\n\n###### Boden';
  assert.equal(
    mitKopfzeile('## K', text),
    '## K\n\n### A\n\n```md\n## bleibt\n```\n\n###### Boden\n',
  );
});

test('kopfzeileAus fällt ohne Überschrift auf die nackte Version zurück', () => {
  assert.equal(kopfzeileAus(KONVENTIONELL, 'x'), KOPF);
  assert.equal(kopfzeileAus('', '1.0.0'), '## 1.0.0');
});
