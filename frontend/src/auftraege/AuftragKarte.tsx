import { Collapse, Typography, theme } from 'antd';
import { memo } from 'react';
import type { Auftrag, AuftragEmpfaenger as AuftragEmpfaengerTyp } from '../api/types';
import KommKarte from '../kommunikation/KommKarte';
import { schriftStil } from '../components/instrument';
import type { ZeilenGrund } from '../components/useZeilenFehler';
import {
  AuftragAufhebung,
  AuftragEmpfaenger,
  AuftragHandlungen,
  AuftragKopf,
  AuftragSchema,
  AuftragVollzug,
  AuftragZeit,
  auftragAktionen,
  useAuftragErinnerung,
  auftragAktionsKennung,
  auftragKante,
  auftragKennung,
  gefuellteFelder,
} from './AuftragTeile';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { useKartenKontext } from '../components/useKartenKontext';

const { Text } = Typography;

interface AuftragKarteProps {
  auftrag: Auftrag;
  ansicht?: 'offen' | 'abgeschlossen';
  einsatzId?: number;
  darfSchreiben?: boolean;
  /** Deeplink-Hervorhebung (?auftrag=): markierte Karte, scroll-adressierbar. */
  hervorgehoben?: boolean;
  quittierungLaeuft?: boolean;
  quittierungZiel?: { auftragId: number; empfaengerId: number } | null;
  onQuittieren?: (auftragId: number, empfaengerId: number) => void;
  /** Welche Empfängerzeilen quittierbar sind; ohne: alle (ein Abschnittsgerät nur seine). */
  darfQuittierenFuer?: (empfaenger: AuftragEmpfaengerTyp) => boolean;
  onInArbeit?: (auftragId: number) => void;
  onVollzugMelden?: (auftragId: number) => void;
  onAbnehmen?: (auftragId: number) => void;
  /** Öffnet das Formular zum Berichtigen (LLH-1098); nur angeboten, solange `berichtigbar`. */
  onBerichtigen?: (auftragId: number) => void;
  /** Öffnet die Rückfrage „Auftrag aufheben“ der Liste (LLH-1098). */
  onAufheben?: (auftragId: number) => void;
  /**
   * Grund der zuletzt abgelehnten Karten-Aktion (In Bearbeitung, Rücknahme, Abnahme), aus
   * `components/useZeilenFehler.ts`. Ein stabiles Objekt je Grund, die Karte bleibt `memo`.
   */
  fehlerGrund?: ZeilenGrund | null;
  /** Grund der zuletzt abgelehnten Quittung an dieser Karte; steht an der Empfängerzeile. */
  quittierFehlerGrund?: ZeilenGrund | null;
}

/**
 * Auftrags-Karte mit allem in der Karte: Geräteansicht und Palette-Vorschau. Die Seite
 * „Aufträge/Befehle“ trennt Liste und Detail (`AuftragListenKarte`, `AuftragDetail`); alle drei
 * setzen dieselben Teile aus `AuftragTeile.tsx` zusammen. `memo` (LFH-949, D6): ein Live-Ereignis
 * mit einem geänderten Auftrag rendert nur dessen Karte; die Handler der Liste sind dafür stabil.
 */
export default memo(AuftragKarte);

function AuftragKarte({
  auftrag: a,
  ansicht = 'offen',
  einsatzId,
  darfSchreiben,
  hervorgehoben,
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
}: AuftragKarteProps) {
  const { token } = theme.useToken();
  const { zeitpunkt } = useAnzeigeKonventionen();
  const hasSchema = gefuellteFelder(a, zeitpunkt).length > 0;
  // Kontextmenü aus denselben Daten wie Knöpfe und ⋮ der `AuftragHandlungen` (LLH-1598).
  const onErinnerung = useAuftragErinnerung(a);
  const { knoepfe, weitere } = auftragAktionen({
    auftrag: a,
    onErinnerung,
    darfSchreiben,
    onInArbeit,
    onVollzugMelden,
    onAbnehmen,
    onBerichtigen,
    onAufheben,
  });
  const { ausloeser, menue } = useKartenKontext({
    aktionen: [...knoepfe, ...weitere],
    zugaenglicherName: `Aktionen zu ${auftragAktionsKennung(a)}`,
  });

  return (
    // Erteilungszeit links in Mono, darunter die Nummer; überfällig schlägt „offen" am Rand.
    <KommKarte
      {...ausloeser}
      data-auftrag-id={a.id}
      data-ueberfaellig={a.ist_ueberfaellig ? 'true' : undefined}
      {...auftragKante(a)}
      hervorgehoben={hervorgehoben}
      zeit={<AuftragZeit auftrag={a} />}
      nr={auftragKennung(a)}
    >
      <AuftragKopf auftrag={a} einsatzId={einsatzId} />

      <Text
        strong
        style={{
          ...schriftStil('kartentitel'),
          lineHeight: 1.4,
          display: 'block',
          marginBottom: token.marginSM,
        }}
      >
        {a.auftrag_text}
      </Text>

      <AuftragEmpfaenger
        auftrag={a}
        darfSchreiben={darfSchreiben}
        quittierungLaeuft={quittierungLaeuft}
        quittierungZiel={quittierungZiel}
        onQuittieren={onQuittieren}
        darfQuittierenFuer={darfQuittierenFuer}
        quittierFehlerGrund={quittierFehlerGrund}
      />

      <AuftragAufhebung auftrag={a} />
      <AuftragVollzug auftrag={a} ansicht={ansicht} />

      {hasSchema && (
        <Collapse
          ghost
          style={{ marginInline: -token.paddingSM }}
          items={[
            {
              key: 'details',
              // „Auftrag", nicht „Befehl": ein Befehl ist auf dieser Seite das Dokument im
              // Nachbarreiter (LFH-972). „Schema" meint das Befehlsschema als Fachbegriff.
              label: 'Auftragsdetails (Schema)',
              children: <AuftragSchema auftrag={a} />,
            },
          ]}
        />
      )}

      <AuftragHandlungen
        auftrag={a}
        darfSchreiben={darfSchreiben}
        onInArbeit={onInArbeit}
        onVollzugMelden={onVollzugMelden}
        onAbnehmen={onAbnehmen}
        onBerichtigen={onBerichtigen}
        onAufheben={onAufheben}
        fehlerGrund={fehlerGrund}
      />
      {menue}
    </KommKarte>
  );
}
