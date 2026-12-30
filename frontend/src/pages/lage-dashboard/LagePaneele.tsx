import { Kette } from '../../components/instrument/kette';
import { Button } from 'antd';
/**
 * Die drei Paneele des Lage-Dashboards: Gefahrenmatrix · Sichtung · Jüngste ETB-Einträge (im Code
 * „Meldungsstrom“); in der Reihe „Sanitätsdienst“ (LLH-1574) steht „Verlauf“ statt der
 * Gefahrenmatrix. Rein darstellend
 * — Abfragen, Zustände und Wassermarke hält `LageDashboardPage.tsx`, die Ableitungen liegen in
 * `lageVerdichtung.ts` und `meldungsstrom.ts`.
 *
 * Form aus dem Dashboard-Baukasten (`frontend/AGENTS.md`, LLH-1140): `MatrixPaneel`,
 * `VerteilungsPaneel`, `StromPaneel`. Hier steht nur, was das Lagebild hineinlegt — Wortlaut,
 * Farben aus dem Vertrag, Fuß und Meta.
 */
import { useMemo, useState } from 'react';
import { dauer } from '../../anzeige/dauer';
import type { EtbEintragAnzeige } from '../../api/types';
import type { AnzeigeKonventionen } from '../../anzeige/format';
import { serverText } from '../../anzeige/serverText';
import {
  DashboardPaneel,
  MatrixPaneel,
  StromPaneel,
  VerteilungsPaneel,
  Zeitachseneintrag,
  monoStil,
  schriftStil,
  Stapel,
  Textstufe,
  useRollen,
  useTrenner,
} from '../../components/instrument';
import type { LiveVerbindungsStatus } from '../../live/liveVerbindung';
import {
  anlassVerlaufFarbe,
  bilanzFarbe,
  etbTyp,
  sichtung,
  warnstufeBalkenFarbe,
} from '../../theme/statusFarben';
import { sichtungsfarben, type AnlassVerlaufTon } from '../../theme/tokens';
import { WARNSTUFE_RANG, type GefahrenZeile, type SichtungsZeile } from './lageVerdichtung';
import { warnstufeTon, type Quellzustand } from './lagebild';
import {
  VERLAUF_STUNDEN,
  VERLAUF_TOENE,
  VERLAUF_TON_WORT,
  ablesung,
  anlassTon,
  ohneToene,
  verlaufAussage,
  type Verlauf,
} from './verlauf';
import {
  Ablesungsband,
  Bilanz,
  Diagramm,
  Grundlinie,
  Legende,
  Saeulen,
  Zeitachse,
  bandAn,
  saeulenGeometrie,
  schalteReihe,
  wertskala,
  type BilanzTon,
  type Bilanzschritt,
} from '../../components/instrument/diagramm';
import { useViewport } from '../../components/useViewport';
import { bannerText, stromQuelle, stromZeit } from './meldungsstrom';
import BerichtigtMarke from '../../etb/BerichtigtMarke';
import { modulName } from '../../einsatz/modulRegistry';
import { ANLASS_REIHE, ANLASS_WORT, SK_WORT } from '../../personen/personMeta';
import { useOhneVerbindung } from '../../offline/verbindung';
import { MIT_ERLAEUTERUNG } from '../gefahren/erlaeuterungen';
import { ErlaeuterungsZeichen } from '../gefahren/ErlaeuterungsMarke';

const LEGENDE = ['niedrig', 'mittel', 'hoch', 'akut'] as const;

/** Sperrhinweis mit dem sichtbaren Modulnamen aus der Registry, nie dem Schlüssel (LLH-2381). */
const gesperrtText = (key: string) => `Modul ${modulName(key)} nicht freigegeben.`;

export function GefahrenmatrixPaneel({
  zustand,
  zeilen,
  beurteilung,
  gebiete,
  onNeuladen,
  onGefahren,
}: {
  /** `gesperrt`: Modul Gefahren nicht freigegeben — Grund statt Fehler, kein Weg dorthin. */
  zustand: Quellzustand;
  zeilen: GefahrenZeile[];
  /**
   * Nicht beurteilte Gebiete (LLH-1090, `beurteilungHinweis`), `null` wenn alle beurteilt sind.
   * Ersetzt die Zählung unbewerteter Gefahrentypen: eine Zelle ohne Bewertung heißt „keine“.
   */
  beurteilung: string | null;
  gebiete: number;
  onNeuladen: () => void;
  onGefahren: () => void;
}) {
  const { token, rollen } = useRollen();
  const gesperrt = zustand === 'gesperrt';
  const leerText =
    gebiete === 0 ? 'Noch keine Gefahrengebiete angelegt.' : 'Keine Gefahr über Stufe „keine“.';
  return (
    <MatrixPaneel
      titel="Gefahrenmatrix"
      kennung="gefahren"
      zustand={zustand}
      meta={zustand === 'daten' ? `${gebiete} ${gebiete === 1 ? 'Gebiet' : 'Gebiete'}` : undefined}
      sprung={{ label: 'Gefahren', onKlick: onGefahren }}
      fuss={
        (zustand === 'daten' || zustand === 'leer') && !gesperrt && beurteilung ? (
          <span
            data-lfh="gefahren-beurteilung"
            style={{ ...schriftStil('textKlein'), color: rollen.achtungText }}
          >
            <Kette>{beurteilung}</Kette>
          </span>
        ) : undefined
      }
      leerText={leerText}
      gesperrtText={gesperrtText('gefahrenzonen')}
      leerAktion={{ label: 'Gefahren bewerten', onKlick: onGefahren }}
      onNeuladen={onNeuladen}
      stufen={LEGENDE}
      zeilen={zeilen.map((z) => ({
        schluessel: z.typ,
        name: z.label,
        // Name wie die Zelle des Palettenauszugs; mit Erläuterung endet er auf
        // „· mit Erläuterung“ (LLH-1365), das Zeichen ist für Hilfstechnik verborgen.
        beschriftung: `${z.label}: ${z.stufe}${z.mitErlaeuterung ? MIT_ERLAEUTERUNG : ''}`,
        zusatz: z.mitErlaeuterung ? (
          <ErlaeuterungsZeichen lfh="gefahrenzeile-erlaeuterung" />
        ) : undefined,
        rang: WARNSTUFE_RANG[z.stufe],
        farbe: warnstufeBalkenFarbe(z.stufe, token),
        stufenwort: z.stufe,
        ton: warnstufeTon(z.stufe),
      }))}
      unterLegende={
        // Das Zeichen der Matrix mit seinem Wort (LLH-1365), nur wenn eine Zeile es trägt.
        zeilen.some((z) => z.mitErlaeuterung) && (
          <div
            aria-hidden="true"
            data-lfh="gefahrenlegende-erlaeuterung"
            style={{ ...schriftStil('meta'), color: rollen.schwach }}
          >
            <ErlaeuterungsZeichen lfh="legende-erlaeuterung" /> mit Erläuterung
          </div>
        )
      }
    />
  );
}

export function SichtungsPaneel({
  zustand,
  zeilen,
  erfasst,
  ohneSichtung,
  versorgung,
  onNeuladen,
  onPersonen,
  onAufnehmen,
}: {
  /** `gesperrt`: Modul Betroffene nicht freigegeben — Grund statt Fehler, kein Weg dorthin. */
  zustand: Quellzustand;
  zeilen: SichtungsZeile[];
  erfasst: number;
  ohneSichtung: number;
  /** „Unterwegs / offen / abgeschlossen“ aus `versorgungsBilanz` (LLH-1332). */
  versorgung: { unterwegs: number; offen: number; abgeschlossen: number };
  onNeuladen: () => void;
  onPersonen: () => void;
  onAufnehmen: () => void;
}) {
  const { token, rollen } = useRollen();
  return (
    <VerteilungsPaneel
      titel="Sichtung"
      kennung="sichtung"
      zustand={zustand}
      meta={zustand === 'daten' ? `${erfasst} erfasst` : undefined}
      sprung={{ label: modulName('personen'), onKlick: onPersonen }}
      // Fuß: „Ohne Sichtung" und „Unterwegs / offen / abgeschlossen“ (`versorgungsBilanz`, der
      // Versorgungszustand des Servers). „Ohne Sichtung" steht immer, auch mit 0 — sonst
      // schob die live kommende und gehende Zeile das Paneel.
      fuss={
        zustand === 'daten' ? (
          <Stapel als="span" abstand="xs">
            <span
              data-lfh="ohne-sichtung"
              style={{ display: 'flex', justifyContent: 'space-between', gap: token.paddingSM }}
            >
              <Textstufe stufe="textKlein" ton="schwach">
                Ohne Sichtung
              </Textstufe>
              <span style={{ ...monoStil('monoKlein'), color: rollen.text2 }}>{ohneSichtung}</span>
            </span>
            <span
              data-lfh="transport-bilanz"
              style={{ display: 'flex', justifyContent: 'space-between', gap: token.paddingSM }}
            >
              <Textstufe stufe="textKlein" ton="schwach">
                Unterwegs / offen / abgeschlossen
              </Textstufe>
              <span style={{ ...monoStil('monoKlein'), color: rollen.text2 }}>
                {versorgung.unterwegs} / {versorgung.offen} / {versorgung.abgeschlossen}
              </span>
            </span>
          </Stapel>
        ) : undefined
      }
      leerText="Noch keine Personen erfasst."
      gesperrtText={gesperrtText('personen')}
      leerAktion={{ label: 'Person aufnehmen', onKlick: onAufnehmen }}
      onNeuladen={onNeuladen}
      zeilen={zeilen.map((z) => {
        const darstellung = sichtung[z.kategorie];
        const farbe = darstellung.farbe ? sichtungsfarben[darstellung.farbe] : null;
        return {
          schluessel: z.kategorie,
          attribute: { 'data-sichtung': z.kategorie },
          // Kürzel in Textfarbe, die BBK-Farbe im umrandeten Farbfeld davor: Gelb auf Hell und
          // Schwarz auf Dunkel wären als Schrift unlesbar.
          wort: darstellung.label,
          farbfeld: farbe ? { farbe, umrandung: token.colorText } : undefined,
          // Bedeutungswort aus EINER Quelle mit Betroffenenliste und Sichtungswahl (LLH-1752):
          // eine eigene Liste nannte SK IV „ohne Überlebenschance“, die Liste „abwartend“.
          beschreibung: SK_WORT[z.kategorie],
          wert: z.wert,
          anteil: z.anteil,
          balkenFarbe: farbe ?? rollen.gedaempft,
          // Schwarz auf der dunklen Spur verschwände — die Kontur hält ihn sichtbar.
          balkenKontur: darstellung.farbe === 'schwarz' ? rollen.gedaempft : undefined,
        };
      })}
    />
  );
}

/**
 * Wortlaut je Verbindungszustand — `Record` über die volle Union. `idle` ist „noch nicht offen",
 * nicht „live".
 */
const VERBINDUNG: Record<LiveVerbindungsStatus, string> = {
  idle: 'Verbindung wird aufgebaut',
  open: 'live',
  connecting: 'Verbindung wird aufgebaut',
  lost: 'Verbindung unterbrochen',
};

/**
 * Breite des Verbindungsworts: die des längsten, in `ch` (Ziffernbreite; das Meta steht seit
 * LLH-2046 in der Textschrift, deren Buchstaben meist schmaler sind). Ob der Paneelkopf umbricht, hängt sonst am Zustand: auf 390 px passte „live“ neben den
 * Titel, „Verbindung wird aufgebaut“ nicht, und der Kopf schrumpfte beim Verbinden von 53 auf
 * 38 px (LFH-629). Mit fester Breite bricht er in jedem Zustand gleich.
 */
/** Wort ohne Netz oder Server, vor jedem Leitungszustand (wie `offline` in der Kopfleiste). */
const OHNE_VERBINDUNG = 'offline';

const VERBINDUNG_BREITE = `${Math.max(
  ...[...Object.values(VERBINDUNG), OHNE_VERBINDUNG].map((w) => w.length),
)}ch`;

/**
 * Das Paneel zeigt ETB-Einträge aller Typen, keine Meldungen; daher nicht „Meldungsstrom“
 * (LLH-1046). Kurz, damit der Kopf neben Verbindungswort und „ETB“ im Dreierraster nicht umbricht.
 */
const STROM_TITEL = 'Jüngste ETB-Einträge';

export function MeldungsstromPaneel({
  einsatzId,
  zustand,
  sichtbar,
  neu,
  neuMindestens,
  liveStatus,
  konv,
  onAnzeigen,
  onNeuladen,
  onEtb,
  onErfassen,
}: {
  /** Für den Sprung auf die jüngste Berichtigung eines überholten Eintrags (LLH-1321). */
  einsatzId: number;
  /** `gesperrt`: Modul ETB nicht freigegeben — Grund statt Fehler, kein Weg dorthin (LFH-669). */
  zustand: Quellzustand;
  sichtbar: EtbEintragAnzeige[];
  neu: number;
  neuMindestens: boolean;
  liveStatus: LiveVerbindungsStatus;
  konv: AnzeigeKonventionen;
  onAnzeigen: () => void;
  onNeuladen: () => void;
  onEtb: () => void;
  onErfassen: () => void;
}) {
  const { rollen } = useRollen();
  const trenner = useTrenner();
  // Ohne Netz oder Server ist der Strom tot, auch wenn die EventSource das noch nicht gemeldet hat:
  // eine offene Leitung erfährt den Netzverlust erst spät, der Browser früher (LLH-1752).
  const ohneVerbindung = useOhneVerbindung();
  // „live" nur bei offener Leitung — bei totem Stream liefert der Cache weiter alte Daten.
  const metaFarbe = ohneVerbindung
    ? rollen.alarmText
    : liveStatus === 'open'
      ? rollen.bedien
      : liveStatus === 'lost'
        ? rollen.alarmText
        : rollen.schwach;
  // Der Sammelbanner steht an der Stelle des Verbindungsworts (LLH-1934). „live“ weicht ihm, denn
  // dass Neues kam, sagt er selbst; eine Störung bleibt daneben stehen (der Kopf darf dann
  // umbrechen, nur im Störfall).
  const wortWeicht = neu > 0 && !ohneVerbindung && liveStatus === 'open';
  return (
    <StromPaneel
      titel={STROM_TITEL}
      zustand={zustand}
      meta={
        wortWeicht ? undefined : (
          <span
            data-lfh="strom-live"
            style={{
              color: metaFarbe,
              display: 'inline-block',
              minWidth: VERBINDUNG_BREITE,
              textAlign: 'end',
            }}
          >
            {ohneVerbindung ? OHNE_VERBINDUNG : VERBINDUNG[liveStatus]}
          </span>
        )
      }
      sprung={{ label: 'ETB', onKlick: onEtb }}
      leerText="Noch keine Einträge im Einsatztagebuch."
      gesperrtText={gesperrtText('etb')}
      leerAktion={{ label: 'Eintrag erfassen', onKlick: onErfassen }}
      onNeuladen={onNeuladen}
      listeName="Jüngste Einträge"
      neu={neu}
      bannerText={bannerText(neu, neuMindestens)}
      bannerBreite={VERBINDUNG_BREITE}
      onAnzeigen={onAnzeigen}
    >
      {sichtbar.map((e) => (
        <Zeitachseneintrag
          key={e.id}
          als="li"
          data-lfd-nr={e.lfd_nr}
          zeit={stromZeit(e, konv)}
          nr={`Nr. ${e.lfd_nr}`}
          typ={e.typ}
          typwort={etbTyp[e.typ].label}
          // Ein berichtigter Eintrag trägt dieselbe Marke wie in der Zeitachse (LLH-1321): sonst
          // liest man im Strom die falsche Fassung als gültig.
          meta={
            <BerichtigtMarke einsatzId={einsatzId} eintrag={e}>
              {stromQuelle(e, trenner)}
            </BerichtigtMarke>
          }
        >
          <span
            style={{
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
              // Zeilenbegrenzung braucht `-webkit-box`: die Stufe kommt als Stil, nicht als Baustein.
              ...schriftStil('textKlein'),
              lineHeight: 1.4,
            }}
            title={serverText(e.inhalt, e.zeitstellen, konv)}
          >
            {serverText(e.inhalt, e.zeitstellen, konv)}
          </span>
        </Zeitachseneintrag>
      ))}
    </StromPaneel>
  );
}

/** Höhe der Säulenfläche in px; fest, damit das Paneel beim Nachladen nicht springt. */
const VERLAUF_HOEHE = 112;
/** Kleinste Skala: drei Kontakte in einer Stunde dürfen nicht wie Spitzenlast aussehen. */
const VERLAUF_MIN_SKALA = 4;
/** Platz über der höchsten Säule für ihren Wert und die Fugen zwischen den Teilen. */
const VERLAUF_KOPF = 24;
/** Platz unter der Grundlinie für die Stunden. */
const VERLAUF_ACHSE = 18;
/** Breite vor der ersten Messung (ein Drittel der Paneelreihe am Führungsrechner). */
const VERLAUF_ERSATZ_BREITE = 360;

/**
 * Paneel „Verlauf“ im Lagebild Sanitätsdienst (LLH-1574, design.md D3): Kontakte je Stunde,
 * gestapelt nach Anlass, statt der Gefahrenmatrix. Säulen aus dem Diagramm-Baukasten (ADR-0139,
 * LLH-2359): EIN Bild mit Aussage, Ablesung je Stunde per Zeiger und Pfeiltasten. Die Farbe trägt
 * der Anlass-Ton (`anlassVerlaufFarbe`), das Wort steht in Legende und Ablesung. Beschriftet ist
 * nur die Spitze (Wert über der Säule) und jede Stunde darunter.
 */
export function VerlaufPaneel({
  zustand,
  verlauf: voll,
  onNeuladen,
  onPersonen,
  onAufnehmen,
}: {
  /** `gesperrt`: Modul Betroffene nicht freigegeben — Grund statt Fehler, kein Weg dorthin. */
  zustand: Quellzustand;
  verlauf: Verlauf;
  onNeuladen: () => void;
  onPersonen: () => void;
  onAufnehmen: () => void;
}) {
  const { token, rollen } = useRollen();
  // Ausgeblendete Töne (LLH-2365): nur lokal; Skala, Säulen, Ablesung und Aussage rechnen den Rest.
  const [aus, setAus] = useState<ReadonlySet<AnlassVerlaufTon>>(new Set());
  const verlauf = useMemo(() => ohneToene(voll, aus), [voll, aus]);
  const skala = wertskala([verlauf.spitze?.gesamt ?? 0], VERLAUF_HOEHE - VERLAUF_KOPF, {
    abNull: true,
    mindestOben: VERLAUF_MIN_SKALA,
  });
  const n = verlauf.stunden.length;
  const geometrie = (breite: number) =>
    saeulenGeometrie(
      verlauf.stunden.map((s) => s.je),
      VERLAUF_TOENE,
      breite,
      VERLAUF_HOEHE,
      // Die Skala rechnet über die Höhe ohne Kopf; die Säulen stehen auf der Grundlinie darunter.
      { ...skala, y: (v) => skala.y(v) + VERLAUF_KOPF },
    );
  const farbe = (t: (typeof VERLAUF_TOENE)[number]) => anlassVerlaufFarbe(t, token);
  const leer = zustand === 'daten' && voll.imFenster === 0 ? 'leer' : zustand;
  return (
    <DashboardPaneel
      titel="Verlauf"
      zustand={leer}
      meta={zustand === 'daten' ? dauer(VERLAUF_STUNDEN * 60) : undefined}
      sprung={{ label: modulName('personen'), onKlick: onPersonen }}
      fuss={
        leer === 'daten' && verlauf.spitze ? (
          <span
            data-lfh="verlauf-spitze"
            style={{ display: 'flex', justifyContent: 'space-between', gap: token.paddingSM }}
          >
            <Textstufe stufe="textKlein" ton="schwach">
              Spitze
            </Textstufe>
            <span style={{ ...monoStil('monoKlein'), color: rollen.text2 }}>
              {verlauf.spitze.stunde} Uhr · {verlauf.spitze.gesamt}
            </span>
          </span>
        ) : undefined
      }
      leerText={`Keine Kontakte in den letzten ${VERLAUF_STUNDEN} Stunden.`}
      gesperrtText={gesperrtText('personen')}
      leerAktion={{ label: 'Person aufnehmen', onKlick: onAufnehmen }}
      onNeuladen={onNeuladen}
    >
      <div data-lfh="verlauf" style={{ display: 'grid', gap: token.paddingXS }}>
        <Diagramm
          kennung="verlauf-bild"
          aussage={verlaufAussage(verlauf, aus)}
          hoehe={VERLAUF_HOEHE + VERLAUF_ACHSE}
          ersatzBreite={VERLAUF_ERSATZ_BREITE}
          anzahl={n}
          stelleAn={(x, _y, f) => bandAn(x, f.breite, n)}
          anker={(i, f) => {
            const s = geometrie(f.breite)[i];
            return { x: s.x + s.breite / 2, y: s.oben };
          }}
          ablesung={(i) => {
            const s = verlauf.stunden[i];
            const zeilen = ANLASS_REIHE.filter((a) => s.jeAnlass[a] > 0).map((a) => ({
              wort: ANLASS_WORT[a],
              wert: String(s.jeAnlass[a]),
              farbe: farbe(anlassTon(a)),
            }));
            if (s.jeAnlass.ohne > 0)
              zeilen.push({
                wort: 'ohne Anlass',
                wert: String(s.jeAnlass.ohne),
                farbe: farbe('uebrige'),
              });
            return {
              kopf: `${s.stunde} Uhr${s.laufend ? ' · laufend' : ''}`,
              wert: String(s.gesamt),
              zeilen,
              text: ablesung(s),
            };
          }}
        >
          {({ breite, aktiv }) => {
            const saeulen = geometrie(breite);
            const spitze = verlauf.spitze ? verlauf.stunden.indexOf(verlauf.spitze) : -1;
            return (
              <>
                {aktiv != null && (
                  <Ablesungsband
                    x={saeulen[aktiv].x - 1}
                    y={0}
                    breite={saeulen[aktiv].breite + 2}
                    hoehe={VERLAUF_HOEHE}
                  />
                )}
                <Saeulen
                  kennung="verlauf-saeule"
                  saeulen={saeulen}
                  farbe={farbe}
                  merkmale={(i) => ({
                    'data-stunde': verlauf.stunden[i].stunde,
                    'data-gesamt': verlauf.stunden[i].gesamt,
                  })}
                />
                {spitze >= 0 && (
                  <text
                    x={saeulen[spitze].x + saeulen[spitze].breite / 2}
                    y={saeulen[spitze].oben - 3}
                    textAnchor="middle"
                    fill={rollen.text2}
                    style={monoStil('monoFein')}
                  >
                    {verlauf.spitze!.gesamt}
                  </text>
                )}
                <Grundlinie y={VERLAUF_HOEHE + 0.5} breite={breite} rolle="linieStark" />
                <Zeitachse
                  y={VERLAUF_HOEHE + 3}
                  breite={breite}
                  eintraege={saeulen.map((s, i) => ({
                    x: s.x + s.breite / 2,
                    text: verlauf.stunden[i].stunde,
                    betont: verlauf.stunden[i].laufend,
                  }))}
                />
              </>
            );
          }}
        </Diagramm>
        <Legende
          kennung="verlauf-legende"
          folge={VERLAUF_TOENE}
          wort={(t) => VERLAUF_TON_WORT[t]}
          farbe={farbe}
          aus={aus}
          onSchalte={(t) => setAus(schalteReihe(VERLAUF_TOENE, aus, t))}
        />
      </div>
    </DashboardPaneel>
  );
}

/** Grund statt einer Brücke, wenn ihre Quelle keine Daten hat. */
function bilanzGrund(zustand: Quellzustand, modul: string, leer: string): string {
  if (zustand === 'gesperrt') return gesperrtText(modul);
  if (zustand === 'laden') return 'lädt …';
  return leer;
}

/**
 * Paneel „Bilanz“ im Lagebild (LLH-2361, Entwurf `docs/design/2026-12-10-bilanz-wasserfall/`):
 * woraus die Bestände der Kacheln „In Versorgung“ und „Kräfte“ entstehen, über den ganzen Einsatz.
 * Eigene Reihe über die volle Breite, die zwei Brücken nebeneinander, am Handy untereinander. Jede
 * Brücke hängt an ihrer Quelle und nennt sonst den Grund; das Paneel zeigt Daten, sobald eine da
 * ist.
 */
export function BilanzPaneel({
  betroffene,
  kraefte,
  onNeuladen,
  onPersonen,
}: {
  betroffene: { zustand: Quellzustand; schritte: Bilanzschritt<BilanzTon>[]; satz: string | null };
  kraefte: { zustand: Quellzustand; schritte: Bilanzschritt<BilanzTon>[] | null };
  onNeuladen: () => void;
  onPersonen: () => void;
}) {
  const { token, rollen } = useRollen();
  const { abBreite } = useViewport();
  const farbe = (t: BilanzTon) => bilanzFarbe(t, token);
  // Jede Hälfte nennt ihren eigenen Grund (gesperrt, leer, Fehler mit „Erneut laden“); das Paneel
  // lädt nur, solange beide laden.
  const zustand: Quellzustand =
    betroffene.zustand === 'laden' && kraefte.zustand === 'laden' ? 'laden' : 'daten';
  const grund = (text: string) => (
    <span style={{ ...schriftStil('meta'), color: rollen.gedaempft }}>{text}</span>
  );
  const ohneBruecke = (z: Quellzustand, modul: string, leer: string, name: string) =>
    z === 'fehler' ? (
      <span>
        {grund(`${name} nicht geladen.`)}{' '}
        <Button type="link" onClick={onNeuladen} aria-label={`${name} erneut laden`}>
          Erneut laden
        </Button>
      </span>
    ) : (
      grund(bilanzGrund(z, modul, leer))
    );
  return (
    <DashboardPaneel
      titel="Bilanz"
      zustand={zustand}
      meta={zustand === 'daten' ? 'ganzer Einsatz' : undefined}
      sprung={
        betroffene.zustand === 'gesperrt'
          ? undefined
          : { label: modulName('personen'), onKlick: onPersonen }
      }
      leerText="Noch keine Personen und keine Kräfte erfasst."
      gesperrtText={gesperrtText('personen')}
      onNeuladen={onNeuladen}
    >
      <div
        data-lfh="lagebild-bilanz"
        style={{
          display: 'grid',
          gridTemplateColumns: abBreite('md') ? '2fr 1fr' : '1fr',
          gap: token.paddingLG,
        }}
      >
        <div style={{ display: 'grid', gap: token.paddingXXS, alignContent: 'start' }}>
          <Textstufe stufe="textKlein" ton="schwach">
            Betroffene
          </Textstufe>
          {betroffene.zustand === 'daten' ? (
            <>
              <Bilanz
                titel="Betroffene"
                schritte={betroffene.schritte}
                farbe={farbe}
                kennung="bilanz-betroffene"
              />
              {betroffene.satz && grund(betroffene.satz)}
            </>
          ) : (
            ohneBruecke(
              betroffene.zustand,
              'personen',
              'Noch keine Personen erfasst.',
              'Betroffene',
            )
          )}
        </div>
        <div style={{ display: 'grid', gap: token.paddingXXS, alignContent: 'start' }}>
          <Textstufe stufe="textKlein" ton="schwach">
            Kräfte (Personen)
          </Textstufe>
          {kraefte.schritte ? (
            <Bilanz
              titel="Kräfte"
              schritte={kraefte.schritte}
              farbe={farbe}
              kennung="bilanz-kraefte"
            />
          ) : (
            ohneBruecke(kraefte.zustand, 'personal', 'Noch keine Kräfte disponiert.', 'Kräfte')
          )}
        </div>
      </div>
    </DashboardPaneel>
  );
}
