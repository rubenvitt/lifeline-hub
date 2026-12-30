import { Button } from 'antd';
import { useRuhigeGestalt } from '../einsatz/neuerRahmen';
import type { CSSProperties } from 'react';
import type { Person } from '../api/types';
import {
  Aufgliederung,
  Paneel,
  PaneelZeile,
  Stapel,
  Textstufe,
  monoStil,
  schriftStil,
  useRollen,
  type Segment,
} from '../components/instrument';
import { sichtung } from '../theme/statusFarben';
import { sichtungsfarben } from '../theme/tokens';
import { SK_WORT } from './personMeta';
import {
  kontakteJeEinheit,
  offeneFelder,
  ohneAbgeschlossene,
  sichtungsbild,
  SICHTUNGSBILD_REIHE,
  verbleibZaehlung,
  type SichtungsbildSchluessel,
} from './personenBilanz';
import { einheitText } from './VersorgtVon';

/**
 * Rechte Seitenleiste der Betroffenen-Seite: „Sichtungsbild", „Verbleib", „Versorgt von" (nur mit
 * mindestens einer versorgenden Einheit, LLH-1567), „Offene Felder". Alle
 * Zahlen aus `personen/personenBilanz.ts` über DIESELBE Menge wie die Liste; über einem
 * Ladefehler steht sie nicht, sonst meldete sie Nullen, die niemand erhoben hat.
 *
 * Sichtung in BBK-Farben, nicht in den Entwurfsfarben (umsetzung.md, Entscheidung 2): die
 * Farbfelder lesen `sichtung[k].farbe` wie `SichtungsTag`.
 * Der Balken ist `Aufgliederung` mit Umrandung je Segment (das schwarze „tot" verschwände
 * sonst nachts, Gelb am Tag). Zugänglich als EIN Bild mit Wortlaut über ALLE Kategorien, auch
 * die leeren; die Liste darunter ist der zweite Kanal.
 */

interface Props {
  alle: readonly Person[];
  uhsName: (id: number) => string | undefined;
  nurLuecken: boolean;
  onNurLuecken: (an: boolean) => void;
}

function farbe(k: SichtungsbildSchluessel): string | null {
  if (k === 'ohne') return null;
  const f = sichtung[k].farbe;
  return f ? sichtungsfarben[f] : null;
}

function kuerzel(k: SichtungsbildSchluessel): string {
  return k === 'ohne' ? '—' : sichtung[k].label;
}

function Farbfeld({ k, groesse }: { k: SichtungsbildSchluessel; groesse: number }) {
  const { token } = useRollen();
  const f = farbe(k);
  return (
    <span
      aria-hidden="true"
      data-sichtung-feld={k}
      style={{
        display: 'inline-block',
        width: groesse,
        height: groesse,
        flex: `0 0 ${groesse}px`,
        background: f ?? 'transparent',
        border: `1px solid ${k === 'ohne' ? token.colorTextTertiary : token.colorText}`,
      }}
    />
  );
}

/** Satz des Paneels „Offene Felder". Ohne Netz nicht geladene Fundorte (LFH-1095) bekommen
 *  keine Zahl und keine Vollständigkeit — die hat niemand geprüft. */
function offeneFelderText(offen: ReturnType<typeof offeneFelder>): string {
  const datensaetze = `${offen.datensaetze} ${offen.datensaetze === 1 ? 'Datensatz' : 'Datensätze'}`;
  if (offen.fundortNichtGeladen > 0) {
    const satz = `${offen.ohneVerbleib} ohne Verbleib, Fundort nicht geladen`;
    return offen.datensaetze === 0 ? satz : `${satz} — ${datensaetze}`;
  }
  if (offen.datensaetze === 0) return 'Keine offenen Felder bei angetroffenen Personen.';
  return `${offen.ohneVerbleib} ohne Verbleib, ${offen.ohneFundort} ohne Fundort — ${datensaetze}`;
}

export default function BetroffenenSeitenleiste({
  alle,
  uhsName,
  nurLuecken,
  onNurLuecken,
}: Props) {
  const { token, rollen } = useRollen();
  const isRuhig = useRuhigeGestalt();
  // Abgeschlossene zählen im Sichtungsbild nicht, im Verbleib schon (LLH-1332).
  const bild = sichtungsbild(ohneAbgeschlossene(alle));
  const verbleib = verbleibZaehlung(alle, uhsName);
  const offen = offeneFelder(alle);
  const kontakte = kontakteJeEinheit(alle);
  // Alle Kategorien, auch die leeren: der zugängliche Name zählt sie vollständig auf.
  const segmente: Segment[] = SICHTUNGSBILD_REIHE.map((k) => ({
    label: k === 'ohne' ? 'ohne Sichtung' : kuerzel(k),
    wert: bild.je[k],
    farbe: farbe(k) ?? rollen.flaeche3,
    umrandung: token.colorTextTertiary,
  }));

  const zeile: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: token.marginSM,
    paddingBlock: token.paddingXXS,
  };

  return (
    <>
      <Paneel titel="Sichtungsbild">
        <div
          style={{
            padding: token.padding,
            display: 'flex',
            flexDirection: 'column',
            gap: token.margin,
          }}
        >
          <Stapel richtung="zeile" ausrichten="baseline" abstand="sm">
            <span
              data-lfh="summe"
              style={
                isRuhig
                  ? { ...schriftStil('seitentitel'), fontVariantNumeric: 'tabular-nums' }
                  : { ...monoStil('datenwertGross'), lineHeight: 1 }
              }
            >
              {bild.gesamt}
            </span>
            {/* „gesamt“, nicht „erfasst“: „erfasst“ ist ein Personenstatus (LFH-963). */}
            <Textstufe stufe={isRuhig ? 'text' : 'textKlein'} ton={isRuhig ? undefined : 'schwach'}>
              gesamt
            </Textstufe>
          </Stapel>
          <Aufgliederung
            segmente={segmente}
            titel="Betroffene nach Sichtung"
            hoehe={8}
            legende={false}
          />
          <ul
            aria-label="Sichtungskategorien"
            style={{
              listStyle: 'none',
              margin: 0,
              padding: 0,
              display: 'grid',
              gap: token.marginXS,
            }}
          >
            {SICHTUNGSBILD_REIHE.map((k) => (
              <li key={k} data-sichtung-zeile={k} style={zeile}>
                <Farbfeld k={k} groesse={8} />
                {/* Das Etikett („SK I“, „unverletzt“) trägt Wörter: Textschrift (ADR-0094). */}
                <span style={{ ...schriftStil('textKlein'), color: rollen.text2, width: 72 }}>
                  {kuerzel(k)}
                </span>
                <span style={{ flex: 1, ...schriftStil('textKlein'), color: rollen.schwach }}>
                  {SK_WORT[k]}
                </span>
                <span style={{ ...monoStil(15), color: rollen.text }}>{bild.je[k]}</span>
              </li>
            ))}
          </ul>
        </div>
      </Paneel>

      <Paneel titel="Verbleib">
        <ul aria-label="Verbleib" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {verbleib.map((v) => (
            <li key={v.schluessel} data-verbleib={v.schluessel}>
              <PaneelZeile
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  justifyContent: 'space-between',
                  gap: token.marginSM,
                }}
              >
                <span
                  style={{
                    ...schriftStil('textKlein'),
                    color: v.offen ? rollen.achtungText : rollen.gedaempft,
                  }}
                >
                  {v.label}
                </span>
                <span
                  style={{
                    ...monoStil('monoGross'),
                    color: v.offen && v.wert > 0 ? rollen.achtungText : rollen.text,
                  }}
                >
                  {v.wert}
                </span>
              </PaneelZeile>
            </li>
          ))}
        </ul>
      </Paneel>

      {kontakte.length > 0 && (
        <Paneel titel="Versorgt von">
          <ul aria-label="Versorgt von" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {kontakte.map((k) => (
              <li key={k.einheitId} data-kontakte-einheit={k.einheitId}>
                <PaneelZeile
                  style={{
                    display: 'flex',
                    alignItems: 'baseline',
                    justifyContent: 'space-between',
                    gap: token.marginSM,
                  }}
                >
                  <Textstufe stufe="textKlein" ton="gedaempft">
                    {einheitText(k.name, k.abschnitt)}
                  </Textstufe>
                  <span style={{ ...monoStil('monoGross'), color: rollen.text }}>{k.wert}</span>
                </PaneelZeile>
              </li>
            ))}
          </ul>
        </Paneel>
      )}

      <Paneel titel="Offene Felder">
        <div
          style={{
            padding: token.padding,
            display: 'flex',
            flexDirection: 'column',
            gap: token.marginSM,
          }}
        >
          <p
            data-lfh="offene-felder"
            style={{
              margin: 0,
              ...schriftStil('textKlein'),
              lineHeight: 1.5,
              color: rollen.gedaempft,
            }}
          >
            {offeneFelderText(offen)}
          </p>
          <Button
            // Umschalter: der Name bleibt, der Zustand steht in `aria-pressed` und der Füllung.
            aria-pressed={nurLuecken}
            type={nurLuecken ? 'primary' : 'default'}
            onClick={() => onNurLuecken(!nurLuecken)}
            disabled={!nurLuecken && offen.datensaetze === 0}
            block
          >
            Nur Lücken zeigen
          </Button>
        </div>
      </Paneel>
    </>
  );
}
