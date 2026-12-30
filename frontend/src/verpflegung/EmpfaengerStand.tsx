import { Fragment, useId, type ReactNode } from 'react';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import type { AusgabeEingabe, VerpflegungEmpfaenger, VerpflegungZeitfenster } from '../api/types';
import { useTrenner, WortMitZahl } from '../components/instrument/kette';
import { Augenbraue, monoStil, schriftStil, useRollen, Kennung } from '../components/instrument';
import {
  betreuungsstellenVon,
  staerkeAnzeige,
  verpflegungsstand,
  type AusgabeKurz,
  type StandZeile,
} from './empfaengerKern';
import { uhrzeit } from './verpflegungText';

export interface EmpfaengerStandProps {
  zeitfenster: Pick<VerpflegungZeitfenster, 'ausgaben' | 'bis_at' | 'verpflegt_anderswo'>;
  empfaenger: VerpflegungEmpfaenger;
  /** Auf diesem Gerät vorgemerkte Ausgaben DIESES Zeitfensters (nur „ausstehend“, nie verpflegt). */
  ausstehend?: readonly Pick<AusgabeEingabe, 'menge' | 'einheit_id'>[];
  /** Ebene der Überschriften „Ohne Ausgabe“ und „Mit Ausgabe“; „ohne Eintreffen“ eine darunter. */
  ueberschrift: 'h2' | 'h3' | 'h4';
}

const UNTER: Record<EmpfaengerStandProps['ueberschrift'], 'h3' | 'h4' | 'h5'> = {
  h2: 'h3',
  h3: 'h4',
  h4: 'h5',
};

/** „9 EP 12:10, 4 EP 12:40“ in der Anzeigezone. */
function ausgabenText(ausgaben: readonly AusgabeKurz[], uhr: (s: string) => string): string {
  return ausgaben.map((a) => `${a.menge} EP ${uhr(a.zeitpunkt_at)}`).join(', ');
}

/** Teile einer Zeile, getrennt (`useTrenner`); leere fallen weg. */
function Teile({ teile }: { teile: readonly (ReactNode | null | undefined | false)[] }) {
  const da = teile.filter((t) => t != null && t !== false && t !== '');
  const trenner = useTrenner();
  return (
    <>
      {da.map((t, i) => (
        <Fragment key={i}>
          {i > 0 && trenner}
          {t}
        </Fragment>
      ))}
    </>
  );
}

/**
 * Welche Einheit in einem Zeitfenster eine Ausgabe hat und welche nicht (LLH-1055 Teil II, Spec
 * `kraefte-verpflegung`, „Ohne Ausgabe“; Begriffe seit LLH-2419 V2: die App kennt Buchungen, nicht,
 * wer gegessen hat). Die Ableitung steht in `empfaengerKern.ts` ({@link verpflegungsstand}); diese
 * Fläche zeigt sie nur.
 *
 * „Ohne Ausgabe“ in der Folge des Kräftebaums, Untereinheiten eingerückt, je Zeile Funkrufname,
 * Stärke des Teilbaums (`summiereStaerke`/`staerkeText`, wie die Vorgabe der Menge) und Abschnitt;
 * darunter gesondert „ohne Eintreffen“. „Mit Ausgabe“ nennt die direkten Empfänger mit Menge und
 * Zeit und die mitversorgten Untereinheiten, dann die Zuführungen an Abschnitte und die Ausgaben
 * an Betreuungsstellen (LLH-1295); die Zahl „Mit Ausgabe · n“ zählt nur Einheiten. Am gebundenen
 * Gerät steht eine anderswo versorgte Einheit dort als „Ausgabe anderswo · n EP“ (LLH-1048,
 * `verpflegt_anderswo` des Servers).
 *
 * Reiner Stand, ohne Knöpfe: gewählt wird der Empfänger nur über die Auswahl der Ausgabeansicht
 * (LLH-2419 V4, eine Wahl an einem Ort). Ohne Einheiten im Einsatz gibt es die Fläche nicht.
 */
export default function EmpfaengerStand({
  zeitfenster,
  empfaenger,
  ausstehend = [],
  ueberschrift,
}: EmpfaengerStandProps) {
  const { token, rollen } = useRollen();
  const { konventionen } = useAnzeigeKonventionen();
  const id = useId();
  if (
    empfaenger.einheiten.length === 0 &&
    empfaenger.abschnitte.length === 0 &&
    betreuungsstellenVon(empfaenger).length === 0
  )
    return null;
  const stand = verpflegungsstand(zeitfenster, empfaenger, ausstehend);
  const uhr = (s: string) => uhrzeit(s, konventionen);
  // „ausstehend 3 EP“ trägt ein Wort: Textschrift mit gleich breiten Ziffern (ADR-0094).
  const nebentext = {
    ...schriftStil('textKlein'),
    fontVariantNumeric: 'tabular-nums' as const,
    color: rollen.text2,
  };
  const listeStil = { listStyle: 'none', margin: 0, padding: 0 } as const;
  const zeileStil = {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: token.marginSM,
    rowGap: token.marginXXS,
    paddingBlock: 2,
  } as const;

  const standZeile = (z: StandZeile) => (
    <li
      key={z.id}
      data-einheit={z.id}
      data-tiefe={z.tiefe}
      style={{ ...zeileStil, paddingInlineStart: z.tiefe * token.padding }}
    >
      <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
        <Teile
          teile={[
            z.name,
            z.funkrufname && <Kennung>{z.funkrufname}</Kennung>,
            staerkeAnzeige(z.einheit) && (
              <span style={monoStil('mono')}>{staerkeAnzeige(z.einheit)}</span>
            ),
            z.abschnitt,
            z.ausstehend > 0 && <span style={nebentext}>ausstehend {z.ausstehend} EP</span>,
            z.zufuehrung && (
              <span style={{ color: rollen.text2 }}>Zuführung an {z.zufuehrung}</span>
            ),
          ]}
        />
      </span>
    </li>
  );

  return (
    <section data-lfh="verpflegung-stand" aria-labelledby={`${id}-offen`} style={{ minWidth: 0 }}>
      <Augenbraue als={ueberschrift} id={`${id}-offen`}>
        <WortMitZahl wort="Ohne Ausgabe" zahl={stand.offen.length} />
      </Augenbraue>
      {stand.offen.length > 0 && (
        <ul data-lfh="stand-offen" style={listeStil}>
          {stand.offen.map(standZeile)}
        </ul>
      )}
      {stand.ohneEintreffen.length > 0 && (
        <>
          <Augenbraue als={UNTER[ueberschrift]} style={{ marginTop: token.marginXS }}>
            <WortMitZahl wort="ohne Eintreffen" zahl={stand.ohneEintreffen.length} />
          </Augenbraue>
          <ul data-lfh="stand-ohne-eintreffen" style={listeStil}>
            {stand.ohneEintreffen.map(standZeile)}
          </ul>
        </>
      )}
      <Augenbraue als={ueberschrift} style={{ marginTop: token.marginSM }}>
        <WortMitZahl wort="Mit Ausgabe" zahl={stand.verpflegt.length} />
      </Augenbraue>
      {stand.verpflegt.length > 0 && (
        <ul data-lfh="stand-verpflegt" style={listeStil}>
          {stand.verpflegt.map((z) => (
            <li key={z.id} data-einheit={z.id} style={zeileStil}>
              <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                <Teile
                  teile={[
                    z.name,
                    z.funkrufname && <Kennung>{z.funkrufname}</Kennung>,
                    z.ausgaben.length > 0 && (
                      <span key="m" style={monoStil('mono', 500)}>
                        {ausgabenText(z.ausgaben, uhr)}
                      </span>
                    ),
                    // Am gebundenen Gerät (LLH-1048): nur die Summe des Servers, ohne Zeit.
                    z.anderswo > 0 && 'Ausgabe anderswo',
                    z.anderswo > 0 && (
                      <span key="a" data-lfh="stand-anderswo" style={monoStil('mono', 500)}>
                        {z.anderswo} EP
                      </span>
                    ),
                    z.untereinheiten > 0 &&
                      `mit ${z.untereinheiten} ${z.untereinheiten === 1 ? 'Untereinheit' : 'Untereinheiten'}`,
                    z.abschnitt,
                    z.aufgeloest && <span style={{ color: rollen.text2 }}>aufgelöst</span>,
                  ]}
                />
              </span>
            </li>
          ))}
        </ul>
      )}
      {stand.zufuehrungen.length > 0 && (
        <ul data-lfh="stand-zufuehrung" style={listeStil}>
          {stand.zufuehrungen.map((z) => (
            <li key={z.id} data-abschnitt={z.id} style={zeileStil}>
              <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                <Teile
                  teile={[
                    `Zuführung ${z.name}`,
                    <span key="m" style={monoStil('mono', 500)}>
                      {ausgabenText(z.ausgaben, uhr)}
                    </span>,
                  ]}
                />
              </span>
            </li>
          ))}
        </ul>
      )}
      {stand.betreuung.length > 0 && (
        <ul data-lfh="stand-betreuung" style={listeStil}>
          {stand.betreuung.map((z) => (
            <li key={z.id} data-betreuungsstelle={z.id} style={zeileStil}>
              <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                <Teile
                  teile={[
                    z.name,
                    <span key="m" style={monoStil('mono', 500)}>
                      {ausgabenText(z.ausgaben, uhr)}
                    </span>,
                  ]}
                />
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
