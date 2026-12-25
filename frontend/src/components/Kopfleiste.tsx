import { useUhrDarstellung } from '../anzeige/AnzeigeKonventionenContext';
import { formatiereUhr } from '../anzeige/zeitDarstellung';
import { IconWlanVerbunden, IconWlanGetrennt } from '../icons';
import { useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { theme } from 'antd';
import { Link } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import { Bildmarke } from '../marke/Bildmarke';
import { abonniereLiveStatus, leseLiveStatus } from '../live/liveStatusStore';
import type { LiveVerbindungsStatus } from '../live/liveVerbindung';
import { useOfflineQueueZaehler } from '../offline/useOfflineQueueZaehler';
import { useOnline } from '../offline/useOnline';
import { openWiederherstellung } from '../offline/wiederherstellungOeffnen';
import { useKopfFarbe } from './kopfGrund';
import { useMinutenTakt } from './useMinutenTakt';
import { useServeruhrVersatz } from '../offline/useServeruhrVersatz';
import { dauer } from '../anzeige/dauer';
import { schriftStil } from './instrument';
import { anzahl } from '../anzeige/anzahl';
import type { OfflineQueueZaehler } from '../offline/queue';
import { einsaetzePfad } from '../routing/deeplinks';
import { farbenDunkel, rahmenFarben, schrift, schriftskala } from '../theme/tokens';

/**
 * Bausteine der Kommandoleiste (`shell.dc.html`) — geteilt von der Ebene-1-Shell (`AppLayout`)
 * und dem Einsatz-Workspace (`EinsatzLayout`).
 *
 * DER RAHMEN IST IN BEIDEN MODI DUNKEL. Alle Farben kommen deshalb aus `rahmenFarben` bzw.
 * `farbenDunkel`, NICHT aus dem modusabhängigen antd-Token. Nur der Kopf der Lebenslinie ist am Tag
 * hell; Uhr und Verbindung übersetzen dafür mit `useKopfFarbe` (`kopfGrund.ts`).
 *
 * MASSE: 52 px Kopfhöhe und 60 px Markenzelle sind LAYOUTMASSE, keine Trefflächen. Beide sind
 * BÖDEN: in `komfortabel`/`handschuh` wachsen die Bedienziele (48 / 72), und der Rahmen wächst
 * mit — die Markenzelle folgt der Rail-Spalte ({@link railBreite}, LFH-384).
 */
export const KOPF_HOEHE = 52;
/** Höhe der Bildmarke in der Markenzelle (LFH-837; vorher ein 14-px-Quadrat). */
export const MARKENZELLE_BILDMARKE_HOEHE = 22;

/**
 * Breite der Rail und damit der Markenzelle links oben — beide fluchten im Entwurf. Die
 * 90 px sind ein BODEN, nicht die Breite: gelesen wird immer {@link railBreite}. 90 seit
 * LLH-2279: die Kategorien stehen voll da statt gekürzt („Betroff.“, „Komm.“), das längste
 * Etikett „KOMMUNIKATION“ misst in der schmalen Schrift 83 bis 86 px plus Haarlinie (vorher
 * 64 seit dem Schriftboden LLH-2044, davor 60).
 */
const RAIL_BREITE = 90;

/** Die Haarlinie rechts an Rail und Markenzelle; sie geht in der Spalte vom Ziel ab. */
const RAIL_LINIE = 1;

/**
 * Breite der Rail-Spalte zur Dichtestufe (LFH-384): die Entwurfsbreite als Boden, darüber
 * wächst sie mit, bis das Kategorie-Ziel auch in der BREITE `controlHeight` hält
 * (`handschuh`: 72 Ziel + Haarlinie = 73 px). Entscheidung des Auftraggebers vom 29.09.2026: die
 * Spalte wächst, statt die Breite als Dauerausnahme festzuschreiben. Seit der Boden 90 px ist
 * (LLH-2279), greift das in keiner Stufe; die Regel bleibt für ein größeres Ziel. REIN und exportiert,
 * damit die Zusicherung ohne Rendern prüfbar ist (antds Seed im Vitest kennt die Staffel nicht).
 */
export function railBreite(token: { controlHeight: number }): number {
  return Math.max(RAIL_BREITE, token.controlHeight + RAIL_LINIE);
}

/**
 * Eine Zelle der Kommandoleiste: volle Höhe, Inhalt mittig, Haarlinie als Trenner.
 *
 * Rein und exportiert (Muster `bedienzielStil`): die Zelle ist KEIN Bedienziel, sie trägt eines.
 * Die Polsterung zieht mit der Dichte (`token.padding`); die Staffel ist die verbindliche Quelle,
 * nicht der Entwurfswert.
 */
export function kopfZelleStil(
  token: { padding: number },
  trenner: 'ende' | 'anfang' | 'keiner' = 'ende',
): CSSProperties {
  const linie = `1px solid ${rahmenFarben.linie}`;
  return {
    display: 'flex',
    alignItems: 'center',
    gap: Math.round(token.padding * 0.7),
    // Zwei Langformen statt `paddingInline`: Aufrufer überschreiben eine Seite (Benutzer-
    // zelle), und React warnt, wenn Kurz- und Langform derselben Achse sich mischen.
    paddingInlineStart: token.padding,
    paddingInlineEnd: token.padding,
    minHeight: KOPF_HOEHE,
    minWidth: 0,
    boxSizing: 'border-box',
    ...(trenner === 'ende' ? { borderInlineEnd: linie } : {}),
    ...(trenner === 'anfang' ? { borderInlineStart: linie } : {}),
  };
}

/**
 * Kopfgruppen im Einsatz-Workspace — rein und exportiert.
 *
 * Der Einsatzname ist die Identität der Seite, das Suchfeld nur ein Auslöser. AB `lg` liegen
 * Namensgruppe und Suche in EINEM Raster ({@link kopfRasterSpalten}, LLH-1726, Spec `kopfleiste`):
 * die Namensspalte bekommt ihre Eigenbreite (`max-content`, der ganze Name), bevor die Suche
 * (`1fr`) mehr als ihre Lupe bekommt. Reicht die Breite nicht, steht die Suche auf ihrem Minimum,
 * und erst dann kürzt der Name. Eine Wachstumsquote (vorher `3 1 340px` gegen `1 1 136px`) konnte
 * das nicht ausdrücken: sie verteilt anteilig, und bei 1280 px blieben dem Namen 50 px.
 *
 * Der Behälter nimmt als EIN Flex-Element am Umbruch teil (`flexWrap` am Kopf), mit der Basis
 * aus {@link kopfNameSucheFlex}: die rechte Zellgruppe wandert in eine zweite Zeile, sobald Basis
 * plus rechte Gruppe die Breite übersteigen. Sein Boden ist `min-content`: fester Teil der
 * Namensgruppe plus Trefffläche des Namens (LFH-1126) plus Lupe. Die Basis hängt NIE am geladenen
 * Namen: sonst bekäme der Kopf nach dem Laden eine Zeile mehr (Spec `einsatztauglichkeit-layout`,
 * „Der App-Rahmen springt beim Laden nicht“).
 *
 * UNTER `lg` gilt {@link KOPF_NAME_FLEX_SCHMAL}: dort gibt es keine Suchzelle. Ein Flex-Kind mit
 * Text braucht einen Boden, sonst kürzt es nicht, sondern läuft über (Gate 1): die Namensgruppe
 * `minWidth: 'min-content'`, der Name darin bricht für die Messung an jeder Stelle
 * (`EinsatzSwitcher`), die Namenszelle hält die Trefffläche als Boden (`EinsatzLayout`).
 */
export const KOPF_NAME_FLEX_SCHMAL = '1 1 196px';

/**
 * Basis in `kompakt`: die Summe der alten Basen (340 + 136), damit der Umbruch dort bleibt, wo er
 * war. Mit der Dichte wächst der feste Teil der Namensgruppe (Marke, Nummernzelle, Trefffläche)
 * und die Lupe; die Basis wächst um das Vierfache der Steuerhöhe über 30 px mit (komfortabel 548,
 * handschuh 644). In `handschuh` bricht die rechte Gruppe (fünf 72-px-Ziele, Uhr, Benutzer ≈ 580
 * px) so bis 1224 px um, statt den Namen auf 180 px zu drücken (LLH-1726, vorher „ÜBUNG – Sta…“
 * bei 1180 px). Der Kopf ist dort zweizeilig, wie er es vorher auch war.
 */
const KOPF_NAME_SUCHE_BASIS = 476;
const KOPF_STEUERHOEHE_KOMPAKT = 30;

export function kopfNameSucheFlex(token: { controlHeight: number }): string {
  return `1 1 ${KOPF_NAME_SUCHE_BASIS + 4 * (token.controlHeight - KOPF_STEUERHOEHE_KOMPAKT)}px`;
}

/**
 * Spalten des Rasters aus Namensgruppe und Suche. Die Suche hält mindestens die Trefffläche der
 * Lupe plus die Kopf-Polsterung beidseits (`--lfh-kopf-polsterung` an der Suchzelle). Die dritte
 * Spalte (`auto`) trägt Werkzeuge, die erst mit dem Einsatz kommen (Helfer-Alarm, LLH-2567); leer
 * ist sie 0 px breit. In der rechten Gruppe verschöbe so ein Knopf die Umbruchkante und ließe den
 * Kopf beim Laden springen; hier nimmt er der Suche Platz (alpha rot 12.12.2026).
 */
export function kopfRasterSpalten(suchTrefflaeche: number): string {
  return `minmax(min-content, max-content) minmax(calc(${suchTrefflaeche}px + 2 * var(--lfh-kopf-polsterung)), 1fr) auto`;
}

/**
 * Markenzelle: Bildmarke „Lebenslinie“ (LFH-837) in der Textfarbe des Rahmens, in Rail-Breite.
 * Sonst reine Dekoration, den Namen trägt die Wortmarke daneben. Mit `alsLink` übernimmt sie
 * deren Ziel und Namen: im App-Rahmen unter `md`, wo die Wortmarke der Uhr weicht (LLH-1728, D5).
 */
export function Markenzelle({ alsLink = false }: { alsLink?: boolean }) {
  const { token } = theme.useToken();
  const breite = railBreite(token);
  const stil: CSSProperties = {
    width: breite,
    flex: `0 0 ${breite}px`,
    minHeight: KOPF_HOEHE,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderInlineEnd: `1px solid ${rahmenFarben.linie}`,
  };
  const marke = <Bildmarke hoehe={MARKENZELLE_BILDMARKE_HOEHE} linienFarbe={rahmenFarben.text} />;
  if (alsLink) {
    // Als Bedienziel hält die Zelle den Boden der Staffel (72 px in `handschuh`, Gate 1).
    return (
      <Link
        to={einsaetzePfad()}
        aria-label="lifeline-hub"
        data-lfh="kopf-marke"
        style={{ ...stil, minHeight: Math.max(KOPF_HOEHE, token.controlHeight) }}
      >
        {marke}
      </Link>
    );
  }
  return (
    <div aria-hidden="true" data-lfh="kopf-marke" style={stil}>
      {marke}
    </div>
  );
}

/**
 * Stil der Wortmarke — ein Link zur Einsatzliste und damit ein handgebautes Bedienziel: ZWEI
 * Angaben (LFH-365), `minHeight` aus `controlHeight` plus Polsterung. Ein `<a>` erbt keine
 * Steuerhöhe.
 */
export function wortmarkeStil(token: { controlHeight: number; paddingXS: number }): CSSProperties {
  return {
    display: 'inline-flex',
    alignItems: 'center',
    minHeight: token.controlHeight,
    padding: `${token.paddingXS}px 0`,
    fontFamily: schrift.zahl,
    fontSize: schriftskala.textKlein.groesse,
    fontWeight: 500,
    letterSpacing: '0.02em',
    color: rahmenFarben.gedaempft,
    whiteSpace: 'nowrap',
    flexShrink: 0,
    // Auch die kurze Achse hält den Boden der Stufe (Gate 3 misst Höhe UND Breite).
    minWidth: token.controlHeight,
    justifyContent: 'center',
  };
}

/** Wortmarke `lifeline-hub` (Mono 12, gedämpft) — führt zur Einsatzliste. */
export function Wortmarke() {
  const { token } = theme.useToken();
  return (
    <Link to={einsaetzePfad()} style={wortmarkeStil(token)}>
      lifeline-hub
    </Link>
  );
}

/** Ab dieser Abweichung der Geräteuhr von der Serveruhr trägt die Uhr eine Marke (LLH-2324). */
export const UHR_ABWEICHUNG_AB_MS = 60_000;

/**
 * Die Abweichung der Geräteuhr als Marke, rein und exportiert (LLH-2324): `null` unter
 * {@link UHR_ABWEICHUNG_AB_MS}, sonst kurz „Gerät +5 min“ (die Geräteuhr geht vor) bzw.
 * „Gerät −3 min“ und lang „Geräteuhr geht 5 min vor“. `versatzMs` ist Serveruhr minus Geräteuhr
 * (`offline/serveruhr.ts`), also negativ, wenn das Gerät vorgeht.
 */
export function uhrAbweichung(versatzMs: number): { kurz: string; lang: string } | null {
  const abweichung = -versatzMs;
  if (Math.abs(abweichung) < UHR_ABWEICHUNG_AB_MS) return null;
  const betrag = dauer(Math.round(Math.abs(abweichung) / 60_000));
  const vor = abweichung > 0;
  return {
    kurz: `Gerät ${vor ? '+' : '−'}${betrag}`,
    lang: `Geräteuhr geht ${betrag} ${vor ? 'vor' : 'nach'}`,
  };
}

/**
 * Die Uhr der Kommandoleiste (Mono 14/500). Zone des Geräts, nicht die Anzeigezone eines
 * Einsatzes: der Kopf steht auch auf der Einsatzliste, und eine Uhr, die je Route die Zone
 * wechselt, wäre schlimmer. Die Schreibweise folgt der Zeitdarstellung (`1731` bzw. `17:31`,
 * LLH-1750, Entscheidung E5): Gerät vor Einsatz vor Vorgabe (`useUhrDarstellung`), damit nie
 * „17:31“ neben „1731“ steht.
 *
 * Die Zeit ist die der **Serveruhr** (LLH-2324, `useMinutenTakt`), dieselbe wie „Jetzt“ in den
 * Zeitfeldern; ohne Messung die Geräteuhr. Geht die Geräteuhr eine Minute oder mehr falsch, steht
 * darunter die Marke „GERÄT +5 MIN“ ({@link uhrAbweichung}) in der Achtungsfarbe: Das Gerät
 * stempelt Fotos und andere Apps falsch, und vor der ersten Messung zeigte auch die Uhr falsch.
 */
export function Uhr({
  zelle,
  trenner = 'ende',
}: {
  zelle?: { padding: number };
  trenner?: 'ende' | 'keiner';
}) {
  const { token } = theme.useToken();
  const jetzt = useMinutenTakt();
  const farbe = useKopfFarbe();
  const abweichung = uhrAbweichung(useServeruhrVersatz());
  const text = formatiereUhr(jetzt, useUhrDarstellung());
  const zeit = (
    <time
      dateTime={formatiereUhr(jetzt, 'datum_uhrzeit')}
      aria-label={`Uhrzeit ${text}`}
      style={{
        fontFamily: schrift.zahl,
        fontSize: schriftskala.text.groesse,
        fontWeight: 500,
        letterSpacing: '0.04em',
        fontVariantNumeric: 'tabular-nums',
        color: farbe(rahmenFarben.text),
      }}
    >
      {text}
    </time>
  );
  // `zelle`: die Polsterung der Nachbarzellen; unter `md` die schmale des Handy-Kopfs (LLH-1728, D3).
  return (
    <div data-lfh="kopf-uhr" style={kopfZelleStil(zelle ?? token, trenner)}>
      {abweichung ? (
        <div
          title={abweichung.lang}
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-end',
            lineHeight: 1.15,
          }}
        >
          {zeit}
          <span
            data-lfh="kopf-uhr-abweichung"
            aria-label={abweichung.lang}
            role="img"
            style={{
              ...schriftStil('augenbraue'),
              whiteSpace: 'nowrap',
              color: farbe(farbenDunkel.achtung),
            }}
          >
            <span aria-hidden="true">{abweichung.kurz}</span>
          </span>
        </div>
      ) : (
        zeit
      )}
    </div>
  );
}

/**
 * Die Zustände der SYNC-Anzeige. `ruhe` heißt „nichts zu melden UND keine Live-Verbindung
 * erwartet" — auf der Einsatzliste läuft kein SSE-Strom.
 */
type SyncZustand =
  | 'verbunden'
  | 'verbinde'
  | 'wiederaufbau'
  | 'getrennt'
  | 'offline'
  | 'ausstehend'
  | 'abgelehnt'
  | 'ruhe';

/**
 * Leitet den Zustand ab — REIN und exportiert, damit die Rangfolge ohne Rendern prüfbar ist.
 *
 * Was Daten gefährdet, geht vor dem, was nur verzögert: `offline` vor `getrennt` (ohne Netz ist
 * der Strom zwangsläufig weg), abgelehnte Offline-Aktionen vor dem Verbindungsaufbau (sie
 * verlangen eine Handlung), ausstehende danach (sie gehen von selbst hinaus).
 *
 * `idle` ist der Zustand VOR dem ersten Verbindungsversuch — im Einsatz „verbinde", nie
 * „getrennt", sonst meldete jeder Kaltstart Alarm. `connecting` meldet `live/liveVerbindung.ts`
 * dagegen erst nach der Schonfrist, für einen Wiederaufbau wie für einen ersten Aufbau, der nicht
 * öffnet, und bei Netzfehlern endlos: „wiederaufbau“ ist eine Störung mit Wort (Review LLH-1726), und vorgemerkte Aktionen
 * stehen beim Start vor dem wortlosen Aufbau.
 */
export function syncZustand(eingabe: {
  online: boolean;
  live: LiveVerbindungsStatus;
  liveErwartet: boolean;
  queue: OfflineQueueZaehler;
}): SyncZustand {
  const { online, live, liveErwartet, queue } = eingabe;
  if (!online) return 'offline';
  if (queue.abgelehnt > 0) return 'abgelehnt';
  if (liveErwartet && live === 'lost') return 'getrennt';
  if (liveErwartet && live === 'connecting') return 'wiederaufbau';
  if (queue.ausstehend > 0) return 'ausstehend';
  if (liveErwartet && live === 'idle') return 'verbinde';
  if (liveErwartet && live === 'open') return 'verbunden';
  return 'ruhe';
}

interface SyncDarstellung {
  /** Sichtbares Wort (Mono, Versalien) — der zweite Kanal neben der Farbe (WCAG 1.4.1). */
  wort: string;
  /** Vollständiger Satz für den zugänglichen Namen. */
  satz: (queue: OfflineQueueZaehler) => string;
  farbe: string;
  getrennt: boolean;
}

/**
 * Wort, Satz und Farbe je Zustand. Die Farben sind die NACHT-Rollen, weil der Kopf in beiden
 * Modi dunkel ist: `normal` für die stehende Verbindung, `achtung` für Verzug, `alarm` für
 * Verlust. Ausstehend und abgelehnt ist die Zelle ein Knopf zum Wiederherstellungsbereich
 * (LLH-1758), sonst ein Zustand.
 */
export const SYNC_DARSTELLUNG: Record<Exclude<SyncZustand, 'ruhe'>, SyncDarstellung> = {
  verbunden: {
    wort: 'SYNC',
    satz: () => 'Live-Verbindung steht',
    farbe: farbenDunkel.normal,
    getrennt: false,
  },
  verbinde: {
    wort: 'VERBINDE',
    satz: () => 'Live-Verbindung wird aufgebaut',
    farbe: farbenDunkel.achtung,
    getrennt: false,
  },
  wiederaufbau: {
    wort: 'VERBINDE',
    satz: () => 'Live-Verbindung wird wiederhergestellt',
    farbe: farbenDunkel.achtung,
    getrennt: false,
  },
  ausstehend: {
    // „nicht gesendet“ statt „WARTET“ (LLH-1758): ehrlich auch nach einem Serverfehler, und wer das
    // Wort liest, hält den Eintrag nicht für schon beim Server (LFH-944).
    wort: 'NICHT GESENDET',
    // Name = sichtbarer Wortlaut (WCAG 2.5.3); wer antippt, sieht die Liste, keine Erklärung.
    satz: (q) => `${q.ausstehend} nicht gesendet`,
    farbe: farbenDunkel.achtung,
    getrennt: false,
  },
  getrennt: {
    wort: 'GETRENNT',
    satz: () => 'Live-Verbindung unterbrochen',
    farbe: rahmenFarben.alarm,
    getrennt: true,
  },
  offline: {
    wort: 'OFFLINE',
    satz: () => 'Offline — keine Verbindung zum Server',
    farbe: rahmenFarben.alarm,
    getrennt: true,
  },
  abgelehnt: {
    wort: 'PRÜFEN',
    satz: (q) =>
      `${anzahl(q.abgelehnt, 'Offline-Aktion', 'Offline-Aktionen')} abgelehnt — bitte prüfen`,
    farbe: rahmenFarben.alarm,
    getrennt: false,
  },
};

/**
 * SYNC-Anzeige: WLAN-Icon (Haken verbunden, Kreuz getrennt; LFH-595) + Wort (Mono 11). Eine
 * Anzeige, außer bei ausstehenden oder abgelehnten Aktionen: dann ein Knopf, der den
 * Wiederherstellungsbereich der Betriebszeile öffnet (LLH-1758); die übrigen Handlungen trägt
 * die Betriebszeile (`LiveStatusBanner`) aus demselben Store (LFH-336 · M3).
 *
 * `liveErwartet`: nur der Einsatz-Workspace hält einen SSE-Strom. Auf der Einsatzliste erscheint
 * die Zelle nur bei Netzverlust oder offener Queue.
 *
 * WORT GENAU BEI STÖRUNG (LLH-1726, Spec `kopfleiste`): Die stehende Verbindung und ihr Aufbau
 * beim Start stehen in jeder Breite nur als Icon, der Aufbau in `achtung`. Beide verlangen nichts, und der
 * Aufbau beim Start wechselte sonst ohne Zutun die Breite des Kopfs (vorher hielt ein Platzhalter
 * dafür dauerhaft die Breite von „VERBINDE“, LLH-1158). Jede Störung (VERBINDE beim Wiederaufbau,
 * NICHT GESENDET, GETRENNT, OFFLINE, PRÜFEN) trägt ihr Wort — Farbe allein wäre ein Kanal (WCAG 1.4.1). Den Zustand nennen in jedem
 * Fall `aria-label` und `title`. NICHT GESENDET und PRÜFEN stehen beim Neuladen schon im ersten Bild: der
 * Zähler beginnt mit dem zuletzt gelesenen Stand der Person (LLH-1910,
 * `offline/queueZaehlerMerker.ts`); nicht beim ersten Laden nach einer Anmeldung und nicht ohne
 * Browserspeicher.
 *
 * `kompakt` (unter `md`): nur Icon, auch bei Störung; das Wort steht in der Betriebszeile. Nur
 * ausstehende Aktionen tragen dort ihre Zahl neben dem Icon (LLH-1758).
 * `zelle`: die Polsterung der Nachbarzellen, ohne das Wort zu nehmen (Gerätekopf unter `md`, der
 * keine Betriebszeile hat und das Wort selbst tragen muss).
 */
export function syncZeigtWort(zustand: Exclude<SyncZustand, 'ruhe'>, kompakt: boolean): boolean {
  if (kompakt) return false;
  return zustand !== 'verbunden' && zustand !== 'verbinde';
}

export function SyncAnzeige({
  liveErwartet,
  kompakt = false,
  zelle,
}: {
  liveErwartet: boolean;
  kompakt?: boolean;
  zelle?: { padding: number };
}) {
  const { benutzer } = useAuth();
  const live = useSyncExternalStore(abonniereLiveStatus, leseLiveStatus, leseLiveStatus);
  const online = useOnline();
  const queue = useOfflineQueueZaehler(benutzer?.id);
  const zustand = syncZustand({ online, live, liveErwartet, queue });
  if (zustand === 'ruhe') return null;
  return <SyncZelle zustand={zustand} queue={queue} kompakt={kompakt} zelle={zelle} />;
}

/** Zustände, die eine Handlung haben: der Wiederherstellungsbereich zeigt, was wartet (LLH-1758). */
const SYNC_MIT_HANDLUNG: ReadonlySet<SyncZustand> = new Set(['ausstehend', 'abgelehnt']);

/**
 * Die Zelle selbst, ohne Datenquellen — exportiert, damit Knopf und Anzeige ohne Auth und Queue
 * prüfbar sind. Ausstehende und abgelehnte Aktionen machen sie zum Knopf, der den
 * Wiederherstellungsbereich öffnet (LLH-1758, `offline/AGENTS.md`, „Vorgemerkt heißt nicht
 * offline“): ausstehend steht „n NICHT GESENDET“, unter `md` die Zahl neben dem Symbol.
 */
export function SyncZelle({
  zustand,
  queue,
  kompakt,
  zelle,
}: {
  zustand: Exclude<SyncZustand, 'ruhe'>;
  queue: OfflineQueueZaehler;
  kompakt: boolean;
  zelle?: { padding: number };
}) {
  const { token } = theme.useToken();
  const d = SYNC_DARSTELLUNG[zustand];
  const farbe = useKopfFarbe()(d.farbe);
  const Icon = d.getrennt ? IconWlanGetrennt : IconWlanVerbunden;
  const satz = d.satz(queue);
  const zahl = zustand === 'ausstehend' ? queue.ausstehend : null;
  // Im Gerätekopf (`zelle`) nur die Zahl: „2 NICHT GESENDET“ brach die rechte Gruppe auf 390 px
  // in eine zweite Zeile (Review LLH-1758, LLH-1734); die Betriebszeile darunter trägt das Wort.
  const nurZahl = zahl != null && (kompakt || zelle != null);
  const wort = nurZahl
    ? String(zahl)
    : syncZeigtWort(zustand, kompakt)
      ? zahl != null
        ? `${zahl} ${d.wort}`
        : d.wort
      : null;
  const stil = kopfZelleStil(zelle ?? (kompakt ? { padding: token.paddingXS } : token));
  const inhalt = (
    <>
      <span aria-hidden="true" style={{ display: 'inline-flex', color: farbe }}>
        <Icon size={16} />
      </span>
      {wort != null && (
        // Nur Störungen tragen ein Wort, also färbt es mit: dann soll es auffallen.
        <span
          aria-hidden="true"
          style={{
            fontFamily: schrift.zahl,
            fontSize: schriftskala.meta.groesse,
            color: farbe,
            whiteSpace: 'nowrap',
          }}
        >
          {wort}
        </span>
      )}
    </>
  );
  if (SYNC_MIT_HANDLUNG.has(zustand)) {
    return (
      <button
        type="button"
        className="lfh-kopf-sync"
        data-lfh="kopf-sync"
        data-zustand={zustand}
        aria-label={satz}
        title={satz}
        onClick={openWiederherstellung}
        style={{
          ...stil,
          background: 'none',
          border: 'none',
          ...(stil.borderInlineEnd ? { borderInlineEnd: stil.borderInlineEnd } : {}),
          ...(stil.borderInlineStart ? { borderInlineStart: stil.borderInlineStart } : {}),
          color: 'inherit',
          font: 'inherit',
          cursor: 'pointer',
        }}
      >
        {inhalt}
      </button>
    );
  }
  return (
    <div
      data-lfh="kopf-sync"
      data-zustand={zustand}
      // `img` und NICHT `status`: die Betriebszeile meldet dieselben Zustände schon an, eine zweite
      // Live-Region sagte jede Störung doppelt an (EEMUA 191).
      role="img"
      aria-label={satz}
      title={satz}
      style={stil}
    >
      {inhalt}
    </div>
  );
}

/** Rechte Zellgruppe der Kommandoleiste: bricht als Ganzes um, nicht zellweise. */
export function KopfRechts({ children }: { children: ReactNode }) {
  return (
    <div
      data-lfh="kopf-rechts"
      style={{
        display: 'flex',
        alignItems: 'stretch',
        marginInlineStart: 'auto',
        borderInlineStart: `1px solid ${rahmenFarben.linie}`,
        flexShrink: 0,
        maxWidth: '100%',
        // `wrap` als Sicherheitsnetz: die Gruppe bricht als GANZES in eine eigene Kopfzeile um; nur wenn
        // sie selbst breiter ist als der Schirm, brechen ihre Zellen um — sonst liefe die Leiste
        // waagerecht über (Gate 1).
        flexWrap: 'wrap',
      }}
    >
      {children}
    </div>
  );
}
