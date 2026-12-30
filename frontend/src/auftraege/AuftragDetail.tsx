import { Alert } from 'antd';
import type { Auftrag, AuftragEmpfaenger as AuftragEmpfaengerTyp } from '../api/types';
import {
  Augenbraue,
  Paneel,
  Textstufe,
  monoStil,
  useRollen,
  useTrenner,
} from '../components/instrument';
import { DetailSprung } from '../components/ListeDetail';
import { NebenwegeImKopf } from '../components/EinsatzSeite';
import { druckansichtNebenweg } from '../components/druck/useDruckNebenwege';
import { useNavigate } from 'react-router';
import ZeitAnzeige from '../anzeige/ZeitAnzeige';
import { Kartenausschnitt } from '../anzeige/Kartenausschnitt';
import type { LatLon } from '../anzeige/koordinaten';
import { useModulFreigabe } from '../einsatz/useModulFreigabe';
import { auftragDruckPfad, etbPfad, lagekartePfad, meldungenPfad } from '../routing/deeplinks';
import { mitBesetzung } from '../fuehrung/funktionsOptionenKern';
import type { ZeilenGrund } from '../components/useZeilenFehler';
import {
  AuftragAufhebung,
  AuftragEmpfaenger,
  AuftragHandlungen,
  AuftragKopf,
  AuftragSchema,
  AuftragVollzug,
  auftragKennung,
  gefuellteFelder,
} from './AuftragTeile';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import GespieltMarke from '../einsatz/GespieltMarke';

export interface AuftragDetailProps {
  auftrag: Auftrag;
  einsatzId: number;
  darfSchreiben: boolean;
  /** Der Auftrag steht nicht mehr in der Liste (Spec `liste-detail`, „Gewähltes Objekt entfällt“). */
  entfallen?: boolean;
  quittierungLaeuft?: boolean;
  quittierungZiel?: { auftragId: number; empfaengerId: number } | null;
  onQuittieren?: (auftragId: number, empfaengerId: number) => void;
  darfQuittierenFuer?: (empfaenger: AuftragEmpfaengerTyp) => boolean;
  onInArbeit?: (auftragId: number) => void;
  onVollzugMelden?: (auftragId: number) => void;
  onAbnehmen?: (auftragId: number) => void;
  onBerichtigen?: (auftragId: number) => void;
  onAufheben?: (auftragId: number) => void;
  fehlerGrund?: ZeilenGrund | null;
  quittierFehlerGrund?: ZeilenGrund | null;
}

interface VerlaufEintrag {
  zeit: string;
  wort: string;
  /** Rolle der gespielten Stelle, die so gehandelt hat (Übung, LLH-2720); sonst leer. */
  gespielt?: string | null;
}

/**
 * Der Verlauf aus den Zeitpunkten des Auftrags, aufsteigend. Die Wire-Zeiten sind UTC ohne Zone im
 * Format `YYYY-MM-DD HH:MM:SS` und sortieren deshalb als Text. Namen der Handelnden kennt der
 * Server nicht (nur Kennungen, design.md Non-Goals); die Empfänger stehen mit Namen.
 */
export function auftragVerlauf(a: Auftrag, trenner = ' · '): VerlaufEintrag[] {
  const eintraege: (VerlaufEintrag | null)[] = [
    { zeit: a.erteilt_at, wort: 'erteilt' },
    ...a.empfaenger.map((e) =>
      e.quittiert_at
        ? {
            zeit: e.quittiert_at,
            wort: `quittiert${trenner}${mitBesetzung(e.snap_anzeige, e.aktuelle_besetzung)}`,
            gespielt: e.played_by,
          }
        : null,
    ),
    a.in_arbeit_at ? { zeit: a.in_arbeit_at, wort: 'in Bearbeitung' } : null,
    a.vollzogen_at ? { zeit: a.vollzogen_at, wort: 'vollzogen', gespielt: a.played_by } : null,
    a.abgenommen_at ? { zeit: a.abgenommen_at, wort: 'abgenommen' } : null,
    a.aufgehoben_at ? { zeit: a.aufgehoben_at, wort: 'aufgehoben' } : null,
  ];
  return eintraege
    .filter((e): e is VerlaufEintrag => e !== null)
    .sort((x, y) => x.zeit.localeCompare(y.zeit));
}

/** Höhe des Zielausschnitts: wie die Vorschau im Ortsfeld des Formulars (`anzeige/Ortsfeld.tsx`). */
const ZIEL_KARTE_HOEHE = 160;

/**
 * Die Meldung, aus der der Auftrag stammt (LLH-2411): ein `DetailSprung` wie „ETB-Eintrag“, nur bei
 * freien Meldungen (fail-closed über `useModulFreigabe`); sonst ihr Name als Text.
 */
function MeldungSprung({
  einsatzId,
  meldungId,
  name,
}: {
  einsatzId: number;
  meldungId: number;
  name: string;
}) {
  const meldungen = useModulFreigabe(einsatzId, 'meldungen');
  if (meldungen.zustand !== 'frei') return <Textstufe ton="gedaempft">aus {name}</Textstufe>;
  return (
    <DetailSprung ziel={meldungenPfad(einsatzId, { meldung: meldungId })}>{name}</DetailSprung>
  );
}

/**
 * Das verortete Ziel (LLH-1407, Koordinate seit LLH-1114): Kartenausschnitt mit der Nadel, darunter
 * der Sprung zur Lagekarte am Punkt — Muster „Einsatzort“ der Einsatzdaten. Der Text steht schon
 * im Schema darüber („Ziel / Ort“), der Ausschnitt trägt keinen eigenen Kopf. Den Sprung gibt es
 * nur bei freier Lagekarte, fail-closed über `useModulFreigabe`: solange die Freigabe lädt oder
 * scheitert, steht er nicht. Er ist ein `DetailSprung` wie „ETB-Eintrag“ und „Druckansicht“ im
 * selben Paneel: Link mit Steuerhöhe, Strg/⌘+Klick öffnet einen Tab.
 */
function AuftragZiel({ einsatzId, punkt }: { einsatzId: number; punkt: LatLon }) {
  const { token } = useRollen();
  const lagekarte = useModulFreigabe(einsatzId, 'lagekarte');
  return (
    <div style={{ marginTop: token.marginXS }}>
      <Kartenausschnitt punkt={punkt} etikett="Ziel" hoehe={ZIEL_KARTE_HOEHE} />
      {lagekarte.zustand === 'frei' && (
        <DetailSprung ziel={lagekartePfad(einsatzId, { zentrum: punkt })}>
          Auf Lagekarte zeigen
        </DetailSprung>
      )}
    </div>
  );
}

/**
 * Detail eines Einzelauftrags im Muster „Liste + Detailpaneel“ (Spec `auftraege-befehle`,
 * „Handlungen eines Auftrags im Detail“, „Lesefassung eines Auftrags im Detail“; design.md D3/D4).
 * Die Handlungen stehen direkt unter dem Text, damit sie auf dem Handschirm ohne Scrollen
 * erreichbar sind; Empfänger, Schema (mit dem verorteten Ziel) und Verlauf folgen. „Druckansicht“
 * steht im Kopf des Paneels.
 */
export default function AuftragDetail({
  auftrag: a,
  einsatzId,
  darfSchreiben,
  entfallen = false,
  quittierungLaeuft,
  quittierungZiel,
  onQuittieren,
  darfQuittierenFuer,
  onInArbeit,
  onVollzugMelden,
  onAbnehmen,
  onBerichtigen,
  onAufheben,
  fehlerGrund,
  quittierFehlerGrund,
}: AuftragDetailProps) {
  const { token, rollen } = useRollen();
  const { zeitpunkt } = useAnzeigeKonventionen();
  const navigate = useNavigate();
  const kennung = auftragKennung(a);
  const hasSchema = gefuellteFelder(a, zeitpunkt).length > 0;
  const verlauf = auftragVerlauf(a, useTrenner());
  // Ohne Punkt ändert sich nichts: der Text steht im Schema, ein „Nicht verortet“ sagte nichts dazu.
  const zielPunkt =
    a.ort_lat != null && a.ort_lon != null ? { lat: a.ort_lat, lon: a.ort_lon } : null;
  const abschnitt = { marginTop: token.marginLG } as const;
  return (
    <Paneel
      titel={`Auftrag${kennung ? ` ${kennung}` : ''}`}
      // Unter dem Bereichskopf (h3) des Reiters, neben den Gruppenköpfen der Liste.
      ueberschrift="h4"
      meta={
        <>
          erteilt <ZeitAnzeige wert={a.erteilt_at} />
        </>
      }
      // Gedruckt wird auf der eigenen Druckansicht, wie der Befehl auf seiner Vollseite (LLH-1171,
      // Change `ianaw5k1-auftrag-drucken` D1); lesend, also ohne Schreibrecht und in jeder Phase.
      // Der Einstieg steht im Kopf des Objekts (LLH-1836, `druck/AGENTS.md`, „Wortlaut und Platz“).
      aktion={
        <NebenwegeImKopf
          name={`Weitere zum Auftrag${kennung ? ` ${kennung}` : ''}`}
          eintraege={[druckansichtNebenweg({ ziel: auftragDruckPfad(einsatzId, a.id), navigate })]}
        />
      }
      koerperPolster
    >
      {entfallen && (
        <Alert
          type="info"
          showIcon
          title="Nicht mehr in dieser Ansicht"
          style={{ marginBottom: token.marginSM }}
        />
      )}
      <AuftragKopf auftrag={a} mitHerkunft={false} />
      <Textstufe stufe="kartentitel" als="div">
        {a.auftrag_text}
      </Textstufe>
      <AuftragAufhebung auftrag={a} />
      <AuftragVollzug auftrag={a} ansicht="offen" />
      <AuftragHandlungen
        auftrag={a}
        darfSchreiben={darfSchreiben}
        onInArbeit={onInArbeit}
        onVollzugMelden={onVollzugMelden}
        onAbnehmen={onAbnehmen}
        onBerichtigen={onBerichtigen}
        onAufheben={onAufheben}
        fehlerGrund={fehlerGrund}
        ausrichtung="flex-start"
      />

      <div style={abschnitt}>
        <Augenbraue als="h5" style={{ display: 'block', marginBottom: token.marginXS }}>
          Empfänger
        </Augenbraue>
        <AuftragEmpfaenger
          auftrag={a}
          darfSchreiben={darfSchreiben}
          quittierungLaeuft={quittierungLaeuft}
          quittierungZiel={quittierungZiel}
          onQuittieren={onQuittieren}
          darfQuittierenFuer={darfQuittierenFuer}
          quittierFehlerGrund={quittierFehlerGrund}
        />
      </div>

      {hasSchema && (
        <div style={abschnitt}>
          <Augenbraue als="h5" style={{ display: 'block', marginBottom: token.marginXS }}>
            Schema
          </Augenbraue>
          <AuftragSchema auftrag={a} />
          {zielPunkt && <AuftragZiel einsatzId={einsatzId} punkt={zielPunkt} />}
        </div>
      )}

      <div style={abschnitt}>
        <Augenbraue
          als="h5"
          id={`auftrag-verlauf-${a.id}`}
          style={{ display: 'block', marginBottom: token.marginXS }}
        >
          Verlauf
        </Augenbraue>
        <ul aria-labelledby={`auftrag-verlauf-${a.id}`} style={{ margin: 0, padding: 0 }}>
          {verlauf.map((e, i) => (
            <li
              key={`${e.zeit}-${i}`}
              style={{ listStyle: 'none', display: 'flex', gap: token.marginSM, paddingBlock: 2 }}
            >
              <span style={{ ...monoStil('monoKlein'), color: rollen.gedaempft, flex: '0 0 auto' }}>
                <ZeitAnzeige wert={e.zeit} rolle="kurz" />
              </span>
              <span>{e.wort}</span>
              <GespieltMarke rolle={e.gespielt} />
            </li>
          ))}
        </ul>
        {a.quell_etb_eintrag_id != null && (
          <DetailSprung ziel={etbPfad(einsatzId, { eintrag: a.quell_etb_eintrag_id })}>
            ETB-Eintrag
          </DetailSprung>
        )}
        {a.meldung_id != null && (
          <MeldungSprung
            einsatzId={einsatzId}
            meldungId={a.meldung_id}
            name={`Meldung #${a.meldung_lfd_nr ?? a.meldung_id}`}
          />
        )}
      </div>
    </Paneel>
  );
}
