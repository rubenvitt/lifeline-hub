import { Button } from 'antd';
import { useState, type CSSProperties } from 'react';
import type { ChatKanal } from '../api/types';
import { Liste, ListenEintrag } from '../components/Liste';
import { SeitenAnfang } from '../components/SeitenAnfang';
import { IconSprechblaseRund } from '../icons';
import { Paneel, PaneelZustand, monoStil, useRollen } from '../components/instrument';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import KanalAnlegenDialog from './KanalAnlegenDialog';
import type { Speicherung } from '../components/Erfassung';
import { randkante, wahlGrund } from '../theme/randkante';

interface Props {
  kanaele: ChatKanal[];
  aktiverKanalId: number | null;
  onWechsel: (kanalId: number) => void;
  darfSchreiben: boolean;
  /** Warum nicht geschrieben werden darf; steht an der gesperrten Startfläche (LLH-2640). */
  rechteGrund?: string | null;
  /** Lehnt bei Ablehnung ab (`mutateAsync`); dann bleibt der Dialog mit den Eingaben offen. */
  onKanalAnlegen: (name: string, beschreibung?: string) => Promise<unknown>;
  /** Die Anlege-Mutation; ihr Grund steht im Dialog (`KanalAnlegenDialog`, LFH-1077). */
  kanalSpeicherung?: Speicherung;
  /** Die Liste lädt noch: über die Menge wird nichts behauptet (LLH-2376). */
  ladend?: boolean;
  /** Ohne Stand gescheitert oder ohne Netz angehalten (LLH-2376): Fehler statt „Noch keine“. */
  fehler?: boolean;
  /** „Erneut abrufen“ im Fehlerzustand. */
  onNeuladen?: () => void;
}

/** Visuell verborgen, für Vorleser da (dieselbe Clip-Bauform wie `instrument/Status.tsx`). */
const NUR_VORLESER: CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: 'hidden',
  clip: 'rect(0, 0, 0, 0)',
  whiteSpace: 'nowrap',
  border: 0,
};

/** Ungelesene Kanäle zuerst, innerhalb beider Gruppen die jüngste Aktivität zuerst. */
export function sortiereKanaele(kanaele: ChatKanal[]): ChatKanal[] {
  return [...kanaele].sort((a, b) => {
    const ungelesen = Number(b.ungelesen_anzahl > 0) - Number(a.ungelesen_anzahl > 0);
    if (ungelesen !== 0) return ungelesen;
    return (b.letzte_nachricht_at ?? b.erstellt_at).localeCompare(
      a.letzte_nachricht_at ?? a.erstellt_at,
    );
  });
}

/**
 * Kanalliste des Chats: ein `Paneel` mit Zähler im Kopf und der Anlage als Kopfaktion (sie
 * öffnet einen Dialog, sendet nichts ab).
 *
 * Die aktive Zeile trägt die 2-px-Marke in `bedien` und `aria-current`; Ungelesenes steht als
 * Zahl UND Wort („2 ungelesen" für Vorleser), nicht bloß als Farbpunkt (WCAG 1.4.1).
 * Die Anlage läuft über `KanalAnlegenDialog`, denselben Dialog wie unter `md`. Ohne Kanal steht
 * sie als Kachel der Startfläche statt im Kopf: EIN Weg, kein Satz, der auf den Kopf zeigt
 * (LFH-1078, LLH-2640).
 */
export default function KanalListe({
  kanaele,
  aktiverKanalId,
  onWechsel,
  darfSchreiben,
  rechteGrund = null,
  onKanalAnlegen,
  kanalSpeicherung,
  ladend = false,
  fehler = false,
  onNeuladen = () => {},
}: Props) {
  const [offen, setOffen] = useState(false);
  const { token, rollen } = useRollen();
  const { zeitKurz } = useAnzeigeKonventionen();
  const leer = kanaele.length === 0;
  // Laden und Fehler behaupten nichts über die Menge (LLH-2376): ohne Stand weder „0“ noch
  // „Noch keine Kanäle“. Mit Stand bleiben die Kanäle stehen.
  const zustand = leer && (ladend || fehler) ? (fehler ? 'fehler' : 'laden') : null;

  return (
    <Paneel
      titel="Kanäle"
      // Leer keine Null: die Startfläche sagt, dass es keinen Kanal gibt (LLH-2640).
      meta={zustand || leer ? undefined : kanaele.length}
      aktion={
        darfSchreiben && !leer ? (
          <Button onClick={() => setOffen(true)}>Kanal anlegen</Button>
        ) : null
      }
    >
      {zustand ? (
        <PaneelZustand
          zustand={zustand}
          titel="Kanäle"
          leerText="Noch keine Kanäle"
          onNeuladen={onNeuladen}
        >
          {null}
        </PaneelZustand>
      ) : leer ? (
        // Startfläche (LLH-2640, Variante A): der eine Weg, gesperrt mit Grund ohne Schreibrecht.
        <SeitenAnfang
          titel="Noch keine Kanäle"
          gesperrt={darfSchreiben ? null : rechteGrund}
          einstiege={[
            {
              label: 'Ersten Kanal anlegen',
              icon: IconSprechblaseRund,
              onClick: () => setOffen(true),
            },
          ]}
        />
      ) : (
        <Liste<ChatKanal>
          size="small"
          dataSource={sortiereKanaele(kanaele)}
          renderItem={(k) => {
            const aktiv = k.id === aktiverKanalId;
            return (
              <ListenEintrag
                onClick={() => onWechsel(k.id)}
                // Am Element mit `role="button"`, nicht an der inneren Zeile.
                aria-current={aktiv ? 'true' : undefined}
                // Handgebautes Bedienziel: Boden plus Polsterung.
                style={{
                  cursor: 'pointer',
                  minHeight: token.controlHeight,
                  padding: `${token.paddingXS}px ${token.padding}px`,
                  borderInlineStart: randkante(aktiv ? rollen.bedien : 'transparent', 2),
                  background: aktiv ? wahlGrund(rollen.flaeche3) : undefined,
                  fontWeight: aktiv ? 600 : 400,
                }}
              >
                <div
                  data-lfh="kanal-zeile"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: token.marginXS,
                    width: '100%',
                    minWidth: 0,
                  }}
                >
                  <span
                    style={{
                      minWidth: 0,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      color: aktiv ? rollen.text : rollen.text2,
                    }}
                  >
                    {k.name}
                  </span>
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: token.marginXS,
                      flex: '0 0 auto',
                    }}
                  >
                    {k.ungelesen_anzahl > 0 && (
                      <span
                        data-lfh="kanal-ungelesen"
                        // `bedienText`, nicht `bedien`: die aktive Zeile trägt `flaeche3`, darauf
                        // hielt `bedien` am Tag nur 6,71 : 1 (LFH-879, Boden 7 : 1).
                        style={{ ...monoStil('monoFein', 500), color: rollen.bedienText }}
                      >
                        {k.ungelesen_anzahl}
                        <span style={NUR_VORLESER}> ungelesen</span>
                      </span>
                    )}
                    {k.letzte_nachricht_at && (
                      <span
                        title="Letzte Nachricht"
                        style={{ ...monoStil('monoFein'), color: rollen.schwach }}
                      >
                        {zeitKurz(k.letzte_nachricht_at)}
                      </span>
                    )}
                  </span>
                </div>
              </ListenEintrag>
            );
          }}
        />
      )}
      <KanalAnlegenDialog
        offen={offen}
        onSchliessen={() => setOffen(false)}
        onKanalAnlegen={onKanalAnlegen}
        speicherung={kanalSpeicherung}
      />
    </Paneel>
  );
}
