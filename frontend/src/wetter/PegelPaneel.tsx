/**
 * Paneel „Pegel" der Modulseite „Wetter & Pegel".
 *
 * Eine LISTE, keine Tabelle: 1 bis 5 Stationen, gelesen statt verglichen. Die Werte kommen aus
 * {@link pegelZeile}, damit Dashboard, Überblick und diese Seite dieselben Schwellen lesen.
 * Der Verlauf ist eine eigene Abfrage; fällt nur sie aus, bleiben die Werte stehen.
 *
 * Je Pegel links der Block (Name, Wasserstand, Trend, Stand, Prognose) in fester Breite, rechts
 * die Verlaufskurve über die restliche Breite; reicht der Platz nicht, steht die Kurve darunter
 * (LLH-2421, W2; `frontend/AGENTS.md`, „Wetter & Pegel“).
 *
 * Ohne festgelegten Pegel steht statt des Paneels {@link PegelLeerzeile} (LLH-1117).
 */
import { Kette } from '../components/instrument/kette';
import { useRuhigeGestalt } from '../einsatz/neuerRahmen';
import type { PegelAnzeige, PegelVerlauf } from '../api/types';
import type { AnzeigeKonventionen } from '../anzeige/format';
import {
  Augenbraue,
  Paneel,
  PaneelLink,
  PaneelZustand,
  Stapel,
  Textstufe,
  schriftStil,
  useRollen,
  type PaneelDatenzustand,
} from '../components/instrument';
import { KEIN_PEGEL, VERALTET, pegelZeile, prognoseOffen } from '../pegel/pegelKennzahl';
import Verlaufslinie from './Verlaufslinie';
import { innenkante, stattKante } from '../theme/randkante';

/** Breite des Blocks links und die Breite, unter der die Kurve in eine eigene Zeile umbricht. */
const BLOCK_BREITE = 240;
const KURVE_MINDESTENS = 320;
const VERLAUF_FEHLT = 'Verlauf nicht abrufbar';
const KEIN_VERLAUF = 'noch kein Verlauf';
/** Wortlaut des Leerzustands — bewusst NICHT „Pegel festlegen": so heißt der Nebenweg im
    Seitenkopf, zwei gleichnamige Ziele wären für Vorlesende nicht zu unterscheiden. */
const ZU_DEN_EINSTELLUNGEN = 'Zu Einstellungen › Pegel';

/**
 * Der Pegel als EINE Zeile, wenn am Einsatz kein Pegel festgelegt ist (LLH-1117;
 * `frontend/AGENTS.md`, „Wetter & Pegel (LLH-2421)“): nur der Kopf eines Paneels, „kein Pegel
 * festgelegt" als Meta, der Weg zu Einstellungen › Pegel als Aktion. Ein Pegel ist nur in einer
 * Hochwasserlage die führende Größe; sonst steht er zuletzt und klein.
 */
export function PegelLeerzeile({ onEinstellungen }: { onEinstellungen: () => void }) {
  return (
    <Paneel
      titel="Pegel"
      meta={KEIN_PEGEL}
      aktion={<PaneelLink label={ZU_DEN_EINSTELLUNGEN} onKlick={onEinstellungen} />}
    />
  );
}

interface PegelPaneelProps {
  zustand: PaneelDatenzustand;
  pegel: readonly PegelAnzeige[];
  /** `undefined` solange geladen wird, `null` bei Fehler der Verlaufsabfrage. */
  verlauf: readonly PegelVerlauf[] | null | undefined;
  jetzt: number;
  konv: AnzeigeKonventionen;
  onEinstellungen: () => void;
  onNeuladen: () => void;
}

export default function PegelPaneel({
  zustand,
  pegel,
  verlauf,
  jetzt,
  konv,
  onEinstellungen,
  onNeuladen,
}: PegelPaneelProps) {
  const { token, rollen } = useRollen();
  const isRuhig = useRuhigeGestalt();
  return (
    <Paneel
      titel="Pegel"
      meta={zustand === 'daten' ? `${pegel.length} maßgeblich · 24 h` : undefined}
    >
      <PaneelZustand
        zustand={zustand}
        titel="Pegel"
        leerText={KEIN_PEGEL}
        leerAktion={ZU_DEN_EINSTELLUNGEN}
        onLeerAktion={onEinstellungen}
        onNeuladen={onNeuladen}
      >
        <ul aria-label="Maßgebliche Pegel" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {pegel.map((p) => {
            const z = pegelZeile(p, jetzt, konv);
            const eintrag = verlauf?.find((v) => v.pegel_id === p.id);
            const reihe = eintrag?.punkte ?? [];
            const prognoseCm =
              p.prognose && prognoseOffen(p.prognose, jetzt) ? p.prognose.hoechststand_cm : null;
            return (
              <li
                key={p.id}
                data-lfh="pegel-zeile"
                data-fall={z.fall}
                data-ton={z.ton}
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: token.marginSM,
                  alignItems: 'center',
                  paddingBlock: token.paddingSM,
                  paddingInline: token.padding,
                  borderBlockEnd: `1px solid ${rollen.flaeche3}`,
                  // Zweiter Kanal zum Wort „veraltet"/„Stand unbekannt": die Kante in der Rollenfarbe.
                  boxShadow: z.ton === 'achtung' ? innenkante(rollen.achtung) : undefined,
                }}
              >
                <div style={{ flex: `0 1 ${BLOCK_BREITE}px`, minWidth: 0 }}>
                  {isRuhig ? (
                    <h3 style={{ ...schriftStil('text'), margin: 0 }}>
                      {[z.name, z.gewaesser].filter(Boolean).join(', ')}
                    </h3>
                  ) : (
                    <Augenbraue als="h3">
                      {z.name}
                      {z.gewaesser ? ` · ${z.gewaesser}` : ''}
                    </Augenbraue>
                  )}
                  <Stapel richtung="zeile" abstand="xs" ausrichten="baseline">
                    <span
                      {...stattKante(z.fall === 'ausfall' && z.ton === 'achtung' && 'achtung')}
                      style={{
                        ...schriftStil(isRuhig ? 'seitentitel' : 'datenwert'),
                        color: rollen.text,
                      }}
                    >
                      {z.wert}
                    </span>
                    {z.einheit && <Textstufe ton="gedaempft">{z.einheit}</Textstufe>}
                  </Stapel>
                  <Textstufe als="div" stufe="textKlein" ton="text2">
                    <Kette>
                      {[z.trend, z.stand].filter(Boolean).join(' · ')}
                      {z.veraltet && (
                        <span style={{ color: rollen.achtungText, fontWeight: 600 }}>
                          {' · '}
                          <span {...stattKante('achtung')}>{VERALTET}</span>
                        </span>
                      )}
                    </Kette>
                  </Textstufe>
                  {z.prognose && (
                    <Textstufe als="div" stufe="textKlein" ton="text2">
                      {z.prognose}
                    </Textstufe>
                  )}
                </div>
                <div style={{ flex: `1 1 ${KURVE_MINDESTENS}px`, minWidth: 0 }}>
                  {z.fall === 'ausfall' ? null : verlauf === null ? (
                    <Textstufe stufe="textKlein" ton="gedaempft">
                      {VERLAUF_FEHLT}
                    </Textstufe>
                  ) : verlauf === undefined ? null : reihe.length === 0 ? (
                    <Textstufe stufe="textKlein" ton="gedaempft">
                      {KEIN_VERLAUF}
                    </Textstufe>
                  ) : (
                    <Verlaufslinie
                      punkte={reihe}
                      richtung={z.richtung}
                      prognoseCm={prognoseCm}
                      kennwerte={eintrag}
                      konv={konv}
                    />
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </PaneelZustand>
    </Paneel>
  );
}
