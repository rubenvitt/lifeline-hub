import { useHandyRahmen } from '../einsatz/neuerRahmen';
import { theme } from 'antd';
import { useMemo } from 'react';
import type { Betreuungsstelle, StelleNamentlich } from '../api/types';
import { Kennzahl, Kennzahlenband, zahlenzeileAbstand } from '../components/instrument';
import { personenZahl } from './betreuungText';
import { unterbringungKennzahl } from './unterbringungKennzahl';

/** Titel der Zellen, auch für die Platzhalter im Ladezustand. */
const TITEL = [
  'In Betreuung',
  'Kapazität',
  'Frei',
  'Stellen in Betrieb',
  'Voll/überbelegt',
] as const;

/** In der Zeile am Handy steht das Wort hinter der Zahl. */
const WORT: Partial<Record<string, string>> = {
  'In Betreuung': 'in Betreuung',
  Frei: 'frei',
  'Voll/überbelegt': 'voll/überbelegt',
  'Davon namentlich': 'davon namentlich',
};

/** Was ein Sprung aus dem Band zeigt (LLH-2464): die vollen und überbelegten Stellen. */
const ZIEL_VOLL = 'volle und überbelegte Stellen zeigen';

/** Zugänglicher Name einer Zelle mit Sprung: Titel, Zahl und Notiz wie gezeigt, dann das Ziel. */
const zielName = (titel: string, wert: string, notiz: string | undefined) =>
  `${titel} ${wert}${notiz ? `, ${notiz}` : ''}: ${ZIEL_VOLL}`;

/** „1 Stelle" / „2 Stellen". */
const stellenWort = (n: number) => (n === 1 ? '1 Stelle' : `${personenZahl(n)} Stellen`);

/**
 * Kennzahlenband der Betreuungsübersicht (LLH-1050): „Unterbringung in Zahlen" — In Betreuung,
 * Kapazität, Frei, Stellen in Betrieb, Voll/überbelegt und mit Personenrecht „Davon namentlich".
 * Die Leitfrage (wie viele sind untergebracht, wo ist Platz, welche Stelle ist voll) in einer
 * Zeile, bevor die Tabelle Stelle für Stelle folgt. Gerechnet wird nur in
 * {@link unterbringungKennzahl}; hier steht nur Wortlaut und Ton.
 *
 * - Abwesenheit statt 0: ohne jede Meldung steht bei „In Betreuung" „—" mit „keine Meldung",
 *   ohne jede Kapazität bei „Kapazität" und „Frei" „—". Ohne Stelle entfällt das Band (die Seite
 *   zeigt dann den Leerzustand), ohne Personenrecht die Zelle „Davon namentlich".
 * - Ton: „Frei" 0 `achtung` (kein Platz mehr), sonst `normal`; „Voll/überbelegt" über 0 `alarm`.
 *   Das Wort in Augenbraue und Notiz ist der zweite Kanal.
 * - Ausweg (LLH-2464, „Ein Hinweis trägt seinen Ausweg"): „Voll/überbelegt" über 0 und „Frei" 0
 *   führen auf `zielVoll`, die Übersicht mit `?nur=voll`. Frei 0 heißt: jede gemeldete Stelle mit
 *   Kapazität ist voll (Kapazität ≥ 1) — die Ursache steht in derselben Sicht. Bei 0 bzw. Platz
 *   kein Link.
 * - Die Notizen stehen einzeilig (`notizZeilen`), das Band hält seine Höhe bei Live-Meldungen.
 *   Bei 390 px bricht es in zwei Spalten um (`auto-fit` des Bands), ohne Querscrollen.
 */
export default function UnterbringungKennzahlen({
  stellen,
  namentlich,
  ladend,
  zielVoll,
}: {
  stellen: readonly Betreuungsstelle[];
  /** „davon namentlich" je Stelle; fehlt ohne Personenrecht. */
  namentlich?: readonly StelleNamentlich[] | null;
  ladend: boolean;
  /** Adresse der Übersicht, eingegrenzt auf die vollen Stellen (`betreuungPfad`, `nur: 'voll'`). */
  zielVoll?: string;
}) {
  const { token } = theme.useToken();
  const k = useMemo(() => unterbringungKennzahl(stellen, namentlich), [stellen, namentlich]);
  const abstand = {
    marginBottom: useHandyRahmen() ? zahlenzeileAbstand(token, true) : token.marginLG,
  };

  if (ladend) {
    return (
      <div data-lfh="unterbringung-kennzahlen" style={abstand}>
        <Kennzahlenband beschriftung="Unterbringung in Zahlen" notizZeilen={1} hasZiele>
          {TITEL.map((titel) => (
            <Kennzahl
              key={titel}
              titel={titel}
              wort={WORT[titel]}
              wert={null}
              zustand="laden"
              groesse="klein"
            />
          ))}
        </Kennzahlenband>
      </div>
    );
  }
  if (k == null) return null;

  const zahl = (n: number | null) => (n == null ? '—' : personenZahl(n));
  const freiNotiz =
    k.freiOhneMeldung > 0 ? `${personenZahl(k.freiOhneMeldung)} ohne Meldung` : undefined;
  const freiZiel = k.frei === 0 && k.voll > 0 ? zielVoll : undefined;
  const vollZiel = k.voll > 0 ? zielVoll : undefined;
  return (
    <div data-lfh="unterbringung-kennzahlen" style={abstand}>
      <Kennzahlenband beschriftung="Unterbringung in Zahlen" notizZeilen={1} hasZiele>
        <Kennzahl
          titel="In Betreuung"
          wort={WORT['In Betreuung']}
          wert={zahl(k.inBetreuung)}
          isNotizInZeile
          groesse="klein"
          notiz={
            k.inBetreuung == null
              ? 'keine Meldung'
              : k.ohneMeldung > 0
                ? `${stellenWort(k.ohneMeldung)} ohne Meldung`
                : undefined
          }
        />
        <Kennzahl
          titel="Kapazität"
          wert={zahl(k.kapazitaet)}
          isNotizInZeile
          groesse="klein"
          notiz={
            k.kapazitaet == null
              ? 'nicht festgelegt'
              : k.ohneKapazitaet > 0
                ? `${personenZahl(k.ohneKapazitaet)} ohne Kapazität`
                : undefined
          }
        />
        <Kennzahl
          titel="Frei"
          wort={WORT.Frei}
          wert={zahl(k.frei)}
          groesse="klein"
          ton={k.frei == null ? 'neutral' : k.frei === 0 ? 'achtung' : 'normal'}
          notiz={freiNotiz}
          isNotizInZeile
          ziel={freiZiel}
          zielBeschriftung={freiZiel && zielName('Frei', zahl(k.frei), freiNotiz)}
        />
        <Kennzahl
          titel="Stellen in Betrieb"
          wert={personenZahl(k.inBetrieb)}
          groesse="klein"
          notiz={`von ${personenZahl(k.stellen)}`}
        />
        <Kennzahl
          titel="Voll/überbelegt"
          wort={WORT['Voll/überbelegt']}
          wert={personenZahl(k.voll)}
          groesse="klein"
          ton={k.voll > 0 ? 'alarm' : 'neutral'}
          ziel={vollZiel}
          zielBeschriftung={
            vollZiel && zielName('Voll/überbelegt', personenZahl(k.voll), undefined)
          }
        />
        {k.namentlich !== undefined && (
          <Kennzahl
            titel="Davon namentlich"
            wort={WORT['Davon namentlich']}
            wert={personenZahl(k.namentlich)}
            groesse="klein"
          />
        )}
      </Kennzahlenband>
    </div>
  );
}
