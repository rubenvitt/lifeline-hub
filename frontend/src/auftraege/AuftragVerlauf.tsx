import { useMemo } from 'react';
import { dauer } from '../anzeige/dauer';
import type { Auftrag } from '../api/types';
import { Paneel, Textstufe, useRollen } from '../components/instrument';
import { Wasserfall, type WasserfallZeile } from '../components/instrument/diagramm';
import { mitBesetzung } from '../fuehrung/funktionsOptionenKern';
import { auftraegePfad } from '../routing/deeplinks';
import { vorgangsPhaseFarbe } from '../theme/statusFarben';
import { auftragKennung } from './AuftragTeile';
import {
  AUFTRAG_PHASEN,
  AUFTRAG_PHASE_STUFE,
  AUFTRAG_PHASE_WORT,
  VERLAUF_STUNDEN,
  auftragVerlaufAussage,
  auftragVerlaufHinweis,
  auftragZeile,
  verlaufAuftraege,
  type AuftragPhase,
} from './auftragVerlaufKern';

/** „#12 · Logistiktrupp“: Kennung und Empfänger wie auf der Karte. */
export function auftragVerlaufName(a: Auftrag): string {
  const empfaenger = a.empfaenger
    .map((e) => mitBesetzung(e.snap_anzeige, e.aktuelle_besetzung))
    .join(', ');
  const kennung = auftragKennung(a);
  if (!kennung) return empfaenger || 'Auftrag';
  return empfaenger ? `${kennung} · ${empfaenger}` : kennung;
}

/**
 * Ansicht „Verlauf“ der Einzelaufträge (LLH-2360): je Auftrag eine Zeile im Vorgangs-Wasserfall,
 * damit sichtbar wird, wo einer hängt. Zeigt, was Suche, Richtung und Empfänger durchlassen; der
 * Name springt auf den Auftrag in seiner Liste (Deeplink mit Wahl).
 */
export default function AuftragVerlauf({
  einsatzId,
  liste,
  jetzt,
}: {
  einsatzId: number;
  /** Offene und geladene abgeschlossene Aufträge; die Auswahl trifft der Verlauf. */
  liste: readonly Auftrag[];
  /** Uhr der Seite (Serveruhr, Minutentakt). */
  jetzt: number;
}) {
  const { token } = useRollen();
  const zeilen = useMemo<WasserfallZeile<AuftragPhase>[]>(
    () =>
      verlaufAuftraege(liste, jetzt).map((a) => ({
        ...auftragZeile(a),
        id: a.id,
        name: auftragVerlaufName(a),
        zusatz: a.auftrag_text,
        pfad: auftraegePfad(einsatzId, { auftrag: a.id }),
        hinweis: auftragVerlaufHinweis(a),
      })),
    [liste, jetzt, einsatzId],
  );
  return (
    <Paneel titel="Verlauf" meta={`offen und letzte ${dauer(VERLAUF_STUNDEN * 60)}`} koerperPolster>
      {zeilen.length === 0 ? (
        <Textstufe stufe="textKlein" ton="gedaempft">
          Keine offenen oder kürzlich abgeschlossenen Aufträge.
        </Textstufe>
      ) : (
        <div style={{ paddingTop: token.paddingXXS }}>
          <Wasserfall
            kennung="auftrag-verlauf"
            zeilen={zeilen}
            reihe={AUFTRAG_PHASEN}
            worte={AUFTRAG_PHASE_WORT}
            farbe={(ton) => vorgangsPhaseFarbe(AUFTRAG_PHASE_STUFE[ton], token)}
            jetzt={jetzt}
            aussage={auftragVerlaufAussage(zeilen)}
          />
        </div>
      )}
    </Paneel>
  );
}
