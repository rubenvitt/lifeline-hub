import { theme } from 'antd';
import type { EtbEintragAnzeige, MeldeWeg } from '../api/types';
import Markdown from '../components/Markdown';
import { monoStil } from '../components/instrument';
import { inZone, type AnzeigeKonventionen } from '../anzeige/format';
import { uhrzeit, zeitpunkt } from '../anzeige/zeitDarstellung';
import { serverText } from '../anzeige/serverText';
import { formatGroesse } from '../karten/formatGroesse';
import { etbTyp } from '../theme/statusFarben';
import { istNachgetragen } from './typFarben';
import { MELDEWEG_OPTIONEN } from './schnellerfassungModell';
import { berichtigungsindex } from './zeitachseModell';
import { istUeberlang } from './druckUmbruch';
import '../druck/druckansichtSchmal.css';
import './etbDruckTabelle.css';

/**
 * Die Papierform des Einsatztagebuchs (LFH-22, design.md D5).
 *
 * ── BENANNTE AUSNAHME ──────────────────────────────────────────────────────────────
 * „Das ETB ist eine Zeitachse" und „Tabelle nur, wenn verglichen wird" gelten hier
 * ausdrücklich NICHT: die Druckansicht ist kein Bedienort, sondern der Vordruck mit laufender
 * Nummer, Zeit, Von/An, Inhalt. Deshalb:
 * - ein schlichtes HTML-`<table>`, weder `KatalogTabelle` noch `Datensicht`: keine
 *   Sortierung, kein Filter, kein Spaltenschalter, keine Zeilenaktion;
 * - nur eine Tabelle wiederholt ihren Kopf auf jeder Druckseite (`thead` als
 *   `table-header-group` in `druck/druck.css`), und eine Zeile bricht nicht über den Rand —
 *   außer sie ist überlang (`druckUmbruch.ts`, LFH-1009: ein freigegebener Lagebericht trägt
 *   seinen vollen Text und füllt sonst Seite 1 nicht);
 * - Ordnung AUFSTEIGEND nach `lfd_nr`, nicht nach Ereigniszeit: auf Papier beweist die
 *   lückenlose Nummernfolge die Vollständigkeit, und ein Nachtrag steht an seiner Nummer.
 * Das Typwort steht ohne Farbe: Farbe trägt auf Papier nichts, das Wort ist der zweite Kanal.
 *
 * Laufzeile (LLH-1837): die erste Zeile des `thead` nennt Dokumentart, Einsatz und Stand. Sie
 * wiederholt sich mit dem Tabellenkopf (Chromium, Firefox; WebKit wiederholt keinen Kopf), damit ein
 * loses Blatt zuordenbar bleibt. Nicht im `@page`-Randfeld: dort stünde Einsatztext als
 * CSS-Zeichenkette (Regel in `druck/druck.css`).
 *
 * Systemeinträge stehen verdichtet (LLH-1837): Nr. und Zeit wie sonst, danach eine kleinere Zelle
 * über die übrigen vier Spalten mit „System · Inhalt · Erfasser“. Die Zeile je Nummer bleibt, damit
 * die Nummernfolge lückenlos ist.
 * Anhänge (LFH-744) stehen als Text unter dem Inhalt, „Name · Größe" wie in der Zeitachse, aber
 * ohne Verweis: auf Papier führt er nirgendwohin, er soll nur zeigen, dass es Dateien gibt.
 *
 * Am schmalen Schirm (unter `md`, LFH-956) bleibt es eine Tabelle, nur angepasst: die Zeit steht
 * zweizeilig, Typ, Von/An und Erfasser wandern als Metazeile in die Inhaltszelle, und der Inhalt
 * nimmt die übrige Breite. Die Regeln stehen in `druck/druckansichtSchmal.css` und gelten nur am
 * Bildschirm; das Blatt behält seine sechs Spalten.
 *
 * Wer hier Sortierung oder Filter nachrüstet, baut einen zweiten Bedienort für das ETB und
 * gehört auf `Datensicht` zurück — mit Begründung gegen die Zeitachse.
 */

/** Kopf der Papierform; die Klasse sagt, wie die Spalte am schmalen Schirm steht. */
const SPALTEN: readonly (readonly [string, string | undefined])[] = [
  ['Nr.', undefined],
  ['Zeit', 'druckansicht-zeit'],
  ['Typ', 'druckansicht-nicht-schmal'],
  ['Von/An', 'druckansicht-nicht-schmal'],
  ['Inhalt', 'druckansicht-textspalte'],
  ['Erfasser', 'druckansicht-nicht-schmal'],
];

const MELDEWEG_WORT = Object.fromEntries(
  MELDEWEG_OPTIONEN.map((o) => [o.value, o.label]),
) as Record<MeldeWeg, string>;

interface Props {
  /** Text der Laufzeile über den Spaltenköpfen: „Einsatztagebuch · Einsatz · Stand …“. */
  laufzeile: string;
  /** Die gedruckte Auswahl, in beliebiger Ordnung. */
  eintraege: readonly EtbEintragAnzeige[];
  /**
   * Berichtigungen außerhalb der Auswahl (Berichtigungs-Durchgang aus `druckAbruf.ts`) —
   * nur für „berichtigt durch Nr. m" und die Nummer eines Grundeintrags, nicht gedruckt.
   */
  berichtigungen: readonly EtbEintragAnzeige[];
  konventionen: AnzeigeKonventionen;
}

/**
 * „nachgetragen um 1040" — als voller Zeitpunkt nur, wenn die Erfassung an einem anderen Tag lag
 * (LLH-1061: Rollen des Formatkerns, Darstellung von Einsatz bzw. Organisation).
 */
function nachtrag(e: EtbEintragAnzeige, konventionen: AnzeigeKonventionen): string {
  const ereignis = inZone(e.ereigniszeit, konventionen);
  const erfasst = inZone(e.received_at, konventionen);
  return `nachgetragen um ${
    erfasst.isSame(ereignis, 'day')
      ? uhrzeit(e.received_at, konventionen)
      : zeitpunkt(e.received_at, konventionen)
  }`;
}

/** Typ, Von/An und Meldeweg in einer Zeile: was am schmalen Schirm über dem Inhalt steht. */
function metazeile(e: EtbEintragAnzeige): string {
  return [
    etbTyp[e.typ].label,
    e.von && `von ${e.von}`,
    e.an && `an ${e.an}`,
    e.meldeweg && MELDEWEG_WORT[e.meldeweg],
  ]
    .filter(Boolean)
    .join(' · ');
}

export default function EtbDruckTabelle({
  laufzeile,
  eintraege,
  berichtigungen,
  konventionen,
}: Props) {
  const { token } = theme.useToken();
  const geordnet = [...eintraege].sort((a, b) => a.lfd_nr - b.lfd_nr);
  // Index über Auswahl ∪ Berichtigungs-Durchgang: so findet ein gedruckter Eintrag seine
  // Berichtigung auch dann, wenn sie nicht gedruckt wird.
  const bekannt = new Map<number, EtbEintragAnzeige>();
  for (const e of [...eintraege, ...berichtigungen]) bekannt.set(e.id, e);
  const index = berichtigungsindex([...bekannt.values()]);

  const zelle = {
    padding: `${token.paddingXXS}px ${token.paddingXS}px`,
    borderBlockEnd: `1px solid ${token.colorBorderSecondary}`,
    verticalAlign: 'top',
    textAlign: 'start',
  } as const;
  const hinweis = { color: token.colorTextSecondary, fontSize: token.fontSizeSM } as const;

  return (
    <table
      data-lfh="etb-druck-tabelle"
      style={{ width: '100%', borderCollapse: 'collapse', fontSize: token.fontSize }}
    >
      <thead>
        <tr>
          <th
            colSpan={SPALTEN.length}
            scope="colgroup"
            style={{
              ...zelle,
              ...hinweis,
              borderBlockEnd: 'none',
              fontWeight: 'normal',
              paddingBlockEnd: 0,
            }}
          >
            <span data-lfh="etb-druck-laufzeile">{laufzeile}</span>
          </th>
        </tr>
        <tr>
          {SPALTEN.map(([k, klasse]) => (
            <th
              key={k}
              scope="col"
              className={klasse}
              style={{
                ...zelle,
                borderBlockEnd: `1px solid ${token.colorBorder}`,
                fontWeight: 600,
              }}
            >
              {k}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {geordnet.map((e) => {
          const grund = index.grundeintrag(e);
          const durch = index.berichtigtDurch(e);
          // Systemeinträge stehen verdichtet (LLH-1837): kleinere Schrift, kaum Polsterung.
          const system = e.typ === 'system';
          const groesse = system ? token.fontSizeSM : token.fontSize;
          const rand = system ? { ...zelle, paddingBlock: 0 } : zelle;
          const nummerZelle = (
            <td style={{ ...rand, ...monoStil(groesse), whiteSpace: 'nowrap' }}>{e.lfd_nr}</td>
          );
          const zeitZelle = (
            <td
              className="druckansicht-zeit"
              style={{ ...rand, ...monoStil(groesse), whiteSpace: 'nowrap' }}
            >
              <div>{zeitpunkt(e.ereigniszeit, konventionen)}</div>
              {istNachgetragen(e.ereigniszeit, e.received_at) && (
                <div style={hinweis}>{nachtrag(e, konventionen)}</div>
              )}
            </td>
          );
          const berichtigungsHinweise = (
            <>
              {grund && (
                <div style={hinweis}>
                  {/* Die Nummer des Grundeintrags ist nur bekannt, wenn er geladen ist
                      (Auswahl oder Berichtigungs-Durchgang) — erfunden wird sie nie. */}
                  {grund.lfd_nr != null
                    ? `berichtigt Nr. ${grund.lfd_nr}`
                    : 'berichtigt einen Eintrag außerhalb dieser Auswahl'}
                </div>
              )}
              {durch.length > 0 && (
                <div style={hinweis}>
                  berichtigt durch{' '}
                  {[...durch]
                    .sort((a, b) => a.lfd_nr - b.lfd_nr)
                    .map((d) => `Nr. ${d.lfd_nr}`)
                    .join(', ')}
                </div>
              )}
            </>
          );
          if (system) {
            return (
              <tr key={e.id} data-lfh="etb-druck-system" style={{ fontSize: token.fontSizeSM }}>
                {nummerZelle}
                {zeitZelle}
                <td colSpan={4} className="druckansicht-textspalte" style={rand}>
                  <div className="etb-druck-system-zeile" style={{ columnGap: token.marginXXS }}>
                    <span>{`${etbTyp[e.typ].label} · `}</span>
                    <Markdown variante="kompakt" unterEbene={2}>
                      {serverText(e.inhalt, e.zeitstellen, konventionen)}
                    </Markdown>
                    <span>
                      {` · ${e.erfasser_name}`}
                      {e.erfasser_funktion && `, ${e.erfasser_funktion}`}
                    </span>
                  </div>
                  {berichtigungsHinweise}
                </td>
              </tr>
            );
          }
          return (
            <tr key={e.id} data-lfh={istUeberlang(e.inhalt) ? 'druck-ueberlang' : undefined}>
              {nummerZelle}
              {zeitZelle}
              <td className="druckansicht-nicht-schmal" style={zelle}>
                {etbTyp[e.typ].label}
              </td>
              <td className="druckansicht-nicht-schmal" style={zelle}>
                {e.von && <div>von {e.von}</div>}
                {e.an && <div>an {e.an}</div>}
                {e.meldeweg && <div style={hinweis}>{MELDEWEG_WORT[e.meldeweg]}</div>}
              </td>
              <td className="druckansicht-textspalte" style={zelle}>
                <div className="druckansicht-nur-schmal" style={hinweis}>
                  {metazeile(e)}
                </div>
                {/* Über dem Text steht der Titel des Druckkopfs (hier `h2`, weil der
                    Seitenkopf am Bildschirm das `h1` trägt); eine Gruppenüberschrift gibt es
                    nicht — `#` im Inhalt wird `h3`. */}
                <Markdown variante="dokument" unterEbene={2}>
                  {serverText(e.inhalt, e.zeitstellen, konventionen)}
                </Markdown>
                {e.anhaenge.length > 0 && (
                  <div style={hinweis} data-lfh="etb-druck-anhaenge">
                    <div>{e.anhaenge.length === 1 ? 'Anhang' : 'Anhänge'}</div>
                    <ul
                      aria-label={`Anhänge zu Nr. ${e.lfd_nr}`}
                      style={{ margin: 0, padding: 0, listStyle: 'none' }}
                    >
                      {e.anhaenge.map((a) => (
                        // Ein langer Dateiname ohne Leerzeichen bricht um, statt über A4 zu ragen.
                        <li key={a.id} style={{ overflowWrap: 'anywhere' }}>
                          {a.dateiname} · {formatGroesse(a.groesse)}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {berichtigungsHinweise}
                <div className="druckansicht-nur-schmal" style={hinweis}>
                  Erfasser: {e.erfasser_name}
                  {e.erfasser_funktion && `, ${e.erfasser_funktion}`}
                </div>
              </td>
              <td className="druckansicht-nicht-schmal" style={zelle}>
                {e.erfasser_name}
                {e.erfasser_funktion && <div style={hinweis}>{e.erfasser_funktion}</div>}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
