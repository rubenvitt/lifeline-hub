import { useState } from 'react';
import { Button, Collapse, Space, Typography, theme } from 'antd';
import { ZeilenFehler } from '../components/SpeicherHinweis';
import { KennungsLink } from '../components/kennungsLink';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import type { ZeilenGrund } from '../components/useZeilenFehler';
import { monoStil } from '../components/instrument/rollenwerte';

/** Ein beendeter Eintrag des Blocks: Kennung, Zusatz (Funktion o. ä.) und Ende. */
export interface BeendeterEintrag {
  id: number;
  /** React-Schlüssel, wenn ein Block mehrere Arten führt und `id` doppelt vorkommen kann. */
  schluessel?: string;
  name: string;
  zusatz?: string | null;
  /** Zeitpunkt des Endes (Server, UTC). */
  beendetAt?: string | null;
  /**
   * Ende der Rücknahmefrist (Server, UTC), solange die angemeldete Person dieses Ende selbst
   * zurücknehmen kann (LLH-2325, `useEigeneRuecknahme`); sonst fehlt es.
   */
  ruecknahmeBis?: string | null;
}

export interface EntlassenBlockProps {
  /** Wort des Blocks, die Zahl hängt der Block an („Entlassen (2)“). */
  titel: string;
  /** Verb im Ende-Vermerk („entlassen“, „aufgelöst“). */
  endeWort: string;
  eintraege: readonly BeendeterEintrag[];
  /**
   * Rückweg je Eintrag (Spec `kraefte-entlassung`, „Erneut disponieren“). Fehlt für Einheiten:
   * eine aufgelöste Einheit wird nicht reaktiviert (design.md D5).
   */
  aktion?: {
    etikett: string;
    onKlick: (id: number) => void;
    laeuft: (id: number) => boolean;
  };
  /**
   * Ansicht eines Eintrags: macht den Namen zum Link (LLH-1060 D8, Personenansicht; LLH-1266,
   * lesende Ansicht einer aufgelösten Einheit). Fehlt es, steht der Name als Text.
   */
  ziel?: (id: number) => string;
  /**
   * „Rückgängig“ an einem Eintrag mit `ruecknahmeBis` (LLH-2325): ersetzt dort die `aktion`, bis
   * die Frist um ist. Die Rücknahme stellt den Zustand vor dem Ende her, „Erneut disponieren“
   * beginnt neu; solange die Rücknahme geht, steht nur sie da.
   */
  ruecknahme?: {
    onKlick: (id: number) => void;
    laeuft: (id: number) => boolean;
  };
  /** Grund einer Ablehnung am Eintrag (`useZeilenFehler`). */
  fehler?: (id: number) => ZeilenGrund | null;
  /** Aufgeklappt erzwingen, etwa im Druck: ein eingeklappter Block fehlte auf dem Blatt. */
  aufgeklappt?: boolean;
}

/**
 * Beendete Kräfte unter einer Liste (LLH-1079, design.md D6/D8): eingeklappt, damit die aktive
 * Lage oben bleibt, und nur, wenn es etwas zu zeigen gibt. Die Zahlen der Liste darüber zählen
 * die Einträge hier nicht mit; der Server liefert sie getrennt (`?entlassene=1`,
 * `?aufgeloeste=1`).
 */
export default function EntlassenBlock({
  titel,
  endeWort,
  eintraege,
  aktion,
  ruecknahme,
  ziel,
  fehler,
  aufgeklappt,
}: EntlassenBlockProps) {
  const { zeitKurz } = useAnzeigeKonventionen();
  const { token } = theme.useToken();
  // Kommt ein Eintrag mit Rückweg dazu, klappt der Block auf (LLH-2325): der Rückweg liegt sonst
  // hinter einem Klick, den nach dem Entlassen niemand sucht. Zuklappen bleibt möglich.
  const zuruecknehmbar = ruecknahme
    ? eintraege.filter((e) => e.ruecknahmeBis).map((e) => e.schluessel ?? String(e.id))
    : [];
  const [offen, setOffen] = useState(zuruecknehmbar.length > 0);
  const [bekannt, setBekannt] = useState<readonly string[]>(zuruecknehmbar);
  if (zuruecknehmbar.join() !== bekannt.join()) {
    setBekannt(zuruecknehmbar);
    if (zuruecknehmbar.some((k) => !bekannt.includes(k))) setOffen(true);
  }
  if (eintraege.length === 0) return null;
  const sortiert = [...eintraege].sort((a, b) =>
    (b.beendetAt ?? '').localeCompare(a.beendetAt ?? ''),
  );
  return (
    <Collapse
      ghost
      data-lfh="entlassen-block"
      style={{ marginTop: token.margin }}
      activeKey={aufgeklappt || offen ? ['entlassen'] : []}
      onChange={(keys) => setOffen(keys.length > 0)}
      items={[
        {
          key: 'entlassen',
          label: `${titel} (${eintraege.length})`,
          children: (
            <ul
              aria-label={titel}
              style={{
                listStyle: 'none',
                margin: 0,
                padding: 0,
                display: 'grid',
                gap: token.marginSM,
              }}
            >
              {sortiert.map((e) => (
                <li key={e.schluessel ?? e.id}>
                  <Space wrap size="middle">
                    <span>
                      {ziel ? <KennungsLink to={ziel(e.id)}>{e.name}</KennungsLink> : e.name}
                      {e.zusatz ? (
                        <Typography.Text type="secondary"> · {e.zusatz}</Typography.Text>
                      ) : null}
                    </span>
                    {e.beendetAt ? (
                      <Typography.Text type="secondary">
                        {endeWort} {zeitKurz(e.beendetAt)}
                      </Typography.Text>
                    ) : null}
                    {ruecknahme && e.ruecknahmeBis ? (
                      <Space size="small">
                        <Button
                          aria-label={`Rückgängig: ${e.name}`}
                          loading={ruecknahme.laeuft(e.id)}
                          onClick={() => ruecknahme.onKlick(e.id)}
                        >
                          Rückgängig
                        </Button>
                        <Typography.Text type="secondary">
                          bis <span style={monoStil('mono')}>{zeitKurz(e.ruecknahmeBis)}</span>
                        </Typography.Text>
                      </Space>
                    ) : aktion ? (
                      <Button
                        aria-label={`${aktion.etikett}: ${e.name}`}
                        loading={aktion.laeuft(e.id)}
                        onClick={() => aktion.onKlick(e.id)}
                      >
                        {aktion.etikett}
                      </Button>
                    ) : null}
                  </Space>
                  <EintragError grund={fehler?.(e.id) ?? null} />
                </li>
              ))}
            </ul>
          ),
        },
      ]}
    />
  );
}

function EintragError({ grund }: { grund: ZeilenGrund | null }) {
  if (!grund) return null;
  return (
    <div>
      <ZeilenFehler fehler={grund.fehler} fallback={grund.fallback} />
    </div>
  );
}
