/**
 * Paneele „Amtliche Warnungen“, „Vorhersage 24 h“ und „Aktuelle Bedingungen“ (LFH-864) der
 * Modulseite „Wetter & Pegel“, dazu die Quellenzeile der Seite. Regeln: `frontend/AGENTS.md`,
 * „Wetter & Pegel (LLH-2421)“.
 *
 * Jeder Teil trägt seinen Stand: `kein_ort` nennt nur „ohne Einsatzort“, erklärt wird einmal auf
 * der Seite ({@link WetterOhneOrtHinweis}, LLH-1752); `ausfall` (oder ein Stand über
 * der Obergrenze) zeigt „Stand unbekannt“ und KEINEN Inhalt; ein veralteter Stand bleibt sichtbar
 * mit Wort und Abrufzeit, bei den aktuellen Bedingungen mit der Messzeit. Die Einordnung steht
 * in `wetterStand.ts`.
 *
 * Eine Warnung zeigt in der Zeile Stufe, Ereignis und Zeitraum. Der amtliche Wortlaut
 * (Überschrift des DWD, Beschreibung, Handlungsempfehlung) steht inline hinter einem Umschalter,
 * nicht in einem Drawer; die Überschrift bleibt geschrieben, wie der DWD sie schreibt.
 *
 * Die Vorhersage ist eine Tabelle aus Blöcken zu drei Stunden (`VorhersageTabelle.tsx`).
 *
 * „Aktuelle Bedingungen“ zeigt die jüngste MESSUNG naher DWD-Stationen, keinen Modellwert;
 * ihr Stand ist die Messzeit (`wetterStand.ts`). „Zahl führt“: vier Kennzahlen ohne Ton — das
 * Paneel bewertet nichts (keine Einsatzgrenzen, kein Alarm, LFH-864 design.md). Ergänzt die
 * Quelle einen Wert aus einer anderen Station, steht diese als Text beim Wert, vorlesbar.
 *
 * Kein Paneel trägt einen Fuß mit Quellenangabe: die Quellen nennt EINE Zeile am Seitenende
 * ({@link Quellenzeile}), ohne die Namen der Datenprodukte.
 */
import { useRuhigeGestalt } from '../einsatz/neuerRahmen';
import { Kette, Wortlaut } from '../components/instrument/kette';
import { Button } from 'antd';
import { useId, useState, type ReactNode } from 'react';
import type { WetterAktuell, WetterAnzeige, WetterOrt, WetterWarnung } from '../api/types';
import type { AnzeigeKonventionen } from '../anzeige/format';
import {
  Augenbraue,
  Datenfeld,
  Datenraster,
  Kennzahl,
  Kennzahlenband,
  Paneel,
  PaneelZustand,
  Stapel,
  Status,
  Textstufe,
  tonVonRolle,
  schriftStil,
  useRollen,
  type PaneelDatenzustand,
} from '../components/instrument';
import { useViewport } from '../components/useViewport';
import { standZeit } from '../pegel/pegelKennzahl';
import { dwdWarnstufe } from '../theme/statusFarben';
import VorhersageTabelle from './VorhersageTabelle';
import { vorhersageBloecke, vorhersageSumme } from './vorhersageBloecke';
import {
  ABGESCHALTET,
  STAND_UNBEKANNT,
  VERALTET,
  himmelsrichtung,
  messStand,
  teileWarnungen,
  teilStand,
  type TeilStand,
} from './wetterStand';
import { wetterSymbolIcon } from './wetterSymbol';
import {
  druckText,
  ergaenztVon,
  prozentText,
  sichtText,
  stationText,
  temperaturText,
  titelSchreibung,
  warnZeitraum,
  wetterSymbolWort,
  zahlText,
} from './wetterText';
import { innenkante, stattKante } from '../theme/randkante';

const QUELLE_WETTER = 'Datenbasis: Deutscher Wetterdienst, bezogen über Bright Sky';
const QUELLE_PEGEL = 'Wasserstände: PEGELONLINE';
/** Zustand im Paneel; erklärt wird einmal auf der Seite ({@link WetterOhneOrtHinweis}, LLH-1752). */
const KEIN_ORT_TEXT = 'ohne Einsatzort';
const KEIN_ORT_SEITE =
  'Einsatzort nicht verortet — Warnungen, Vorhersage und aktuelle Bedingungen brauchen eine Koordinate';
const AUSFALL_TEXT = 'Wetterquelle nicht erreichbar';
const VERALTET_GRUND = 'die Aktualisierung gelingt gerade nicht';
/** Bei den aktuellen Bedingungen ist der Stand die Messzeit: alt ist die Station, nicht der Abruf. */
const AUSFALL_AKTUELL = 'Keine Messung aus den letzten drei Stunden';
const VERALTET_AKTUELL = 'die Station hat seitdem keine neue Messung geliefert';

interface TeilProps {
  /** Zustand der HTTP-Abfrage — `daten`, sobald die Antwort da ist, egal welcher Teilzustand. */
  zustand: PaneelDatenzustand;
  wetter: WetterAnzeige | undefined;
  jetzt: number;
  konv: AnzeigeKonventionen;
  onNeuladen: () => void;
}

/** Kopf-Meta eines Teils: „Stadt Bremen · Stand 14:25 · veraltet". */
function standMeta(stand: TeilStand, vorne?: string | null): string | undefined {
  const teile = [vorne, stand.stand, stand.art === 'veraltet' ? VERALTET : null].filter(
    (t): t is string => !!t,
  );
  return teile.length ? teile.join(' · ') : undefined;
}

/** Hinweis im Körper für die Zustände ohne Inhalt bzw. mit veraltetem Inhalt. */
function StandHinweis({
  stand,
  ausfallText = AUSFALL_TEXT,
  veraltetGrund = VERALTET_GRUND,
}: {
  stand: TeilStand;
  ausfallText?: string;
  veraltetGrund?: string;
}) {
  const { token, rollen } = useRollen();
  const polster = { paddingBlock: token.paddingSM, paddingInline: token.padding } as const;
  if (stand.art === 'kein_ort') {
    // Nur der Zustand: der Grund und der Weg stehen einmal auf der Seite (LLH-1752).
    return (
      <div data-lfh="wetter-paneel-ohne-ort" style={polster}>
        <Textstufe stufe="textKlein" ton="text2">
          {KEIN_ORT_TEXT}
        </Textstufe>
      </div>
    );
  }
  if (stand.art === 'abgeschaltet') {
    // Ohne Internet (LLH-2680): ein Zustand, keine Störung.
    return (
      <div data-lfh="wetter-paneel-abgeschaltet" style={polster}>
        <Textstufe stufe="textKlein" ton="text2">
          {ABGESCHALTET}
        </Textstufe>
      </div>
    );
  }
  if (stand.art === 'unbekannt') {
    return (
      <div
        role="status"
        data-lfh="wetter-stand-unbekannt"
        style={{
          ...polster,
          display: 'grid',
          gap: token.marginXXS,
          boxShadow: innenkante(rollen.achtung),
        }}
      >
        <b
          {...stattKante('achtung')}
          style={{ ...schriftStil('text'), fontWeight: 700, color: rollen.achtungText }}
        >
          {STAND_UNBEKANNT}
        </b>
        <Textstufe stufe="textKlein" ton="text2">
          {ausfallText}
        </Textstufe>
      </div>
    );
  }
  if (stand.art === 'veraltet') {
    return (
      <div
        data-lfh="wetter-veraltet"
        style={{
          ...polster,
          ...schriftStil('textKlein'),
          color: rollen.achtungText,
          fontWeight: 600,
        }}
      >
        {stand.stand} · {VERALTET} — {veraltetGrund}
      </div>
    );
  }
  return null;
}

function WarnungEintrag({
  w,
  jetzt,
  konv,
  abgelaufen = false,
  warnzelle = null,
}: {
  w: WetterWarnung;
  jetzt: number;
  konv: AnzeigeKonventionen;
  /** Ende verstrichen (LLH-2491): ohne Stufenfarbe, Zeitraum „abgelaufen um …“; mit
   *  `aufgehoben_at` aus dem Verlauf (LLH-2509) „aufgehoben um …“. */
  abgelaufen?: boolean;
  /** Heutige Warnzelle; weicht die der Warnung ab, steht ihr Name dabei (LLH-2509). */
  warnzelle?: string | null;
}) {
  const { token, rollen } = useRollen();
  const isRuhig = useRuhigeGestalt();
  const [offen, setOffen] = useState(false);
  const textId = useId();
  const d = dwdWarnstufe[w.stufe];
  // Die Überschrift des DWD („Amtliche WARNUNG vor STURMBÖEN“) wiederholt Stufe und Ereignis der
  // Zeile in Versalien: sie steht im Wortlaut, nicht in der Zeile. Auch allein bekommt sie den
  // Umschalter, damit nichts Amtliches verschwindet.
  const ueberschrift = w.ueberschrift?.trim();
  const hatText = !!(ueberschrift || w.beschreibung?.trim() || w.handlungsempfehlung?.trim());
  const aufgehoben = abgelaufen ? w.aufgehoben_at : null;
  const endeWort = aufgehoben ? 'aufgehoben' : 'abgelaufen';
  const endeZeit = aufgehoben ?? w.ende;
  const andereZelle =
    abgelaufen && w.warnzelle?.trim() && w.warnzelle.trim() !== warnzelle
      ? w.warnzelle.trim()
      : null;
  return (
    <li
      data-lfh="wetter-warnung"
      data-stufe={w.stufe}
      data-abgelaufen={abgelaufen || undefined}
      data-aufgehoben={aufgehoben ? true : undefined}
      style={{
        display: 'grid',
        gap: token.marginXXS,
        paddingBlock: token.paddingSM,
        paddingInline: token.padding,
        borderBlockEnd: `1px solid ${rollen.flaeche3}`,
      }}
    >
      <Stapel richtung="zeile" umbruch abstand="xs" ausrichten="mitte">
        {abgelaufen ? (
          <Status groesse="klein" ton="neutral" wort={endeWort} />
        ) : (
          <Status groesse="klein" ton={tonVonRolle(d.rolle) ?? 'achtung'} wort={d.label} />
        )}
        <Textstufe stufe="kartentitel">{titelSchreibung(w.ereignis)}</Textstufe>
        {/* Die Stufe bleibt lesbar, aber ohne Farbe: sie gilt nicht mehr. */}
        {abgelaufen && (
          <Textstufe stufe="textKlein" ton="text2">
            {d.label}
          </Textstufe>
        )}
      </Stapel>
      {/* „seit 13:00 · bis 16:00“ trägt Wörter: Textschrift (ADR-0094). */}
      <span
        style={{
          ...schriftStil('textKlein'),
          fontVariantNumeric: 'tabular-nums',
          color: rollen.text2,
        }}
      >
        {abgelaufen && endeZeit
          ? `${endeWort} um ${standZeit(endeZeit, jetzt, konv)}`
          : isRuhig
            ? warnZeitraum(w.beginn, w.ende, jetzt, konv).replace(' · ', ' ')
            : warnZeitraum(w.beginn, w.ende, jetzt, konv)}
        {andereZelle && (
          <Kette>
            {' · für '}
            <Wortlaut>{andereZelle}</Wortlaut>
          </Kette>
        )}
      </span>
      {hatText && (
        <span>
          <Button
            type="link"
            // Die Zeilenkennung gehört in den zugänglichen Namen, sonst n gleichnamige Umschalter.
            aria-label={`${offen ? 'Beschreibung ausblenden' : 'Beschreibung und Handlungsempfehlung'} zu ${titelSchreibung(w.ereignis)}`}
            aria-expanded={offen}
            aria-controls={textId}
            onClick={() => setOffen((o) => !o)}
            style={{ paddingInline: 0 }}
          >
            {offen ? 'Beschreibung ausblenden' : 'Beschreibung und Handlungsempfehlung'}
          </Button>
        </span>
      )}
      {hatText && offen && (
        <Stapel id={textId} abstand="xs">
          {ueberschrift && (
            <Textstufe als="p" stufe="textKlein" ton="text2">
              {ueberschrift}
            </Textstufe>
          )}
          {w.beschreibung?.trim() && (
            <Textstufe als="p" stufe="textKlein">
              {w.beschreibung}
            </Textstufe>
          )}
          {w.handlungsempfehlung?.trim() && (
            <Textstufe als="p" stufe="textKlein">
              <Augenbraue>Handlungsempfehlung</Augenbraue>
              <br />
              {w.handlungsempfehlung}
            </Textstufe>
          )}
        </Stapel>
      )}
    </li>
  );
}

function WarnGruppe({
  titel,
  liste,
  jetzt,
  konv,
  abgelaufen = false,
  warnzelle = null,
}: {
  titel: string;
  liste: readonly WetterWarnung[];
  jetzt: number;
  konv: AnzeigeKonventionen;
  abgelaufen?: boolean;
  /** Heutige Warnzelle: eine abweichende steht an der Warnung (LLH-2509). */
  warnzelle?: string | null;
}) {
  const { token } = useRollen();
  if (liste.length === 0) return null;
  return (
    <section aria-label={titel}>
      <Augenbraue
        als="h3"
        style={{ paddingInline: token.padding, paddingBlockStart: token.paddingSM }}
      >
        {titel} ({liste.length})
      </Augenbraue>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {warnungsSchluessel(liste).map(([schluessel, w]) => (
          <WarnungEintrag
            key={schluessel}
            w={w}
            jetzt={jetzt}
            konv={konv}
            abgelaufen={abgelaufen}
            warnzelle={warnzelle}
          />
        ))}
      </ul>
    </section>
  );
}

/**
 * Stabiler Schlüssel je Warnung aus ihrem INHALT, nicht aus dem Listenplatz: sonst klappte beim
 * Nachladen eine aufgeklappte Beschreibung zu oder sprang auf die Nachbarwarnung. Dubletten
 * bekommen einen Zähler. Rein.
 */
function warnungsSchluessel(liste: readonly WetterWarnung[]): Array<[string, WetterWarnung]> {
  const gesehen = new Map<string, number>();
  return liste.map((w) => {
    const grund = [w.stufe, w.ereignis, w.beginn ?? '', w.ende ?? '', w.ueberschrift].join('|');
    const n = gesehen.get(grund) ?? 0;
    gesehen.set(grund, n + 1);
    return [n === 0 ? grund : `${grund}#${n}`, w];
  });
}

function ortName(ort: WetterOrt | null | undefined): string | null {
  return ort?.name?.trim() || null;
}

/**
 * Fehlt der Einsatzort, erklärt die Seite das EINMAL über den Paneelen, mit dem Weg zu den
 * Einsatzdaten (LLH-1752, Spec `lage-wetter-pegel`, Szenario „Kein Einsatzort“). Alle drei
 * Wetterteile hängen an derselben Koordinate; die Warnungen stehen für sie. Solange die Antwort
 * fehlt oder nicht gilt (Laden, Fehler — auch ein gescheiterter Neuabruf mit alten Daten, dann
 * zeigen die Paneele „Erneut laden“), ist der Zustand unbekannt: kein Hinweis.
 */
export function WetterOhneOrtHinweis({
  zustand,
  wetter,
  onEinsatzdaten,
}: {
  /** Zustand der Abfrage wie an den Paneelen; nur `daten` darf etwas behaupten. */
  zustand: PaneelDatenzustand;
  wetter: WetterAnzeige | undefined;
  onEinsatzdaten: () => void;
}) {
  const { token } = useRollen();
  if (zustand !== 'daten' || wetter?.warnungen.zustand !== 'kein_ort') return null;
  return (
    <div
      data-lfh="wetter-kein-ort"
      style={{
        display: 'grid',
        gap: token.marginXS,
        justifyItems: 'start',
        paddingBlock: token.paddingSM,
        paddingInline: token.padding,
      }}
    >
      <Textstufe ton="text2">{KEIN_ORT_SEITE}</Textstufe>
      <Button onClick={onEinsatzdaten}>Einsatzort in den Einsatzdaten verorten</Button>
    </div>
  );
}

export function WarnungenPaneel({ zustand, wetter, jetzt, konv, onNeuladen }: TeilProps) {
  const { token } = useRollen();
  const teil = wetter?.warnungen;
  const stand = teil ? teilStand(teil, 'warnungen', jetzt, konv) : null;
  const ort = ortName(wetter?.ort);
  // Der Verlauf des Einsatzes (LLH-2509) hängt nicht am Abruf: er steht auch bei „Stand
  // unbekannt“ und ohne Einsatzort.
  const { giltJetzt, angekuendigt, abgelaufen } = teileWarnungen(
    teil?.zustand === 'ok' ? (teil.daten ?? []) : [],
    jetzt,
    teil?.abgelaufen ?? [],
  );
  // Gezählt wird, was gilt oder angekündigt ist; Abgelaufenes steht nur darunter (LLH-2491).
  const anzahl = giltJetzt.length + angekuendigt.length;
  const mitInhalt = stand && (stand.art === 'aktuell' || stand.art === 'veraltet');
  return (
    <Paneel titel="Amtliche Warnungen" meta={stand ? standMeta(stand, ort) : undefined}>
      <PaneelZustand
        zustand={zustand}
        titel="Warnungen"
        leerText=""
        leerAktion=""
        onLeerAktion={onNeuladen}
        onNeuladen={onNeuladen}
      >
        {stand && <StandHinweis stand={stand} />}
        {mitInhalt && (
          <>
            {anzahl === 0 ? (
              <div
                data-lfh="wetter-keine-warnung"
                style={{ paddingBlock: token.paddingSM, paddingInline: token.padding }}
              >
                <Textstufe stufe="textKlein">
                  Keine gültigen Warnungen{ort ? ` für ${ort}` : ''}.
                </Textstufe>
              </div>
            ) : (
              <>
                <WarnGruppe titel="Gilt jetzt" liste={giltJetzt} jetzt={jetzt} konv={konv} />
                <WarnGruppe titel="Angekündigt" liste={angekuendigt} jetzt={jetzt} konv={konv} />
              </>
            )}
          </>
        )}
        <WarnGruppe
          titel="Abgelaufen"
          liste={abgelaufen}
          jetzt={jetzt}
          konv={konv}
          abgelaufen
          warnzelle={ort}
        />
      </PaneelZustand>
    </Paneel>
  );
}

export function VorhersagePaneel({ zustand, wetter, jetzt, konv, onNeuladen }: TeilProps) {
  const { token } = useRollen();
  const { istSchmal } = useViewport();
  const teil = wetter?.vorhersage;
  const stand = teil ? teilStand(teil, 'vorhersage', jetzt, konv) : null;
  const daten = teil?.zustand === 'ok' ? teil.daten : null;
  const bloecke = daten ? vorhersageBloecke(daten.stunden, jetzt) : [];
  const mitInhalt = stand && (stand.art === 'aktuell' || stand.art === 'veraltet');
  const station = daten ? stationText(daten.station, daten.entfernung_m) : null;
  return (
    <Paneel
      titel="Vorhersage 24 h"
      meta={stand ? standMeta(stand, mitInhalt ? station : null) : undefined}
    >
      <PaneelZustand
        zustand={zustand}
        titel="Vorhersage"
        leerText=""
        leerAktion=""
        onLeerAktion={onNeuladen}
        onNeuladen={onNeuladen}
      >
        {/* Den Weg zu den Einsatzdaten trägt das Warnpaneel, nicht zwei gleichnamige Knöpfe. */}
        {stand && <StandHinweis stand={stand} />}
        {mitInhalt &&
          (bloecke.length === 0 ? (
            <div style={{ paddingBlock: token.paddingSM, paddingInline: token.padding }}>
              <Textstufe stufe="textKlein">
                Keine Vorhersagewerte für die nächsten 24 Stunden.
              </Textstufe>
            </div>
          ) : (
            <VorhersageTabelle
              bloecke={bloecke}
              summe={vorhersageSumme(bloecke)}
              jetzt={jetzt}
              konv={konv}
              schmal={istSchmal}
            />
          ))}
      </PaneelZustand>
    </Paneel>
  );
}

const FEHLT = '—';

/** Notiz einer Kennzahl: Zusatz und, bei einem ergänzten Wert, dessen Station. */
function notiz(...teile: Array<string | null | undefined>): string | undefined {
  const t = teile.filter((x): x is string => !!x);
  return t.length ? t.join(' · ') : undefined;
}

/** Einheit nur hinter einem Wert — „— °C" läse sich wie ein Messwert. */
function einheit(v: number | null | undefined, e: string): string | undefined {
  return v != null && Number.isFinite(v) ? e : undefined;
}

function Messwerte({ a }: { a: WetterAktuell }) {
  const { token } = useRollen();
  const { istSchmal } = useViewport();
  const von = (g: Parameters<typeof ergaenztVon>[1]) => ergaenztVon(a.ergaenzt, g);
  const richtung = himmelsrichtung(a.windrichtung_grad);
  const SymbolIcon = wetterSymbolIcon(a.symbol);
  /** Wert eines Datenfelds, bei Ergänzung mit der Station darunter. */
  const wert = (text: ReactNode, herkunft: string | null) => (
    <span style={{ display: 'grid', gap: 2 }}>
      <span>{text}</span>
      {herkunft && (
        <Textstufe stufe="textKlein" ton="gedaempft">
          {herkunft}
        </Textstufe>
      )}
    </span>
  );
  return (
    <div style={{ display: 'grid', gap: token.marginSM, padding: token.padding }}>
      {/* Vier in einer Reihe, unter md zwei mal zwei. Fest statt nach Breite: dort stünden vier
          Werte bei mittlerer Breite 3 + 1 mit leerer Zelle. */}
      <Kennzahlenband alsInhalt beschriftung="Messwerte" spalten={istSchmal ? 2 : 4}>
        <Kennzahl
          titel="Temperatur"
          wert={zahlText(a.temperatur_c, 1)}
          einheit={einheit(a.temperatur_c, '°C')}
          notiz={notiz(von('temperatur'))}
        />
        <Kennzahl
          titel="Wind"
          wert={zahlText(a.wind_kmh, 0)}
          einheit={einheit(a.wind_kmh, 'km/h')}
          notiz={notiz(`aus ${richtung ?? FEHLT}`, von('wind'))}
        />
        <Kennzahl
          titel="Böen"
          wert={zahlText(a.boeen_kmh, 0)}
          einheit={einheit(a.boeen_kmh, 'km/h')}
          notiz={notiz('stärkste der letzten Stunde', von('boeen'))}
        />
        <Kennzahl
          titel="Niederschlag"
          wert={zahlText(a.niederschlag_mm, 1)}
          einheit={einheit(a.niederschlag_mm, 'mm')}
          notiz={notiz('letzte Stunde', von('niederschlag'))}
        />
      </Kennzahlenband>
      <Datenraster beschriftung="Weitere Messwerte">
        <Datenfeld label="Wetterlage">
          {wert(
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: token.marginXS }}>
              {SymbolIcon && <SymbolIcon />}
              {wetterSymbolWort(a.symbol)}
            </span>,
            von('wetterlage'),
          )}
        </Datenfeld>
        <Datenfeld label="Sicht" mono>
          {wert(sichtText(a.sicht_m), von('sicht'))}
        </Datenfeld>
        <Datenfeld label="Bewölkung" mono>
          {wert(prozentText(a.bewoelkung_prozent), von('bewoelkung'))}
        </Datenfeld>
        <Datenfeld label="Luftfeuchte" mono>
          {wert(prozentText(a.luftfeuchte_prozent), von('luftfeuchte'))}
        </Datenfeld>
        <Datenfeld label="Taupunkt" mono>
          {wert(temperaturText(a.taupunkt_c), von('taupunkt'))}
        </Datenfeld>
        <Datenfeld label="Luftdruck" mono>
          {wert(druckText(a.luftdruck_hpa), von('luftdruck'))}
        </Datenfeld>
      </Datenraster>
    </div>
  );
}

export function AktuellPaneel({ zustand, wetter, jetzt, konv, onNeuladen }: TeilProps) {
  const teil = wetter?.aktuell;
  const stand = teil ? messStand(teil, jetzt, konv) : null;
  const daten = teil?.zustand === 'ok' ? teil.daten : null;
  const mitInhalt = daten && stand && (stand.art === 'aktuell' || stand.art === 'veraltet');
  const station = daten ? stationText(daten.station.name, daten.station.entfernung_m) : null;
  return (
    <div data-lfh="wetter-aktuell">
      <Paneel
        titel="Aktuelle Bedingungen"
        meta={stand ? standMeta(stand, mitInhalt ? station : null) : undefined}
      >
        <PaneelZustand
          zustand={zustand}
          titel="Aktuelle Bedingungen"
          leerText=""
          leerAktion=""
          onLeerAktion={onNeuladen}
          onNeuladen={onNeuladen}
        >
          {/* Den Weg zu den Einsatzdaten trägt das Warnpaneel, nicht drei gleichnamige Knöpfe. */}
          {stand && (
            <StandHinweis
              stand={stand}
              ausfallText={AUSFALL_AKTUELL}
              veraltetGrund={VERALTET_AKTUELL}
            />
          )}
          {mitInhalt && <Messwerte a={daten} />}
        </PaneelZustand>
      </Paneel>
    </div>
  );
}

/**
 * Die Quellen der Seite in EINER Zeile am Seitenende (LLH-2421, W4), immer sichtbar, auch bei
 * Ausfall und ohne Einsatzort. Sie nennt Anbieter, keine Datenprodukte („SYNOP“, „MOSMIX“ sagen
 * einer Einsatzkraft nichts). PEGELONLINE steht nur dabei, wenn die Seite ein Pegel-Paneel zeigt.
 */
export function Quellenzeile({ mitPegel }: { mitPegel: boolean }) {
  const { token } = useRollen();
  return (
    <div data-lfh="wetter-quellen" style={{ paddingInline: token.padding }}>
      <Textstufe stufe="textKlein" ton="gedaempft">
        <Kette>{[QUELLE_WETTER, mitPegel ? QUELLE_PEGEL : null].filter(Boolean).join(' · ')}</Kette>
      </Textstufe>
    </div>
  );
}
