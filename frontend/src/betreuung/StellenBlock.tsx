import { Space, Typography, theme } from 'antd';
import { KEINE_BERECHTIGUNG } from '../einsatz/modulRegistry';
import { useSprungSperre } from '../einsatz/useSprungSperre';
import { useMemo, type CSSProperties } from 'react';
import { useNavigate } from 'react-router';
import type {
  Betreuungsstelle,
  BetreuungsstelleArt,
  BetreuungsstelleStatus,
  StelleNamentlich,
} from '../api/types';
import ZeitAnzeige from '../anzeige/ZeitAnzeige';
import Datensicht, {
  spaltenFuer,
  type Kartenplan,
  type PrimaerAktion,
  type WeitereAktionen,
} from '../components/Datensicht';
import { KennungsLink } from '../components/kennungsLink';
import { betreuungsstellePfad } from '../routing/deeplinks';
import type { MenueEintrag } from '../components/MenueAusloeser';
import { MetaZeile, monoStil, Stapel } from '../components/instrument';
import { NUR_VORLESER, Status } from '../components/instrument/Status';
import { useDruckModus } from '../components/druck/useDruckModus';
import { useViewport } from '../components/useViewport';
import { useHandyRahmen } from '../einsatz/neuerRahmen';
import { aktionsSpalte } from '../components/aktionsSpalte';
import { leseTextSchrift } from '../components/textBreite';
import { useDichte } from '../theme/ThemeModeProvider';
import Bereichskopf from '../kommunikation/Bereichskopf';
import { auslastung, betreuungsstelleStatus } from '../theme/statusFarben';
import {
  ART_LABEL,
  BELEGUNGSART_LABEL,
  NAMENTLICH_RUECKNAHME,
  freiePlaetze,
  namentlichTeile,
  personenZahl,
} from './betreuungText';
import type { FilterImKopf } from './useFilterImKopf';
import MeldeVerlauf from './MeldeVerlauf';

/**
 * Block „Betreuungsstellen" der Betreuungsseite (seit LLH-1034 ihr einziger Block).
 *
 * Tabelle in JEDER Breite — hier wird verglichen („welche Stelle hat noch Platz?"). Fixierte
 * Kennung ist die Bezeichnung, nie die DB-`id`. Ausnahme ist das Handy im neuen Rahmen (nj8658vv):
 * Dort steht je Stelle eine Karte, der Vergleich läuft über Sortieren und Filtern hinter „Filter“.
 * Gedruckt wird auch vom Handy die Tabelle.
 *
 * „frei" nur bei gesetzter Kapazität. Die Auslastung („fast voll", „voll", „überbelegt") steht
 * als `Status` neben der Belegung, das Wort ist der zweite Kanal; unter 90 % kein Wort und
 * keine Farbe.
 *
 * RANGFOLGE NACH DER ZIELFRAGE (LFH-967): belegt und frei stehen direkt hinter der Kennung,
 * Status und Kapazität folgen, die Art weicht ab `lg` (`abBreite`, zurückholbar über den
 * Spaltenschalter). Sonst sah man bei 390 px nur Bezeichnung und Art, und die Belegung lag
 * hinter dem Querscrollen.
 *
 * Summen (in Betreuung, Kapazität, frei, voll) stehen seit LLH-1050 nur im Band über der Tabelle
 * (`UnterbringungKennzahlen`), nicht mehr im Blockkopf: eine Heimat je Zahl. Sortiert wird nach
 * Anlagereihenfolge — nach Auslastung sprängen die Zeilen bei jeder Meldung unter dem Cursor.
 *
 * Die Bezeichnung führt auf die Detailseite der Stelle (LLH-1044); dort stehen Bearbeiten und
 * Status, die Zeile trägt sie nicht mehr. Ein Klick in die Zeile führt als Komfort ebenfalls dorthin
 * (LLH-1050); Knöpfe und Links der Zeile bedienen ihren Klick allein (Riegel der `Datensicht`).
 *
 * Zeilenaktionen: „Belegung melden" direkt — unter `md` in der fixierten Kennung unter dem Namen,
 * sonst läge der Knopf bei 390 px hinter dem Querscrollen (LFH-967) —, „Stornieren" im Menü, an
 * einer unverorteten Stelle zuerst „Auf Karte verorten". Auch an einer geschlossenen Stelle (ohne
 * „Belegung melden") bleibt es ein Menü: gezählt wird NACH der Rechteprüfung, nicht nach dem
 * Zeilenzustand, sonst wechselte die Form der Spalte mit jedem Statuswechsel. Ohne
 * Schreibrecht entfällt die Spalte.
 *
 * „davon namentlich n" steht HINTER der Belegung: einzeln mit Verbleib „Notunterkunft"
 * hierher verbrachte Personen. Ein Hinweis, kein Summand — Sortierung, „frei", Auslastung und
 * Summe lesen nur `belegung.belegt`. Ohne Personenrecht fehlt das Feld.
 *
 * „Verlauf“ als Aufklappbereich je Zeile, auch ohne Schreibrecht; lädt erst beim Aufklappen.
 */

export type StelleAktion = 'verorten' | 'stornieren';

/**
 * Warum an einer geschlossenen Stelle nichts zurückgenommen werden kann (sonst stünde sie
 * „geschlossen und belegt“ da, der Server lehnt mit 422 ab). Steht EINMAL im Verlauf statt n
 * gesperrter Knöpfe.
 */
export const GESCHLOSSEN_HINWEIS = 'Stelle geschlossen: Zurücknehmen gesperrt';

/**
 * Wer am Meldeverlauf einer Stelle zurücknehmen darf und welcher Grund EINMAL darüber steht:
 * geschlossen (422) oder namentlich geführt (409, LLH-1612). Ohne Schreibrecht kein eigener
 * Grund, den nennt der Rechtehinweis über der Seite. Für Übersicht, Detailseite und Gerät.
 */
export function verlaufRuecknahme(
  s: Pick<Betreuungsstelle, 'status' | 'belegungsart'>,
  darfSchreiben: boolean,
): { darfZuruecknehmen: boolean; sperrHinweis: string | undefined } {
  const sperre =
    s.status === 'geschlossen'
      ? GESCHLOSSEN_HINWEIS
      : s.belegungsart === 'namentlich'
        ? NAMENTLICH_RUECKNAHME
        : undefined;
  return {
    darfZuruecknehmen: darfSchreiben && sperre == null,
    sperrHinweis: darfSchreiben ? sperre : undefined,
  };
}

const MENUE: readonly MenueEintrag<StelleAktion>[] = [
  { key: 'stornieren', label: 'Stornieren', gefahr: true },
];

/**
 * Menü einer Zeile: unverortet zuerst „Auf Karte verorten" — bei gesperrter Lagekarte gesperrt
 * mit Grund (LFH-888, M16).
 */
function stellenMenue(
  s: Pick<Betreuungsstelle, 'lat' | 'lon'>,
  karteGesperrt: boolean,
): readonly MenueEintrag<StelleAktion>[] {
  const verortet = s.lat != null && s.lon != null;
  if (verortet) return MENUE;
  const verorten: MenueEintrag<StelleAktion> = karteGesperrt
    ? { key: 'verorten', label: `Auf Karte verorten (${KEINE_BERECHTIGUNG})`, gesperrt: true }
    : { key: 'verorten', label: 'Auf Karte verorten' };
  return [verorten, ...MENUE];
}

/** Breite, in der ein langer Stellenname unter `md` umbricht (LFH-967, gemessen bei 390 px). */
const KENNUNG_MAX_PX = 150;

const ARTEN = Object.keys(ART_LABEL) as BetreuungsstelleArt[];
const STATUS = Object.keys(betreuungsstelleStatus) as BetreuungsstelleStatus[];

/** Die Belegung kommt aus der Registrierung, gemeldet wird hier nicht (LLH-1612). */
const isNamentlichOffen = (s: Betreuungsstelle) =>
  s.status !== 'geschlossen' && s.belegungsart === 'namentlich';

const leer = <Typography.Text type="secondary">—</Typography.Text>;

/**
 * „Belegung melden“ als Primäraktion der Zeile (LLH-1598, design.md D5): EINE Quelle für den Knopf
 * der Spalte und das Kontextmenü. Eine namentliche Stelle meldet der Server aus der Registrierung
 * (LLH-1612), eine geschlossene gar nicht.
 */
function belegungMelden(
  /** Am Spiegel ein Antrag, auch ohne Schreibrecht (LLH-1492). */
  darfMelden: boolean,
  onBelegungMelden: (s: Betreuungsstelle) => void,
): PrimaerAktion<Betreuungsstelle> {
  return {
    etikett: 'Belegung melden',
    zugaenglicherName: (s) => `Belegung melden für ${s.bezeichnung}`,
    sichtbar: (s) => darfMelden && s.status !== 'geschlossen' && s.belegungsart !== 'namentlich',
    onKlick: onBelegungMelden,
  };
}

/** Das ⋮ der Zeile, für Spalte und Kontextmenü (LLH-1598, design.md D5). */
function stellenWeitere(
  karteGesperrt: boolean,
  onAktion: (aktion: StelleAktion, s: Betreuungsstelle) => void,
): WeitereAktionen<Betreuungsstelle> {
  return {
    eintraege: (s) => stellenMenue(s, karteGesperrt),
    zugaenglicherName: (s) => `Aktionen zu Stelle ${s.bezeichnung}`,
    onWahl: (key, s) => onAktion(key as StelleAktion, s),
  };
}

const stellenSpalten = (
  einsatzId: number,
  namentlich: ReadonlyMap<number, number> | undefined,
  /** Mono-Stil der Zahl in „davon namentlich n". */
  zahlStil: CSSProperties,
  /** Unter `md` bleibt die Kennung schmal; die Aktionen ziehen in sie (`Datensicht`, LLH-1789). */
  schmal: boolean,
  /** Die Aktionsspalte aus `aktionsSpalte()`; `null` ohne Schreib- und Melderecht und an der Karte. */
  aktionen: ReturnType<typeof aktionsSpalte<Betreuungsstelle>> | null,
  /** Karte statt Tabelle: Alle Spalten bleiben, damit jede sortiert und filtert. */
  isKarte: boolean,
  darfMelden: boolean,
) => {
  /** An der Karte weicht keine Spalte; ihre Werte stehen im Feld „Angaben“. */
  const weichtUnter = (breite: 'lg' | 'xl') => (isKarte ? undefined : breite);
  return spaltenFuer<Betreuungsstelle>()([
    {
      key: 'bezeichnung',
      title: 'Bezeichnung',
      immerSichtbar: true,
      sortWert: (s) => s.bezeichnung,
      suchText: (s) => s.bezeichnung,
      render: (_, s) => {
        /*
         * Unter `md` bricht ein langer Name in einer gedeckelten Breite um, sonst schöbe er belegt
         * und frei aus dem Bild (die Tabelle ist inhaltsgetrieben breit, `max-content`). Darüber
         * steht er wie bisher einzeilig.
         */
        return (
          <KennungsLink
            to={betreuungsstellePfad(einsatzId, s.id)}
            style={
              schmal && !isKarte ? { display: 'inline-flex', maxWidth: KENNUNG_MAX_PX } : undefined
            }
          >
            <Typography.Text strong style={{ color: 'inherit' }}>
              {s.bezeichnung}
            </Typography.Text>
          </KennungsLink>
        );
      },
    },
    {
      key: 'belegt',
      title: 'Belegt',
      zahl: !isKarte,
      sortWert: (s) => s.belegung?.belegt,
      render: (_, s) => {
        const zusatz = namentlichTeile(namentlich?.get(s.id), s.belegung != null);
        const hinweis = zusatz && (
          <Typography.Text type="secondary" data-lfh="stelle-namentlich">
            {!isKarte && '· '}
            {zusatz.wort} <span style={zahlStil}>{zusatz.zahl}</span>
          </Typography.Text>
        );
        if (!s.belegung) {
          return (
            <Space wrap>
              <Typography.Text type="secondary">keine Meldung</Typography.Text>
              {isKarte && s.kapazitaet_personen != null && (
                <Typography.Text type="secondary">
                  Kapazität <span style={zahlStil}>{personenZahl(s.kapazitaet_personen)}</span>
                </Typography.Text>
              )}
              {hinweis}
            </Space>
          );
        }
        const stufe = auslastung(s.belegung.belegt, s.kapazitaet_personen);
        const inhalt = (
          <>
            {isKarte ? (
              <span>
                <span style={zahlStil}>{personenZahl(s.belegung.belegt)}</span>
                {s.kapazitaet_personen != null && (
                  <>
                    {' von '}
                    <span style={zahlStil}>{personenZahl(s.kapazitaet_personen)}</span>
                  </>
                )}
              </span>
            ) : (
              <span>{personenZahl(s.belegung.belegt)}</span>
            )}
            {stufe && <Status darstellung={stufe} />}
            {hinweis}
          </>
        );
        /*
         * Unter `md` steht das Auslastungswort unter der Zahl: die Tabelle ist inhaltsgetrieben
         * breit, und neben der Zahl schöbe es „frei“ aus dem Bild (LFH-967; der `Status`-Baustein
         * ist breiter als der frühere `StatusTag`).
         */
        return schmal && !isKarte ? (
          <Stapel abstand="xxs" ausrichten="start">
            {inhalt}
          </Stapel>
        ) : (
          <Space wrap>{inhalt}</Space>
        );
      },
    },
    {
      key: 'frei',
      title: 'Frei',
      zahl: true,
      sortWert: (s) => freiePlaetze(s),
      // Überbelegung zeigt 0 frei; wie weit darüber, sagt „überbelegt" neben der Belegung.
      render: (_, s) => {
        const frei = freiePlaetze(s);
        return frei == null ? leer : personenZahl(frei);
      },
    },
    {
      key: 'status',
      title: 'Status',
      sortWert: (s) => STATUS.indexOf(s.status),
      filter: {
        werte: STATUS.map((st) => ({ text: betreuungsstelleStatus[st].label, value: st })),
        trifft: (s, w) => s.status === w,
      },
      render: (_, s) => <Status darstellung={betreuungsstelleStatus[s.status]} />,
    },
    {
      key: 'kapazitaet',
      title: 'Kapazität',
      zahl: true,
      sortWert: (s) => s.kapazitaet_personen,
      render: (_, s) =>
        s.kapazitaet_personen != null ? personenZahl(s.kapazitaet_personen) : leer,
    },
    {
      key: 'art',
      title: 'Art',
      // Immer derselbe Wert je Stelle, keine Antwort auf die Zielfrage: weicht als Erste.
      abBreite: weichtUnter('lg'),
      sortWert: (s) => ARTEN.indexOf(s.art),
      filter: {
        werte: ARTEN.map((a) => ({ text: ART_LABEL[a], value: a })),
        trifft: (s, w) => s.art === w,
      },
      render: (_, s) => ART_LABEL[s.art],
    },
    {
      key: 'stand',
      title: 'Stand',
      zahl: true,
      abBreite: weichtUnter('lg'),
      sortWert: (s) => s.belegung?.zeitpunkt_at,
      // `ZeitAnzeige` liest den Wire-String als UTC — nie `dayjs(s)`.
      render: (_, s) =>
        s.belegung ? <ZeitAnzeige wert={s.belegung.zeitpunkt_at} rolle="kurz" /> : leer,
    },
    {
      key: 'abschnitt',
      title: 'Abschnitt',
      abBreite: weichtUnter('xl'),
      suchText: (s) => s.abschnitt_name,
      render: (_, s) => s.abschnitt_name ?? leer,
    },
    ...(isKarte
      ? [
          {
            key: 'angaben' as const,
            title: 'Angaben',
            render: (_: unknown, s: Betreuungsstelle) => (
              <MetaZeile>
                <MetaZeile.Teil>{ART_LABEL[s.art]}</MetaZeile.Teil>
                {s.belegung && (
                  <MetaZeile.Teil>
                    Stand{' '}
                    <MetaZeile.Zahl>
                      <ZeitAnzeige wert={s.belegung.zeitpunkt_at} rolle="kurz" />
                    </MetaZeile.Zahl>
                  </MetaZeile.Teil>
                )}
                <MetaZeile.Teil>{s.abschnitt_name}</MetaZeile.Teil>
                {/* Der Kurzgrund, warum „Belegung melden“ fehlt (LLH-1612). */}
                <MetaZeile.Teil>
                  {darfMelden && isNamentlichOffen(s) && BELEGUNGSART_LABEL.namentlich}
                </MetaZeile.Teil>
              </MetaZeile>
            ),
          },
        ]
      : []),
    ...(aktionen ? [aktionen] : []),
  ]);
};

type StelleSpalte = ReturnType<typeof stellenSpalten>[number]['key'];

export default function StellenBlock({
  einsatzId,
  stellen,
  namentlich,
  ladend,
  darfSchreiben,
  darfMelden = darfSchreiben,
  dataUpdatedAt,
  leerText = 'Keine Betreuungsstellen',
  filter,
  onBelegungMelden,
  onAktion,
}: {
  einsatzId: number;
  stellen: readonly Betreuungsstelle[];
  /** „davon namentlich" je Stelle; fehlt ohne Personenrecht. */
  namentlich?: readonly StelleNamentlich[] | null;
  ladend: boolean;
  darfSchreiben: boolean;
  /** „Belegung melden“ (LLH-1492: am Spiegel ein Antrag); Vorgabe `darfSchreiben`. */
  darfMelden?: boolean;
  dataUpdatedAt?: number;
  /** Text der leeren Tabelle; unter einer Eingrenzung nennt er sie (LLH-2464). */
  leerText?: string;
  /** Die Taste „Filter“ im Seitenkopf am Handy (`useFilterImKopf`). */
  filter?: FilterImKopf;
  onBelegungMelden: (s: Betreuungsstelle) => void;
  onAktion: (aktion: StelleAktion, s: Betreuungsstelle) => void;
}) {
  const { token } = theme.useToken();
  const navigate = useNavigate();
  const { istSchmal } = useViewport();
  const druckt = useDruckModus();
  const isKarte = useHandyRahmen() !== null && !druckt;
  const { dichte } = useDichte();
  const schrift = useMemo(leseTextSchrift, []);
  const karteGesperrt = useSprungSperre(einsatzId)('lagekarte');
  const namentlichJeStelle = useMemo(
    () => (namentlich ? new Map(namentlich.map((n) => [n.stelle_id, n.anzahl])) : undefined),
    [namentlich],
  );
  const aktion = useMemo(
    () => belegungMelden(darfMelden, onBelegungMelden),
    [darfMelden, onBelegungMelden],
  );
  const weitere = useMemo(() => stellenWeitere(karteGesperrt, onAktion), [karteGesperrt, onAktion]);
  /*
   * Der Kartenplan zeichnet nur am Handy im neuen Rahmen, bei `form="tabelle"` nie. Primäraktion und ⋮
   * stehen trotzdem darin: aus ihnen baut die `Datensicht` das Kontextmenü der Zeile (LLH-1598), und
   * die Spalte „Aktionen“ liest dieselben Daten.
   */
  const karte = useMemo<Kartenplan<Betreuungsstelle, StelleSpalte>>(
    () => ({
      art: 'plan',
      titel: { spalte: 'bezeichnung' },
      status: (s) => betreuungsstelleStatus[s.status],
      sekundaer: ['belegt', 'frei', isKarte ? 'angaben' : 'art'],
      gestapelt: true,
      ...(isKarte ? { niedrig: { ohneEtikett: ['angaben' as const] } } : {}),
      aktion,
      ...(darfSchreiben ? { weitere } : {}),
    }),
    [aktion, weitere, darfSchreiben, isKarte],
  );
  const spalten = useMemo(
    () =>
      stellenSpalten(
        einsatzId,
        namentlichJeStelle,
        monoStil(token.fontSize),
        istSchmal,
        !isKarte && (darfSchreiben || darfMelden)
          ? aktionsSpalte<Betreuungsstelle>({
              aktion: {
                ...aktion,
                // Eine namentliche Stelle meldet der Server aus der Registrierung (LLH-1612): der
                // Kurzgrund steht in der Zeile statt eines Knopfs, der nur 409 brächte.
                ersatz: (s) =>
                  darfMelden && isNamentlichOffen(s) ? (
                    <Typography.Text type="secondary">
                      {BELEGUNGSART_LABEL.namentlich}
                    </Typography.Text>
                  ) : null,
              },
              weitere: darfSchreiben ? weitere : undefined,
              dichte,
              schrift,
            })
          : null,
        isKarte,
        darfMelden,
      ),
    [
      einsatzId,
      darfSchreiben,
      darfMelden,
      aktion,
      weitere,
      namentlichJeStelle,
      token.fontSize,
      istSchmal,
      dichte,
      schrift,
      isKarte,
    ],
  );

  const aufklappen = useMemo(
    () => ({
      etikett: 'Verlauf',
      zugaenglicherName: (s: Betreuungsstelle) => `Verlauf zu Stelle ${s.bezeichnung}`,
      inhalt: (s: Betreuungsstelle) => (
        <MeldeVerlauf
          einsatzId={einsatzId}
          art="stelle"
          objektId={s.id}
          {...verlaufRuecknahme(s, darfSchreiben)}
        />
      ),
    }),
    [einsatzId, darfSchreiben],
  );

  return (
    <div id={filter?.flaecheId} style={{ marginBottom: token.marginLG }}>
      {isKarte ? (
        // Der Seitenkopf sagt dasselbe, und es ist der einzige Block der Seite.
        <h2 style={NUR_VORLESER}>Betreuungsstellen</h2>
      ) : (
        <Bereichskopf titel="Betreuungsstellen" ueberschrift="h2" dataUpdatedAt={dataUpdatedAt} />
      )}
      <Datensicht
        bezeichnung="Betreuungsstellen"
        form={isKarte ? 'karte' : 'tabelle'}
        spalten={spalten}
        daten={stellen}
        zeilenSchluessel={(s) => `stelle-${s.id}`}
        ladend={ladend}
        leerText={leerText}
        karte={karte}
        aufklappen={aufklappen}
        {...filter?.sicht}
        onZeileKlick={(s) => navigate(betreuungsstellePfad(einsatzId, s.id))}
      />
    </div>
  );
}
