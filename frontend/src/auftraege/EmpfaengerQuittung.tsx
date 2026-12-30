import { Kette, useTrenner } from '../components/instrument/kette';
import { Button, Flex, Popconfirm, Space, Typography, theme } from 'antd';
import { useMemo } from 'react';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { Status, Textstufe, schriftStil, useRollen } from '../components/instrument';
import { ZeilenFehler } from '../components/SpeicherHinweis';
import type { ZeilenGrund } from '../components/useZeilenFehler';
import { KennungsLink } from '../components/kennungsLink';

/**
 * Quittungsstand und Quittieren je Empfänger, geteilt von Einzelauftrag und Einsatzbefehl (Spec
 * `auftraege-befehle`, „Karte eines Befehls“ und „Einsatzbefehl im Detail“; LLH-1173 design.md
 * D7). Die Zeilen sind neutral (`id`, Name, Zeitpunkt der Quittung), damit beide Datenquellen
 * denselben Baustein füllen statt ihn zu kopieren.
 *
 * Der Unterschied liegt in `rueckfrage`: Der Auftrag hat keinen Rückweg und fragt deshalb vor dem
 * Quittieren; der Befehl hat einen (`…/zuruecknehmen`) und quittiert mit einem Klick, der
 * Rückgängig-Hinweis kommt vom Aufrufer (LFH-343, `frontend/AGENTS.md`, „Rückwege und Fehler“).
 *
 * Den Zeilenstand aus der Helfer-App (LLH-2154: angenommen, abgelehnt, erledigt) trägt der Chip
 * mit Uhrzeit; Grund und Rückmeldung stehen darunter. Abgelehnte stehen vorn, damit die Grenze der
 * Chips sie nie verdeckt: sie verlangen von der Leitung eine neue Vergabe.
 */

const { Text } = Typography;

/** Höchstzahl quittierter Empfänger-Chips; der Rest steht als „+n ✓". */
const QUITTIERT_CHIP_GRENZE = 3;

/** Zählzeile „n Empfänger · q/n quittiert“, die Listenkarten und Empfängerblöcke teilen. */
export function Quittungsstand({ anzahl, quittiert }: { anzahl: number; quittiert: number }) {
  const { rollen } = useRollen();
  return (
    <Text
      type="secondary"
      style={{ ...schriftStil('meta'), color: rollen.gedaempft, whiteSpace: 'nowrap' }}
    >
      <Kette>
        {anzahl} Empfänger · {quittiert}/{anzahl} quittiert
      </Kette>
    </Text>
  );
}

export interface QuittungsZeile {
  id: number;
  /** Angezeigter Name (beim Auftrag mit Besetzung). */
  name: string;
  /** Zusatz hinter dem Namen („· an 2 Helfer-Apps gesendet“), nicht Teil des Links. */
  zusatz?: string | null;
  /**
   * Ansicht des Empfängers (Einheit, Abschnitt, Fahrzeug, Einsatzkraft): Der Name ist dann ein
   * Rückverweis (LLH-2275, `frontend/AGENTS.md`, „Eine Verknüpfung steht an beiden Enden“).
   * Ohne (Funktion, extern, gesperrtes Modul) bleibt er Text.
   */
  pfad?: string | null;
  /** Name im zugänglichen Namen des Knopfs: „Empfang für <ariaName> quittieren“. */
  ariaName: string;
  quittiertAt?: string | null;
  /** Zeilenstand aus der Helfer-App (LLH-2154); ohne: nur die Quittung. */
  angenommenAt?: string | null;
  abgelehntAt?: string | null;
  ablehnungsgrund?: string | null;
  erledigtAt?: string | null;
  rueckmeldung?: string | null;
}

type Zeilenstand =
  | { wort: 'abgelehnt'; at: string; text?: string | null }
  | { wort: 'erledigt'; at: string; text?: string | null }
  | { wort: 'angenommen'; at: string; text?: undefined };

/** Der weiteste Schritt der Zeile; abgelehnt und erledigt schließen sich aus. */
function zeilenstand(e: QuittungsZeile): Zeilenstand | null {
  if (e.abgelehntAt) return { wort: 'abgelehnt', at: e.abgelehntAt, text: e.ablehnungsgrund };
  if (e.erledigtAt) return { wort: 'erledigt', at: e.erledigtAt, text: e.rueckmeldung };
  if (e.angenommenAt) return { wort: 'angenommen', at: e.angenommenAt };
  return null;
}

export interface EmpfaengerQuittungProps {
  zeilen: readonly QuittungsZeile[];
  /** Knöpfe überhaupt zeigen (Schreibrecht, Handler, Zustand des Objekts). */
  canQuittieren: boolean;
  /** Welche Zeilen quittierbar sind; ohne: alle (ein Abschnittsgerät nur seine). */
  canQuittierenFor?: (id: number) => boolean;
  /** Eine Quittung läuft: alle Knöpfe isLocked, `pendingId` zeigt den ladenden. */
  isLocked?: boolean;
  pendingId?: number | null;
  onQuittieren?: (id: number) => void;
  /** Mit Rückfrage nur, wo es keinen Rückweg gibt (LFH-343). */
  rueckfrage?: { title: string; okText: string };
  /** Vorsatz der Zeile mit offenen Empfängern. */
  offenLabel?: string;
  /** Grund der zuletzt abgelehnten Quittung; steht unter den Empfängern. */
  error?: ZeilenGrund | null;
  /** Zählstand vom Server (Auftrag); ohne: aus den Zeilen gezählt. */
  stand?: { anzahl: number; quittiert: number };
}

/** Name samt Zusatz, wie Chip und Text ihn tragen. */
function mitZusatz(e: QuittungsZeile, trenner: string): string {
  return e.zusatz ? `${e.name}${trenner}${e.zusatz}` : e.name;
}

/** Quittungsstand, quittierte Chips und die Zeile „Quittung offen:“ mit ihren Knöpfen. */
export default function EmpfaengerQuittung({
  zeilen,
  canQuittieren,
  canQuittierenFor,
  isLocked = false,
  pendingId = null,
  onQuittieren,
  rueckfrage,
  offenLabel = 'Quittung offen:',
  error,
  stand,
}: EmpfaengerQuittungProps) {
  const { token } = theme.useToken();
  const trenner = useTrenner();
  const { uhrzeit } = useAnzeigeKonventionen();
  // Der Statuschip zeigt nur QUITTIERTE Empfänger; offene stehen in der Zeile „Quittung offen:".
  // Die Zeile hängt NICHT am Schreibrecht, nur ihr Knopf — sonst verlöre ein Beobachter den Namen
  // des offenen Empfängers.
  // Ein optimistischer Cache kann das Ziel schon als quittiert markieren. Solange der Request
  // läuft, bleibt es trotzdem als ladender Aktionsknopf sichtbar; andere Quittierungen sind
  // serialisiert und damit isLocked.
  const ziel = isLocked ? pendingId : null;
  const [quittierte, offene] = useMemo(
    () => [
      zeilen
        .filter((e) => e.quittiertAt && e.id !== ziel)
        .sort((x, y) => Number(!!y.abgelehntAt) - Number(!!x.abgelehntAt)),
      zeilen.filter((e) => !e.quittiertAt || e.id === ziel),
    ],
    [zeilen, ziel],
  );
  // Die Anzeigegrenze schneidet nur QUITTIERTE Chips: Quittiertes ist Lesestoff, Offenes ist
  // Arbeit und steht immer da. Schnitte sie die ganze Liste, verlöre ein offener Empfänger seinen
  // Knopf.
  const sichtbareQuittierte = quittierte.slice(0, QUITTIERT_CHIP_GRENZE);
  const texte = quittierte.flatMap((e) => {
    const st = zeilenstand(e);
    return st?.text ? [{ id: e.id, name: e.ariaName, st }] : [];
  });
  const restQuittierte = quittierte.length - sichtbareQuittierte.length;
  const quittiere = (id: number) => {
    if (!isLocked) onQuittieren?.(id);
  };

  return (
    <>
      <Flex align="center" gap={token.marginSM} wrap style={{ marginBottom: token.marginSM }}>
        <Quittungsstand
          anzahl={stand?.anzahl ?? zeilen.length}
          quittiert={stand?.quittiert ?? zeilen.filter((e) => e.quittiertAt).length}
        />
        <Space size={token.marginXS} wrap>
          {sichtbareQuittierte.map((e) => {
            const st = zeilenstand(e);
            const chip = !st ? (
              <Status groesse="klein" key={e.id} ton="normal" wort={`${mitZusatz(e, trenner)} ✓`} />
            ) : (
              <Status
                groesse="klein"
                key={e.id}
                ton={st.wort === 'abgelehnt' ? 'achtung' : 'normal'}
                wort={`${mitZusatz(e, trenner)}${trenner}${st.wort} ${uhrzeit(st.at)}${st.wort === 'erledigt' ? ' ✓' : ''}`}
              />
            );
            // Der ganze Chip führt auf den Empfänger, wie der Bezug am Schaden (`schadenHelfer`).
            return e.pfad ? (
              <KennungsLink key={e.id} to={e.pfad}>
                {chip}
              </KennungsLink>
            ) : (
              chip
            );
          })}
          {/* „+n" zählt nur verborgene QUITTIERTE — das ✓ sagt es ohne Farbe (WCAG 1.4.1). */}
          {restQuittierte > 0 && (
            <Textstufe stufe="textKlein" ton="gedaempft">
              +{restQuittierte} ✓
            </Textstufe>
          )}
        </Space>
      </Flex>

      {texte.length > 0 && (
        <Space orientation="vertical" size={0} style={{ marginBottom: token.marginSM }}>
          {texte.map(({ id, name, st }) => (
            <Textstufe key={id} stufe="textKlein">
              {`${name} ${st.wort}: ${st.text}`}
            </Textstufe>
          ))}
        </Space>
      )}

      {/* Quittungs-Aktionen in EIGENER Zeile, nicht als antippbarer Chip: derselbe Chip trägt auch den
         reinen Statuszustand, die Bedienbarkeit hinge sonst allein an der Farbe. Wer für WEN
         quittiert, steht im zugänglichen Namen. */}
      {offene.length > 0 && (
        <Flex align="center" gap={token.marginSM} wrap style={{ marginBottom: token.marginSM }}>
          <Text type="secondary" style={{ ...schriftStil('textKlein'), whiteSpace: 'nowrap' }}>
            {offenLabel}
          </Text>
          {offene.map((e) => {
            const knopf = (
              <Button
                aria-label={`Empfang für ${e.ariaName} quittieren`}
                loading={isLocked && pendingId === e.id}
                disabled={isLocked}
                onClick={rueckfrage ? undefined : () => quittiere(e.id)}
              >
                Quittieren
              </Button>
            );
            return (
              <Space key={e.id} size={token.marginXS}>
                {/* Link und Knopf stehen nebeneinander, nie ineinander (LLH-1426). */}
                <Textstufe>
                  {e.pfad ? <KennungsLink to={e.pfad}>{e.name}</KennungsLink> : e.name}
                  {e.zusatz && ` · ${e.zusatz}`}
                </Textstufe>
                {canQuittieren &&
                  (canQuittierenFor?.(e.id) ?? true) &&
                  (rueckfrage ? (
                    <Popconfirm
                      title={rueckfrage.title}
                      okText={rueckfrage.okText}
                      cancelText="Abbrechen"
                      disabled={isLocked}
                      onConfirm={() => quittiere(e.id)}
                    >
                      {knopf}
                    </Popconfirm>
                  ) : (
                    knopf
                  ))}
              </Space>
            );
          })}
        </Flex>
      )}
      {/* Grund einer abgelehnten Quittung unter den Empfängern (LFH-1077, `frontend/AGENTS.md`,
         „Rückwege und Fehler“). Außerhalb der Zeile, weil sie fehlt, sobald alle quittiert sind:
         gerade „bereits quittiert“ bliebe sonst ungesagt. */}
      {error && (
        <div style={{ marginBottom: token.marginSM }}>
          <ZeilenFehler fehler={error.fehler} fallback={error.fallback} />
        </div>
      )}
    </>
  );
}
