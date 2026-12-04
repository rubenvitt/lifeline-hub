import { Input, theme } from 'antd';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { ZeitpunktEingabe } from '../anzeige/ZeitpunktEingabe';
import { serverJetzt } from '../offline/serveruhr';
import { alsBackendZeit, alsZeitpunkt } from '../anzeige/zeitEingabe';
import { parseKoordinate } from './koordinate';
import { Feld } from '../components/instrument';

dayjs.extend(utc);

/**
 * Die zwei Lagedaten-Felder einer Person in der Erfassungsmaske (die Detailseite schreibt
 * Koordinate und „vermisst seit“ feldweise, `personen/Personendaten.tsx`, LLH-1103):
 *
 *  · **Koordinate** — EIN Textfeld `52.2691/9.1342`, geprüft über `personen/koordinate.ts`.
 *    Leer ist gültig. Zerlegt wird vom Aufrufer: die Maske schickt eine leere Koordinate nicht.
 *  · **„vermisst seit"** — das Formular hält den WIRE-String (UTC ohne Zone), das Feld zeigt und
 *    liest die Anzeigezone (`ZeitpunktEingabe`, LFH-692). Höchstens fünf Minuten Vorlauf wie im
 *    Backend (sonst 400).
 */

/** Wie das Backend: höchstens fünf Minuten Vorlauf (vorgehende Geräteuhr). */
const ZUKUNFT_TOLERANZ_MS = 5 * 60_000;

export function KoordinateFeld() {
  const { token } = theme.useToken();
  return (
    <Feld
      label="Koordinate"
      name="koordinate"
      rules={[
        {
          validator: (_, wert?: string) => {
            if (!wert || wert.trim() === '') return Promise.resolve();
            const k = parseKoordinate(wert);
            return k.ok ? Promise.resolve() : Promise.reject(new Error(k.grund));
          },
        },
      ]}
    >
      <Input placeholder="52.2691/9.1342" style={{ fontFamily: token.fontFamilyCode }} />
    </Feld>
  );
}

/** `platzhalter` zeigt den wirksamen Wert eines leeren Felds (LFH-1078: zeigen statt erklären). */
export function VermisstSeitFeld({ platzhalter }: { platzhalter?: string }) {
  return (
    <Feld
      label="vermisst seit"
      name="vermisst_seit"
      getValueProps={(wert?: string) => ({ value: alsZeitpunkt(wert) ?? null })}
      normalize={(d?: dayjs.Dayjs | null) => (d ? alsBackendZeit(d) : undefined)}
      rules={[
        {
          validator: (_, wert?: string) =>
            // An der Serveruhr gemessen wie „Jetzt“ (LFH-895).
            wert && dayjs.utc(wert).valueOf() > serverJetzt().valueOf() + ZUKUNFT_TOLERANZ_MS
              ? Promise.reject(new Error('Liegt in der Zukunft'))
              : Promise.resolve(),
        },
      ]}
    >
      {/* Die Sperre oben nennt die Zukunft; das Feld nennt sie nicht noch einmal (LLH-2426). */}
      <ZeitpunktEingabe
        art="ereignis"
        ohneZukunftHinweis
        placeholder={platzhalter}
        style={{ width: '100%' }}
      />
    </Feld>
  );
}
