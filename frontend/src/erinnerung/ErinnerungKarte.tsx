import { IconUhr } from '../icons';
import { Button, Flex, Space, Typography } from 'antd';
import type { ReactNode } from 'react';
import { useParams } from 'react-router';
import type { Erinnerung } from '../api/types';
import {
  auftraegePfad,
  etbPfad,
  meldungenPfad,
  parseRouteId,
  abloesungPfad,
} from '../routing/deeplinks';
import { ERINNERUNG_HANDLUNG, ERINNERUNG_STATUS, StatusBadge } from '../kommunikation';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import KommKarte from '../kommunikation/KommKarte';
import { Status, Textstufe, schriftStil, useRollen } from '../components/instrument';
import { useMinutenTakt } from '../components/useMinutenTakt';
import { ERINNERUNG_FAELLIG, istFaellig } from './erinnerungZustand';
import ZeitAnzeige from '../anzeige/ZeitAnzeige';
import { mitBesetzung } from '../fuehrung/funktionsOptionenKern';
import { KennungsLink } from '../components/kennungsLink';
import { ZeilenFehler } from '../components/SpeicherHinweis';
import type { ZeilenGrund } from '../components/useZeilenFehler';

const { Text } = Typography;

/**
 * bezug_typ → Deeplink-Builder mit Objekt-Selektion + Anzeige-Wort. Ohne Treffer: kein Deeplink.
 */
const BEZUG_LINK: Record<
  string,
  { pfad: (einsatzId: number, id: number) => string; wort: string }
> = {
  auftrag: { pfad: (einsatzId, id) => auftraegePfad(einsatzId, { auftrag: id }), wort: 'Auftrag' },
  meldung: { pfad: (einsatzId, id) => meldungenPfad(einsatzId, { meldung: id }), wort: 'Meldung' },
  etb: { pfad: (einsatzId, id) => etbPfad(einsatzId, { eintrag: id }), wort: 'ETB-Eintrag' },
  // Auto-Fristen einer Ablösungsschicht: die Seite kennt keine Selektion per Query, der Link
  // führt auf die nach Fälligkeit geordnete Liste.
  abloesung: {
    pfad: (einsatzId) => abloesungPfad(einsatzId, { ansicht: 'laufend' }),
    wort: 'Ablösung',
  },
  abloesung_vorwarnung: {
    pfad: (einsatzId) => abloesungPfad(einsatzId, { ansicht: 'laufend' }),
    wort: 'Ablösung',
  },
  abloesung_planung: {
    pfad: (einsatzId) => abloesungPfad(einsatzId, { ansicht: 'laufend' }),
    wort: 'Ablösung',
  },
};

/**
 * Deeplink zum Quell-Objekt, sofern bezug_typ/-id gesetzt und Route bekannt. Der Text nennt die
 * laufende Nummer vom Server, nie die DB-`id` (LFH-1146, `frontend/AGENTS.md`, menschenlesbare
 * Kennung); ohne laufende Nummer steht nur das Wort.
 */
function BezugLink({ e, einsatzId }: { e: Erinnerung; einsatzId: string | undefined }) {
  if (!e.bezug_typ || e.bezug_id == null) return null;
  const bezug = BEZUG_LINK[e.bezug_typ];
  const nummer = e.bezug_lfd_nr != null ? ` #${e.bezug_lfd_nr}` : '';
  const text = `› ${bezug?.wort ?? e.bezug_typ}${nummer}`;
  const eid = parseRouteId(einsatzId);
  if (!bezug || eid == null) {
    // Unbekannter Bezugstyp oder fehlende/ungültige Einsatz-id → Verweistext ohne Link.
    return <span style={schriftStil('meta')}>{text}</span>;
  }
  // Verweis als Link mit ›-Zeichen, kein farbiges Etikett.
  return (
    <KennungsLink to={bezug.pfad(eid, e.bezug_id)} style={schriftStil('meta')}>
      {text}
    </KennungsLink>
  );
}

interface ErinnerungKarteProps {
  erinnerung: Erinnerung;
  /** Steuert die Abschluss-Spalten (Erledigt/Erübrigt-Zeitpunkt) in der Abgeschlossen-Ansicht. */
  ansicht?: 'offen' | 'abgeschlossen';
  darfSchreiben?: boolean;
  onErledigen?: (id: number) => void;
  /** „Erübrigt (zur Kenntnis)": schließt über den Drahtweg `…/quittieren` (Status `quittiert`). */
  onQuittieren?: (id: number) => void;
  /**
   * Auf diesem Gerät vorgemerkter Abschluss (LLH-2495, ADR-0166): die Karte bleibt offen, trägt
   * „Erledigt vorgemerkt“ bzw. „Erübrigt vorgemerkt“, und beide Knöpfe sind gesperrt, bis der
   * Abgleich ihn gesendet oder abgelehnt hat.
   */
  vorgemerkt?: 'erledigt' | 'quittiert';
  /** Grund der zuletzt abgelehnten Aktion an dieser Karte (`components/useZeilenFehler.ts`). */
  fehlerGrund?: ZeilenGrund | null;
  /**
   * Deeplink-Hervorhebung (`?erinnerung=`, LLH-1429, Spec `deeplink-hervorhebung`): die Form
   * trägt `KommKarte`, auch auf einer fälligen — sie hat keine Alarmfläche (LLH-1911).
   */
  hervorgehoben?: boolean;
}

/**
 * Erinnerungs-Karte. Eine fällige trägt „fällig“ in Achtung aus {@link ERINNERUNG_FAELLIG}, wie im
 * Überblick, ohne Kante und ohne Statusfläche: eine Erinnerung ist ein Wecker, keine Frist
 * (LLH-1911, `frontend/AGENTS.md`, „Linker Kartenrand“).
 * Erübrigt und Erledigt bleiben fachlich getrennt: der Knopf trägt die Abgrenzung in der Klammer,
 * ohne Tooltip (Entscheidung 10, LFH-959). „Quittieren" heißt in der Oberfläche nur Empfang
 * bestätigt; der Drahtwert `quittiert` bleibt.
 */
export default function ErinnerungKarte({
  erinnerung: e,
  ansicht = 'offen',
  darfSchreiben,
  onErledigen,
  onQuittieren,
  fehlerGrund,
  vorgemerkt,
  hervorgehoben = false,
}: ErinnerungKarteProps) {
  const { token, rollen } = useRollen();
  const { id: einsatzId } = useParams();
  // Zeiten in der Anzeigezone, wie im Formular dazu (LFH-692).
  const { zeitpunkt } = useAnzeigeKonventionen();
  const status = ERINNERUNG_STATUS[e.status] ?? ERINNERUNG_STATUS.offen;
  const istAbg = ansicht === 'abgeschlossen';
  // `ist_faellig` bleibt auf abgeschlossenen Erinnerungen true → Hervorhebung nur in der Offen-Ansicht.
  // Mit der Seitenuhr (LLH-2491): ohne Netz kommt kein neues Flag vom Server.
  const jetzt = useMinutenTakt();
  const faellig = istFaellig(e, jetzt) && !istAbg;

  // Beide Schritte schalten mit EINEM Klick; der Rückweg steht im Rückgängig-Toast der Seite
  // (`POST …/reminders/{eid}/reopen`).
  const aktionen: ReactNode[] =
    darfSchreiben && !istAbg
      ? [
          <Button key="q" disabled={vorgemerkt != null} onClick={() => onQuittieren?.(e.id)}>
            {ERINNERUNG_HANDLUNG.quittiert}
          </Button>,
          <Button
            key="e"
            type="primary"
            disabled={vorgemerkt != null}
            onClick={() => onErledigen?.(e.id)}
          >
            {ERINNERUNG_HANDLUNG.erledigt}
          </Button>,
        ]
      : [];

  return (
    // Die Fälligkeit führt links in Mono; fällig zeigt nur Wort und Zeile, kein Kantenzustand.
    <KommKarte
      hervorgehoben={hervorgehoben}
      data-erinnerung-id={e.id}
      zeit={e.faellig_at ? <ZeitAnzeige wert={e.faellig_at} rolle="kurz" /> : undefined}
    >
      <Flex
        justify="space-between"
        align="center"
        style={{ marginBottom: token.marginSM }}
        gap={token.marginSM}
        wrap
      >
        <Space size={token.marginSM} wrap>
          <Textstufe stufe="kartentitel">{e.titel}</Textstufe>
          {istAbg && <StatusBadge phase={status.phase} label={status.label} />}
          {faellig && (
            <Status groesse="klein" ton={ERINNERUNG_FAELLIG.ton} wort={ERINNERUNG_FAELLIG.wort} />
          )}
          {vorgemerkt && !istAbg && (
            <Status
              groesse="klein"
              ton="achtung"
              wort={vorgemerkt === 'erledigt' ? 'Erledigt vorgemerkt' : 'Erübrigt vorgemerkt'}
            />
          )}
          {e.intervall_minuten && (
            <Status groesse="klein" ton="neutral" wort={`alle ${e.intervall_minuten} Min`} />
          )}
          {e.quelle === 'auto_frist' && <Status groesse="klein" ton="achtung" wort="automatisch" />}
          {e.vollzug_status === 'vollzogen' && (
            <Status groesse="klein" ton="normal" wort="Vollzogen" />
          )}
          <BezugLink e={e} einsatzId={einsatzId} />
        </Space>
        <Space size={token.margin} wrap>
          {e.faellig_at && (
            <Text
              type={faellig ? undefined : 'secondary'}
              style={{
                ...schriftStil('textKlein'),
                ...(faellig ? { color: rollen.achtungText } : {}),
              }}
            >
              {faellig && (
                <span aria-hidden="true">
                  <IconUhr />
                </span>
              )}{' '}
              fällig: {zeitpunkt(e.faellig_at)}
            </Text>
          )}
        </Space>
      </Flex>

      <Space
        orientation="vertical"
        size={2}
        style={{ marginBottom: aktionen.length ? token.marginSM : 0 }}
      >
        {(e.empfaenger_anzeige ?? e.empfaenger_funktion) && (
          <Textstufe ton="gedaempft">
            für:{' '}
            {mitBesetzung(
              e.empfaenger_anzeige ?? e.empfaenger_funktion ?? '',
              e.aktuelle_besetzung,
            )}
          </Textstufe>
        )}
        {e.beschreibung && <Textstufe stufe="textKlein">{e.beschreibung}</Textstufe>}
        {istAbg && (
          <Space wrap size={[token.marginSM, token.marginXS]}>
            {e.status === 'erledigt' && e.erledigt_at && (
              <Textstufe stufe="textKlein" ton="gedaempft">
                Erledigt: {zeitpunkt(e.erledigt_at)}
              </Textstufe>
            )}
            {e.status === 'quittiert' && e.quittiert_at && (
              <Textstufe stufe="textKlein" ton="gedaempft">
                Erübrigt: {zeitpunkt(e.quittiert_at)}
              </Textstufe>
            )}
          </Space>
        )}
      </Space>

      {/* Grund einer abgelehnten Aktion über ihren Knöpfen, bis zur nächsten Aktion an dieser
         Karte (LFH-1077, `frontend/AGENTS.md`, „Rückwege und Fehler“). */}
      {fehlerGrund && (
        <div style={{ marginTop: token.marginSM }}>
          <ZeilenFehler fehler={fehlerGrund.fehler} fallback={fehlerGrund.fallback} />
        </div>
      )}
      {aktionen.length > 0 && (
        <Flex justify="flex-end" gap={token.marginSM} wrap style={{ marginTop: token.marginSM }}>
          {aktionen}
        </Flex>
      )}
    </KommKarte>
  );
}
