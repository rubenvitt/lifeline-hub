/**
 * Release-Notizen durch Claude — mit den konventionellen Notizen als Rückfallebene.
 *
 * EIN AUFRUF DER MESSAGES-API, KEIN AGENT (LLH-2212): `@anthropic-ai/sdk` schickt Vorlage und
 * Commits als eine Nutzernachricht an ein festes Modell, ohne `tools` und ohne System-Prompt.
 * Das Modell kann damit nichts lesen und nichts ausführen; es sieht genau den Prompt. Bis
 * LLH-2212 lief hier das Plugin `semantic-release-claude-changelog`, also das Agent SDK mit den
 * Werkzeugen und Einstellungen von Claude Code im Checkout — dort liegt der App-Token
 * (`persist-credentials: true`), und `maxTurns: 1` begrenzte nur die Züge, nicht die Werkzeuge.
 *
 * Die Hülle fängt drei stille Fehlerbilder ab:
 *
 *  1. ZWEI VERSCHIEDENE TEXTE FÜR EINE VERSION: semantic-release erzeugt die Notizen nach dem
 *     Versions-Commit ein zweites Mal (`prepare.getNextInput`), und das Modell formulierte neu —
 *     CHANGELOG und GitHub-Release wichen voneinander ab. Die Hülle merkt sich das Ergebnis je
 *     Version und liefert beim zweiten Aufruf denselben Text, ohne zweiten Modellaufruf.
 *  2. EIN FEHLER WIRD ZUM RELEASE-TEXT: jeder geworfene Fehler, jede abgeschnittene
 *     (`max_tokens`) oder abgelehnte (`refusal`) Antwort, jeder ungegliederte Text und fehlende
 *     Zugangsdaten fallen auf die konventionellen Notizen zurück, mit Warnung. Ein Release
 *     scheitert nie an Prosa.
 *  3. KEINE VERSIONSÜBERSCHRIFT: die Hülle setzt die Kopfzeile der konventionellen Notizen
 *     davor (byte-gleich zum bisherigen Format) und rückt die Überschriften eine Ebene tiefer.
 *
 * DER UMFANG WIRD BEGRENZT, NICHT ABGESCHNITTEN: alle Commit-Texte gehen hinein, wenn sie ins
 * Budget passen, sonst nur die Kopfzeilen, sonst gelten die konventionellen Notizen.
 *
 * Getestet wird `erzeugeNotizen` mit Attrappen (`ki-notizen.test.mjs`) — SDK und konventioneller
 * Generator werden deshalb erst beim Aufruf nachgeladen, nicht beim Import.
 */

/* Fest, nicht konfigurierbar: ein Modellwechsel ist eine Änderung mit Review. */
export const KI_MODELL = 'claude-sonnet-5-5';

/*
 * Obergrenze der Antwort samt Denken (das Modell denkt adaptiv). Übliche Notizen brauchen einen
 * Bruchteil; reicht es nicht, endet die Antwort mit `max_tokens` und es gelten die
 * konventionellen Notizen. 16 000 bleiben unter der Grenze, ab der das SDK Streaming verlangt.
 */
export const KI_MAX_TOKENS = 16000;

/*
 * Frist je Versuch. Das SDK wiederholt zweimal (429, 5xx, Netz); ein Hänger kostet so höchstens
 * eine Viertelstunde des Release-Jobs statt drei mal zehn Minuten (Vorgabe des SDK).
 */
const KI_FRIST_MS = 5 * 60 * 1000;

/*
 * 150 000 Zeichen Commit-Text sind rund 45 000 Token — genug Luft für Anweisung und Antwort;
 * ein üblicher Arbeitsschub liegt weit darunter.
 */
export const ZEICHEN_BUDGET = 150000;

/** Wählt aus, was vom Commit-Text ins Prompt geht: alles, nur die Kopfzeilen oder nichts. */
export function commitsFuerPrompt(commits, budget = ZEICHEN_BUDGET) {
  const summe = (liste) => liste.reduce((n, c) => n + c.message.length, 0);

  if (summe(commits) <= budget) return { form: 'voll', commits };
  const koepfe = commits.map((c) => ({ ...c, message: c.message.split('\n', 1)[0] }));
  if (summe(koepfe) <= budget) return { form: 'kopfzeilen', commits: koepfe };
  return { form: null, commits: [] };
}

/**
 * Setzt Version und Commits in die Vorlage (`KI_PROMPT` in `release.config.mjs`). Ein Durchgang
 * mit Ersetzungsfunktion: eingesetzter Text wird nicht noch einmal nach Platzhaltern durchsucht,
 * und `$'`, `$&` oder `$$` in einer Commit-Nachricht sind Text, keine Ersetzungsmuster. Die
 * Commits gehen als JSON hinein, mit denselben Feldern wie bisher beim Plugin.
 */
export function promptAus(vorlage, { version, commits }) {
  if (!vorlage?.includes('{{commits}}')) {
    throw new Error('Die Vorlage der KI-Notizen enthält keinen Platzhalter {{commits}}.');
  }
  const daten = commits.map((c) => ({
    message: c.message,
    hash: String(c.hash ?? '').slice(0, 7),
    date: c.committerDate,
    author: c.committer?.name || 'Unknown',
  }));
  const werte = { version, commits: JSON.stringify(daten, null, 2) };
  return vorlage.replace(/\{\{(version|commits)\}\}/g, (_, name) => werte[name]);
}

/**
 * Ein Aufruf der Messages-API: nur `model`, `max_tokens` und die eine Nutzernachricht. Liefert
 * den Text der Antwort; eine Antwort, die nicht regulär endet, ist ein Fehler.
 */
export async function schreibeNotizen(client, prompt, logger) {
  const start = Date.now();
  const antwort = await client.messages.create({
    model: KI_MODELL,
    max_tokens: KI_MAX_TOKENS,
    messages: [{ role: 'user', content: prompt }],
  });
  // Dauer, Ende und Verbrauch je Release: Messbasis für Effort, Timeout und Ablehnungen.
  const kategorie = antwort.stop_details?.category ? ` (${antwort.stop_details.category})` : '';
  logger?.log(
    `KI-Notizen: ${Date.now() - start} ms, stop_reason ${antwort.stop_reason}${kategorie}, usage ${JSON.stringify(antwort.usage ?? null)}`,
  );
  if (antwort.stop_reason !== 'end_turn') {
    throw new Error(`Antwort endet mit stop_reason ${antwort.stop_reason}`);
  }
  return antwort.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('\n');
}

/**
 * Hat der Lauf Zugangsdaten für Claude? Ein Schlüssel, ein Bearer-Token oder eine vollständige
 * Workload Identity Federation (im Release-Job: das GitHub-OIDC-Token, `release.yml`). Leere
 * Werte zählen nicht — ein gelöschtes Secret kommt in GitHub Actions als `""` an. Dieselben
 * Variablen liest `new Anthropic()` (`@anthropic-ai/sdk`, `core/credentials.mjs`).
 */
export function hasCredentials(env) {
  const isSet = (name) => Boolean(env?.[name]);
  if (isSet('ANTHROPIC_API_KEY') || isSet('ANTHROPIC_AUTH_TOKEN')) return true;
  return (
    ['ANTHROPIC_FEDERATION_RULE_ID', 'ANTHROPIC_ORGANIZATION_ID', 'ANTHROPIC_SERVICE_ACCOUNT_ID'].every(
      isSet,
    ) &&
    (isSet('ANTHROPIC_IDENTITY_TOKEN_FILE') || isSet('ANTHROPIC_IDENTITY_TOKEN'))
  );
}

/** Ein Modelltext ist brauchbar, wenn er gegliedert ist. */
export function istBrauchbar(text) {
  if (!text) return false;
  return /^##\s/m.test(text);
}

/** Schneidet eine Vorrede vor der ersten `##`-Überschrift ab. */
function abErsterUeberschrift(text) {
  const treffer = /^##\s/m.exec(text);
  return treffer ? text.slice(treffer.index) : text;
}

/**
 * Setzt die Versionskopfzeile vor den Modelltext und rückt dessen Überschriften eine Ebene
 * tiefer (`##` → `###`). Zeilen in Code-Blöcken bleiben unberührt; `######` bleibt der Boden.
 */
export function mitKopfzeile(kopfzeile, text) {
  let imCode = false;
  const eingerueckt = text
    .split('\n')
    .map((zeile) => {
      if (/^\s*(```|~~~)/.test(zeile)) imCode = !imCode;
      if (imCode) return zeile;
      return zeile.replace(/^(#{1,5})(\s)/, '#$1$2');
    })
    .join('\n');
  return `${kopfzeile}\n\n${eingerueckt.trim()}\n`;
}

/** Die erste Zeile der konventionellen Notizen, wenn sie eine Überschrift ist. */
export function kopfzeileAus(konventionell, version) {
  const erste = (konventionell || '').split('\n', 1)[0];
  return /^#{1,2}\s/.test(erste) ? erste : `## ${version}`;
}

/**
 * Baut das `generateNotes` des Plugins aus `neuerClient` (liefert einen Messages-API-Client,
 * im Betrieb `new Anthropic()`) und `konventionell` (`@semantic-release/release-notes-generator`).
 * Getrennt, damit der Test beide durch Attrappen ersetzen kann. Der Client entsteht erst, wenn
 * Zugangsdaten da sind und Commits vorliegen.
 */
export function erzeugeNotizen({ neuerClient, konventionell }) {
  const erledigt = new Map();

  return async function generateNotes(pluginConfig, context) {
    const { logger, nextRelease } = context;
    const schluessel = nextRelease.version;
    if (erledigt.has(schluessel)) {
      logger.log(
        `Release-Notizen für ${schluessel} stehen schon — derselbe Text wie im CHANGELOG.`,
      );
      return erledigt.get(schluessel);
    }

    const { promptTemplate, ...konventionellConfig } = pluginConfig;
    const konventionelleNotizen = await konventionell(konventionellConfig, context);
    const merke = (notizen) => {
      erledigt.set(schluessel, notizen);
      return notizen;
    };

    if (!hasCredentials(context.env)) {
      logger.warn(
        'Keine Zugangsdaten für Claude (Federation oder Schlüssel) — konventionelle Release-Notizen statt KI-Notizen.',
      );
      return merke(konventionelleNotizen);
    }

    const commits = context.commits ?? [];
    if (commits.length === 0) {
      logger.log('Keine Commits — konventionelle Release-Notizen.');
      return merke(konventionelleNotizen);
    }
    const auswahl = commitsFuerPrompt(commits);
    if (!auswahl.form) {
      logger.warn('Commit-Text sprengt auch als Kopfzeilen das Budget — konventionelle Notizen.');
      return merke(konventionelleNotizen);
    }
    if (auswahl.form === 'kopfzeilen') {
      logger.log(`Viele Commits: Claude bekommt nur die Kopfzeilen (${auswahl.commits.length}).`);
    }

    let text;
    try {
      const prompt = promptAus(promptTemplate, {
        version: nextRelease.version,
        commits: auswahl.commits,
      });
      logger.log(`KI-Notizen: ${auswahl.commits.length} Commits an ${KI_MODELL}, ohne Werkzeuge.`);
      text = abErsterUeberschrift(await schreibeNotizen(await neuerClient(), prompt, logger));
    } catch (fehler) {
      logger.error(`KI-Notizen gescheitert: ${fehler?.message ?? fehler}`);
    }

    if (!istBrauchbar(text)) {
      logger.warn('Kein brauchbarer KI-Text — konventionelle Release-Notizen statt KI-Notizen.');
      return merke(konventionelleNotizen);
    }
    return merke(mitKopfzeile(kopfzeileAus(konventionelleNotizen, nextRelease.version), text));
  };
}

export const generateNotes = erzeugeNotizen({
  /*
   * Ohne Argumente: das SDK liest die Anmeldung aus der Umgebung (Schlüssel oder
   * `ANTHROPIC_FEDERATION_RULE_ID`/`_ORGANIZATION_ID`/`_SERVICE_ACCOUNT_ID`/`_WORKSPACE_ID` und
   * `ANTHROPIC_IDENTITY_TOKEN_FILE` aus dem Schritt „Claude-Anmeldung“) und tauscht das
   * OIDC-Token beim ersten Aufruf. Es liest keine Datei aus dem Checkout.
   */
  neuerClient: async () => {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    return new Anthropic({ timeout: KI_FRIST_MS });
  },
  konventionell: async (config, context) => {
    const { generateNotes: erzeuge } = await import('@semantic-release/release-notes-generator');
    return erzeuge(config, context);
  },
});
