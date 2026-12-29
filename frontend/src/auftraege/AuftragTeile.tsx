import { IconUhr } from '../icons';
import { Button, Descriptions, Flex, Popconfirm, Space, Typography, theme } from 'antd';
import { useMemo, type ReactNode } from 'react';
import type { Auftrag, AuftragEmpfaenger } from '../api/types';
import { AUFTRAG_HANDLUNG, AUFTRAG_STATUS, PrioBadge, StatusBadge } from '../kommunikation';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { Knopfreihe, Status, Textstufe, schriftStil, useRollen } from '../components/instrument';
import ZeitAnzeige from '../anzeige/ZeitAnzeige';
import { etbPfad, meldungenPfad } from '../routing/deeplinks';
import { useModulFreigaben } from '../einsatz/useSprungSperre';
import { istPfadGesperrt } from '../einsatz/modulRegistry';
import { mitBesetzung } from '../fuehrung/funktionsOptionenKern';
import { KennungsLink } from '../components/kennungsLink';
import { ZeilenFehler } from '../components/SpeicherHinweis';
import type { ZeilenGrund } from '../components/useZeilenFehler';
import { MenueAusloeser } from '../components/MenueAusloeser';
import type { KartenAktion } from '../components/kartenKontext';
import EmpfaengerQuittung, { Quittungsstand } from './EmpfaengerQuittung';
import { READ_LABEL, READ_ORDER } from './auftragsschemaKern';
import { zustellHinweis } from './helferZustellung';
import { useEmpfaengerPfad } from './empfaengerPfad';
import GespieltMarke from '../einsatz/GespieltMarke';
import {
  useBezugAnmelden,
  useErinnerungAnlegen,
  type ErinnerungBezug,
} from '../erinnerung/ErinnerungAnlegen';

/**
 * Die Teile eines Einzelauftrags (Change `oxgob5gk-auftraege-befehle-angleichen`, design.md D4).
 * Drei Zusammenstellungen nutzen sie, keine kopiert sie: `AuftragKarte` (Geräteansicht, Palette:
 * alles in der Karte), `AuftragListenKarte` (Liste ohne Handlung) und `AuftragDetail` (Detailpaneel).
 */

const { Text } = Typography;

/**
 * Befehlsschema-Felder für die Read-back-Detailansicht: Folge und Etiketten aus dem Kern, den das
 * Formular teilt (FwDV 100, LLH-1091), danach die Erteilzeit.
 */
const SCHEMA_FELDER: { key: keyof Auftrag; label: string; zeit?: boolean }[] = [
  ...READ_ORDER.map((key) => ({ key, label: READ_LABEL[key] })),
  { key: 'erteilt_at', label: 'Erteilt am', zeit: true },
];

/** Die gesetzten Schemafelder eines Auftrags; `erteilt_at` über `zeitpunkt` der Anzeigezone. */
export function gefuellteFelder(
  a: Auftrag,
  zeitpunkt: (wire?: string | null) => string,
): { label: string; wert: string }[] {
  return SCHEMA_FELDER.map(({ key, label, zeit }) => {
    const roh = (a[key] ?? '') as string;
    const wert = zeit && roh ? zeitpunkt(roh) : roh;
    return { label, wert };
  }).filter(({ wert }) => typeof wert === 'string' && wert.trim() !== '');
}

/** Kennung eines Auftrags („#4“), wie Karte, Detail und zugänglicher Name sie tragen. */
export function auftragKennung(a: Pick<Auftrag, 'lfd_nr'>): string | undefined {
  return a.lfd_nr != null ? `#${a.lfd_nr}` : undefined;
}

/**
 * Zeitspalte der `KommKarte`: Erteilungszeit in Mono mit sichtbarer Beschriftung. `erteilt_at`,
 * nicht `erstellt_at` (LFH-972): ein über Funk erteilter Auftrag wird oft erst später erfasst, und
 * der Überblick zeigt dieselbe Zeit. Die Beschriftung steht im Text, weil ein Tooltip auf Touch nie
 * erscheint.
 */
export function AuftragZeit({ auftrag: a }: { auftrag: Auftrag }) {
  const { rollen } = useRollen();
  return (
    <>
      <span style={{ display: 'block', ...schriftStil('meta'), color: rollen.schwach }}>
        erteilt
      </span>
      <span>
        <ZeitAnzeige wert={a.erteilt_at} rolle="kurz" />
      </span>
    </>
  );
}

/** Eingangszustand der Kante: der linke Rand ist vom Überfällig-Alarm belegt, Gefahr gewinnt. */
export function auftragKante(a: Auftrag): { alarm: boolean; unbearbeitet: boolean } {
  const status = AUFTRAG_STATUS[a.bearbeitungsstatus] ?? AUFTRAG_STATUS.offen;
  return { alarm: a.ist_ueberfaellig, unbearbeitet: !!status.unbearbeitet && !a.ist_ueberfaellig };
}

/**
 * Die Meldung, aus der der Auftrag erteilt oder mit der er verknüpft ist (LLH-2411, Regel „Eine
 * Verknüpfung steht an beiden Enden“, `frontend/AGENTS.md`): ein Sprung in die Meldungen, ohne
 * deren Freigabe der Name als Text.
 */
function MeldungHerkunft({ auftrag: a, einsatzId }: { auftrag: Auftrag; einsatzId: number }) {
  const freigaben = useModulFreigaben(a.einsatz_id);
  if (a.meldung_id == null) return null;
  const name = `Meldung #${a.meldung_lfd_nr ?? a.meldung_id}`;
  const pfad = meldungenPfad(einsatzId, { meldung: a.meldung_id });
  if (istPfadGesperrt(pfad, freigaben)) {
    return <Text type="secondary">aus {name}</Text>;
  }
  return <KennungsLink to={pfad}>› {name}</KennungsLink>;
}

/** Kopfzeile: Priorität, Phase, Extern, Herkunft (ETB-Eintrag, Meldung); rechts Überfällig und Frist. */
export function AuftragKopf({
  auftrag: a,
  einsatzId,
  mitHerkunft = true,
}: {
  auftrag: Auftrag;
  einsatzId?: number;
  /**
   * Sprünge auf die Herkunft (ETB-Eintrag, Meldung). In der Listenkarte ohne: die Karte trägt nur
   * das Auswahlziel und Kennungs-Links; das Detail nennt die Herkunft selbst.
   */
  mitHerkunft?: boolean;
}) {
  const { rollen, token } = useRollen();
  // Zeiten in der Anzeigezone, wie im Formular dazu (LFH-692).
  const { zeitpunkt } = useAnzeigeKonventionen();
  const status = AUFTRAG_STATUS[a.bearbeitungsstatus] ?? AUFTRAG_STATUS.offen;
  return (
    <Flex
      justify="space-between"
      align="center"
      style={{ marginBottom: token.marginSM }}
      gap={token.marginSM}
      wrap
    >
      <Space size={token.marginSM} wrap>
        <PrioBadge prio={a.prioritaet} />
        <StatusBadge
          phase={status.phase}
          label={status.label}
          unbearbeitet={!!status.unbearbeitet}
          ton={status.ton}
        />
        {a.richtung === 'extern' && <Status groesse="klein" ton="neutral" wort="Extern" />}
        {mitHerkunft && a.quell_etb_eintrag_id != null && einsatzId != null && (
          <KennungsLink to={etbPfad(einsatzId, { eintrag: a.quell_etb_eintrag_id })}>
            › ETB-Eintrag
          </KennungsLink>
        )}
        {mitHerkunft && einsatzId != null && <MeldungHerkunft auftrag={a} einsatzId={einsatzId} />}
      </Space>
      <Space size={token.margin} wrap>
        {a.ist_ueberfaellig && (
          <Text type="danger" strong style={schriftStil('textKlein')}>
            <span aria-hidden="true">
              <IconUhr />
            </span>{' '}
            Überfällig
          </Text>
        )}
        {a.frist_at && (
          <Text type="secondary" style={{ ...schriftStil('meta'), color: rollen.gedaempft }}>
            Frist {zeitpunkt(a.frist_at)}
          </Text>
        )}
      </Space>
    </Flex>
  );
}

/** Zählzeile „n Empfänger · q/n quittiert“ eines Auftrags, mit den Zahlen des Servers. */
export function AuftragQuittungsstand({ auftrag: a }: { auftrag: Auftrag }) {
  return <Quittungsstand anzahl={a.empfaenger_anzahl} quittiert={a.quittiert_anzahl} />;
}

export interface AuftragEmpfaengerProps {
  auftrag: Auftrag;
  darfSchreiben?: boolean;
  quittierungLaeuft?: boolean;
  quittierungZiel?: { auftragId: number; empfaengerId: number } | null;
  onQuittieren?: (auftragId: number, empfaengerId: number) => void;
  /** Welche Empfängerzeilen quittierbar sind; ohne: alle (ein Abschnittsgerät nur seine). */
  darfQuittierenFuer?: (empfaenger: AuftragEmpfaenger) => boolean;
  /** Grund der zuletzt abgelehnten Quittung an diesem Auftrag; steht an der Empfängerzeile. */
  quittierFehlerGrund?: ZeilenGrund | null;
}

/**
 * Empfänger eines Auftrags über den gemeinsamen Block {@link EmpfaengerQuittung}: mit Rückfrage,
 * weil eine Auftragsquittung keinen Rückweg hat (LFH-343).
 */
export function AuftragEmpfaenger({
  auftrag: a,
  darfSchreiben,
  quittierungLaeuft,
  quittierungZiel,
  onQuittieren,
  darfQuittierenFuer,
  quittierFehlerGrund,
}: AuftragEmpfaengerProps) {
  // Ein Name führt nur in ein freigegebenes Modul, am Gerät nirgendwohin (LLH-2437).
  const pfadVon = useEmpfaengerPfad(a.einsatz_id);
  const zeilen = useMemo(
    () =>
      a.empfaenger.map((e) => ({
        id: e.id,
        name: mitBesetzung(e.snap_anzeige, e.aktuelle_besetzung),
        zusatz: zustellHinweis(e),
        pfad: pfadVon(e),
        ariaName: e.snap_anzeige,
        quittiertAt: e.quittiert_at,
        angenommenAt: e.angenommen_at,
        abgelehntAt: e.abgelehnt_at,
        ablehnungsgrund: e.ablehnungsgrund,
        erledigtAt: e.erledigt_at,
        rueckmeldung: e.rueckmeldung,
      })),
    [a.empfaenger, pfadVon],
  );
  // Ein aufgehobener Auftrag erwartet keine Quittung mehr (LLH-1098): kein Knopf, die Zeile
  // nennt die Unquittierten ohne „offen“.
  const aufgehoben = a.bearbeitungsstatus === 'aufgehoben';
  return (
    <EmpfaengerQuittung
      zeilen={zeilen}
      stand={{ anzahl: a.empfaenger_anzahl, quittiert: a.quittiert_anzahl }}
      canQuittieren={!!(darfSchreiben && onQuittieren) && !aufgehoben}
      canQuittierenFor={
        darfQuittierenFuer
          ? (id) => {
              const e = a.empfaenger.find((x) => x.id === id);
              return !!e && darfQuittierenFuer(e);
            }
          : undefined
      }
      isLocked={!!quittierungLaeuft}
      pendingId={quittierungZiel?.auftragId === a.id ? quittierungZiel.empfaengerId : null}
      onQuittieren={(id) => onQuittieren?.(a.id, id)}
      rueckfrage={{ title: 'Empfang/Kenntnis quittieren?', okText: 'Empfang quittieren' }}
      offenLabel={aufgehoben ? 'Nicht quittiert:' : 'Quittung offen:'}
      error={quittierFehlerGrund}
    />
  );
}

/** Zeitpunkt, Person und Grund einer Aufhebung (LLH-1098); an einem anderen Auftrag nichts. */
export function AuftragAufhebung({ auftrag: a }: { auftrag: Auftrag }) {
  const { token } = theme.useToken();
  const { zeitpunkt } = useAnzeigeKonventionen();
  if (a.bearbeitungsstatus !== 'aufgehoben') return null;
  return (
    <Space orientation="vertical" size={0} style={{ marginBottom: token.marginSM }}>
      <Textstufe>
        {[
          `Aufgehoben am: ${a.aufgehoben_at ? zeitpunkt(a.aufgehoben_at) : '—'}`,
          a.aufgehoben_von_name,
        ]
          .filter(Boolean)
          .join(' · ')}
      </Textstufe>
      {a.aufhebungsgrund && <Textstufe>{`Grund: ${a.aufhebungsgrund}`}</Textstufe>}
    </Space>
  );
}

/** Vollzug und Abnahme lesend; abgeschlossen mit Zeiten, offen nur der Vollzugsvermerk. */
export function AuftragVollzug({
  auftrag: a,
  ansicht,
}: {
  auftrag: Auftrag;
  ansicht: 'offen' | 'abgeschlossen';
}) {
  const { token } = theme.useToken();
  const { zeitpunkt } = useAnzeigeKonventionen();
  if (ansicht === 'abgeschlossen') {
    return (
      <Space orientation="vertical" size={0} style={{ marginBottom: token.marginSM }}>
        {a.vollzogen_at && (
          <Textstufe stufe="textKlein" ton="gedaempft">
            Vollzogen am: {zeitpunkt(a.vollzogen_at)}
          </Textstufe>
        )}
        {a.abgenommen_at && (
          <Textstufe stufe="textKlein" ton="gedaempft">
            Abgenommen am: {zeitpunkt(a.abgenommen_at)}
          </Textstufe>
        )}
        {a.vollzugsmeldung && (
          <Textstufe stufe="textKlein" ton="gedaempft">
            Vollzugsvermerk: {a.vollzugsmeldung} <GespieltMarke rolle={a.played_by} />
          </Textstufe>
        )}
      </Space>
    );
  }
  if (!a.vollzugsmeldung) return null;
  return (
    <Text style={{ ...schriftStil('text'), display: 'block', marginBottom: token.marginSM }}>
      <Text type="secondary">Vollzug: </Text>
      {a.vollzugsmeldung} <GespieltMarke rolle={a.played_by} />
    </Text>
  );
}

/** Die gefüllten Schemafelder als Tabelle; ohne Felder nichts. */
export function AuftragSchema({ auftrag: a }: { auftrag: Auftrag }) {
  const { zeitpunkt } = useAnzeigeKonventionen();
  const details = gefuellteFelder(a, zeitpunkt);
  if (details.length === 0) return null;
  return (
    <Descriptions size="small" column={1} bordered>
      {details.map(({ label, wert }) => (
        <Descriptions.Item key={label} label={label}>
          {wert}
        </Descriptions.Item>
      ))}
    </Descriptions>
  );
}

export interface AuftragHandlungenProps {
  auftrag: Auftrag;
  darfSchreiben?: boolean;
  onInArbeit?: (auftragId: number) => void;
  onVollzugMelden?: (auftragId: number) => void;
  onAbnehmen?: (auftragId: number) => void;
  /** Öffnet das Formular zum Berichtigen (LLH-1098); nur angeboten, solange `berichtigbar`. */
  onBerichtigen?: (auftragId: number) => void;
  /** Öffnet die Rückfrage „Auftrag aufheben“ (LLH-1098). */
  onAufheben?: (auftragId: number) => void;
  /**
   * Grund der zuletzt abgelehnten Handlung (In Bearbeitung, Rücknahme, Abnahme), aus
   * `components/useZeilenFehler.ts`. Ein stabiles Objekt je Grund, die Karte bleibt `memo`.
   */
  fehlerGrund?: ZeilenGrund | null;
  /** Wo die Knöpfe stehen: in der Karte rechtsbündig, im Detail linksbündig. */
  ausrichtung?: 'flex-start' | 'flex-end';
}

type WeitereAuftragAktion = 'berichtigen' | 'aufheben' | 'erinnerung';

/** Der Auftrag als Bezug einer Erinnerung (LLH-2312). */
export function auftragBezug(a: Pick<Auftrag, 'id' | 'lfd_nr' | 'auftrag_text'>): ErinnerungBezug {
  return { typ: 'auftrag', id: a.id, lfdNr: a.lfd_nr ?? null, text: a.auftrag_text };
}

/**
 * „Erinnerung anlegen“ an diesem Auftrag (LLH-2312): da, wo der Einsatzrahmen den Weg anbietet
 * (Schreibrecht in den Erinnerungen), sonst `undefined`. Die Karte meldet den Bezug zugleich an.
 */
export function useAuftragErinnerung(a: Auftrag): (() => void) | undefined {
  const oeffne = useErinnerungAnlegen();
  const bezug = auftragBezug(a);
  useBezugAnmelden(bezug);
  return oeffne ? () => oeffne(bezug) : undefined;
}

/** Kennung im Namen von ⋮ und Kontextmenü („Auftrag #9“). */
export function auftragAktionsKennung(a: Pick<Auftrag, 'lfd_nr'>): string {
  return a.lfd_nr != null ? `Auftrag #${a.lfd_nr}` : 'Auftrag';
}

/**
 * Die Handlungen eines Auftrags als Daten (LLH-1598, Spec `datensatz-aktionsmenue`, „Eine Karte
 * mit mehreren Knöpfen …“): `knoepfe` je Phase, `weitere` (Berichtigen, Aufheben) gebündelt ab
 * drei Aktionen. `AuftragHandlungen` zeichnet daraus Knöpfe und ⋮, `AuftragKarte` ihr
 * Kontextmenü (`[...knoepfe, ...weitere]`). Der `darfSchreiben`-Riegel steht hier, ein Callback
 * ist kein Rechtebeleg.
 */
export function auftragAktionen({
  auftrag: a,
  darfSchreiben,
  onInArbeit,
  onVollzugMelden,
  onAbnehmen,
  onBerichtigen,
  onAufheben,
  onErinnerung,
}: Omit<AuftragHandlungenProps, 'fehlerGrund' | 'ausrichtung'> & {
  /** „Erinnerung anlegen“ (LLH-2312): fragt das Recht in den Erinnerungen, nicht in den Aufträgen,
   *  steht also auch ohne `darfSchreiben` und an einem abgenommenen Auftrag. */
  onErinnerung?: () => void;
}): {
  knoepfe: KartenAktion[];
  weitere: KartenAktion<WeitereAuftragAktion>[];
} {
  const erinnerung: KartenAktion<WeitereAuftragAktion>[] = onErinnerung
    ? [{ key: 'erinnerung', label: 'Erinnerung anlegen', onWahl: onErinnerung }]
    : [];
  if (!darfSchreiben) return { knoepfe: [], weitere: erinnerung };
  const knoepfe: KartenAktion[] = [
    // EIN Klick; der Rückweg steht im Rückgängig-Toast (`POST …/vollzug` mit `status: 'offen'`, nur
    // aus `in_arbeit`). „Abnehmen" behält seine Rückfrage: die Abnahme hat keinen Rückweg.
    // Der Knopf nennt die Handlung, das Etikett daneben sagt „Offen" (LFH-959).
    ...(a.bearbeitungsstatus === 'offen' && onInArbeit
      ? [{ key: 'ia', label: AUFTRAG_HANDLUNG.in_arbeit, onWahl: () => onInArbeit(a.id) }]
      : []),
    // „Vollzug melden" öffnet ein Modal (eigene Bestätigung).
    ...((a.bearbeitungsstatus === 'offen' || a.bearbeitungsstatus === 'in_arbeit') &&
    onVollzugMelden
      ? [{ key: 'vm', label: 'Vollzug melden', onWahl: () => onVollzugMelden(a.id) }]
      : []),
    ...(a.bearbeitungsstatus === 'vollzogen' && onAbnehmen
      ? [
          {
            key: 'ab',
            label: 'Abnehmen',
            rueckfrage: { titel: 'Auftrag abnehmen?', knopf: 'Auftrag abnehmen' },
            onWahl: () => onAbnehmen(a.id),
          },
        ]
      : []),
  ];

  /*
   * Berichtigen und Aufheben (LLH-1098). Berichtigen nur an einem offenen Auftrag; nach der ersten
   * Quittung steht es gesperrt mit Grund (LFH-966), der Server liefert die Regel als
   * `berichtigbar`. Aufheben bis zur Abnahme.
   */
  const kannAufheben =
    a.bearbeitungsstatus === 'offen' ||
    a.bearbeitungsstatus === 'in_arbeit' ||
    a.bearbeitungsstatus === 'vollzogen';
  const weitere: KartenAktion<WeitereAuftragAktion>[] = [
    ...(a.bearbeitungsstatus === 'offen' && onBerichtigen
      ? [
          a.berichtigbar
            ? {
                key: 'berichtigen' as const,
                label: 'Berichtigen',
                onWahl: () => onBerichtigen(a.id),
              }
            : {
                key: 'berichtigen' as const,
                label: 'Berichtigen (schon quittiert)',
                gesperrt: true as const,
                onWahl: () => {},
              },
        ]
      : []),
    ...(kannAufheben && onAufheben
      ? [
          {
            key: 'aufheben' as const,
            label: AUFTRAG_HANDLUNG.aufgehoben,
            gefahr: true as const,
            onWahl: () => onAufheben(a.id),
          },
        ]
      : []),
    ...erinnerung,
  ];
  return { knoepfe, weitere };
}

/** Die Knöpfe je Phase, mit Schreibrecht; der Grund einer Ablehnung steht darüber. */
export function AuftragHandlungen({
  fehlerGrund,
  ausrichtung = 'flex-end',
  ...props
}: AuftragHandlungenProps) {
  const { token } = theme.useToken();
  const onErinnerung = useAuftragErinnerung(props.auftrag);
  const { knoepfe, weitere } = auftragAktionen({ ...props, onErinnerung });
  const aktionen: ReactNode[] = knoepfe.map((k) =>
    k.rueckfrage ? (
      <Popconfirm
        key={k.key}
        title={k.rueckfrage.titel}
        okText={k.rueckfrage.knopf}
        cancelText="Abbrechen"
        onConfirm={k.onWahl}
      >
        <Button type="primary" ghost>
          {k.label}
        </Button>
      </Popconfirm>
    ) : (
      <Button key={k.key} onClick={k.onWahl}>
        {k.label}
      </Button>
    ),
  );
  const waehle = (key: WeitereAuftragAktion) => weitere.find((w) => w.key === key)?.onWahl();
  // Gebündelt ab drei Aktionen nach der Rechteprüfung (LFH-365); darunter wäre ein Menü ein Umweg.
  const buendeln = aktionen.length + weitere.length >= 3;
  const kennung = auftragAktionsKennung(props.auftrag);

  return (
    <>
      {/* Grund einer abgelehnten Handlung über ihren Knöpfen, bis zur nächsten Handlung an diesem
         Auftrag (LFH-1077). */}
      {fehlerGrund && (
        <div style={{ marginTop: token.marginSM }}>
          <ZeilenFehler fehler={fehlerGrund.fehler} fallback={fehlerGrund.fallback} />
        </div>
      )}
      {aktionen.length + weitere.length > 0 && (
        <Flex justify={ausrichtung} style={{ marginTop: token.marginSM }}>
          {/* Rot steht nicht bündig neben Neutralem (LFH-363): den Abstand `md` trägt die Knopfreihe. */}
          <Knopfreihe>
            {aktionen}
            {buendeln ? (
              <MenueAusloeser
                eintraege={weitere}
                zugaenglicherName={`Aktionen zu ${kennung}`}
                onWahl={waehle}
              />
            ) : (
              weitere.map((w) => (
                <Button
                  key={w.key}
                  danger={w.gefahr}
                  disabled={w.gesperrt}
                  onClick={() => waehle(w.key)}
                >
                  {w.label}
                </Button>
              ))
            )}
          </Knopfreihe>
        </Flex>
      )}
    </>
  );
}
