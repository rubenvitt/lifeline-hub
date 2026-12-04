/**
 * Rückmeldung einer Einheit am Hinweis erfassen (LLH-2274, `frontend/AGENTS.md`, Bedien-Leitlinie,
 * „Ein Hinweis trägt seinen Ausweg“). Als Rückmeldung zählt jede Meldung mit Einheit; der Dialog
 * hängt das Meldungsformular ein, vorbelegt für den häufigsten Fall „alles gut“. Gespeichert wird
 * wie auf der Meldungen-Seite, ohne Netz vorgemerkt (LFH-705). Herleitung:
 * `docs/superpowers/specs/2026-12-03-n46a8sqr-hinweis-mit-ausweg-design.md`.
 */
import { App } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../auth/AuthContext';
import { einsatzKeys } from '../../api/queryKeys';
import type { Einheit, Einsatzabschnitt, NeueMeldung } from '../../api/types';
import type { Speicherung } from '../../components/Erfassung';
import { useStandardRufname } from '../../etb/useStandardRufname';
import MeldungFormular, { type MeldungFormWerte } from '../../meldungen/MeldungFormular';
import { erfasseMeldungOfflineFaehig } from '../../offline/schreiben';
import { vorgemerktDauer, vorgemerktText } from '../../offline/vorgemerktText';

export interface RueckmeldungEinheit {
  einheitId: number;
  bezeichnung: string;
  funkrufname: string | null;
}

/** Inhalt für den häufigsten Fall: die Einheit meldet sich, es hat sich nichts geändert. */
export const RUECKMELDUNG_INHALT = 'Lage unverändert';

/** Startwerte des Formulars: die Einheit als Absender, Art Rückmeldung, über Funk. */
export function rueckmeldungVorbelegung(e: RueckmeldungEinheit): Partial<MeldungFormWerte> {
  const funkrufname = e.funkrufname?.trim();
  return {
    von: `einheit:${e.einheitId}`,
    absender: funkrufname ? funkrufname : e.bezeichnung,
    meldungsart: 'rueckmeldung',
    meldeweg: 'funk',
    inhalt: RUECKMELDUNG_INHALT,
  };
}

export default function RueckmeldungDialog({
  einsatzId,
  einheit,
  einheiten,
  abschnitte,
  ohneLagemeldungsart,
  onSchliessen,
}: {
  einsatzId: number;
  /** Offen, solange eine Einheit gewählt ist. */
  einheit: RueckmeldungEinheit | null;
  /** Auswahl für „Von Einheit / Abschnitt“; ohne die Einheit darin entfiele das Feld. */
  einheiten: Einheit[];
  abschnitte: Einsatzabschnitt[];
  /** Mitarbeit erfasst keine Lagemeldung (LLH-1817). */
  ohneLagemeldungsart: boolean;
  onSchliessen: () => void;
}) {
  const { benutzer } = useAuth();
  const { message } = App.useApp();
  const qc = useQueryClient();
  const eigeneStelle = useStandardRufname().standard;
  const mutation = useMutation({
    // Die Funktion merkt ohne Netz selbst vor; TanStacks Vorgabe hielte die Mutation an.
    networkMode: 'always',
    mutationFn: ({ einsatzId: eid, daten }: { einsatzId: number; daten: NeueMeldung }) => {
      if (!benutzer) throw new Error('Nicht angemeldet');
      return erfasseMeldungOfflineFaehig(benutzer.id, eid, daten);
    },
    onSuccess: (ergebnis, { einsatzId: eid, daten }) => {
      if (ergebnis.zustand === 'vorgemerkt') {
        message.warning(
          vorgemerktText(ergebnis.grund, `Rückmeldung von ${daten.absender}`),
          vorgemerktDauer(ergebnis.grund),
        );
        return;
      }
      if (ergebnis.zustand === 'beantragt') {
        message.info(`Beantragt: Rückmeldung von ${daten.absender}`);
        return;
      }
      // Unter dem `meldungen`-Prefix liegen auch die Rückmeldungen je Einheit.
      void qc.invalidateQueries({ queryKey: einsatzKeys.meldungen(eid) });
      message.success(`Meldung #${ergebnis.daten.lfd_nr} erfasst`);
    },
  });
  // Nur das Erfassen DIESES Einsatzes gehört in den Dialog.
  const dieses = mutation.variables?.einsatzId === einsatzId;
  const speicherung: Speicherung = {
    error: dieses ? mutation.error : null,
    isPending: dieses && mutation.isPending,
    reset: mutation.reset,
  };
  if (!einheit) return null;
  return (
    <MeldungFormular
      // Je Einheit frisch eingehängt: die Hülle liest Startwerte beim Einhängen.
      key={einheit.einheitId}
      dialog={{
        offen: true,
        titel: `Rückmeldung ${einheit.bezeichnung}`,
        onAbbrechen: onSchliessen,
      }}
      serie={false}
      onFertig={onSchliessen}
      einsatzId={einsatzId}
      senden={speicherung.isPending}
      // mutateAsync: die Erfassungshülle schließt nur, wenn die Meldung angekommen ist.
      onAnlegen={(daten) => mutation.mutateAsync({ einsatzId, daten })}
      speicherung={speicherung}
      einheiten={einheiten}
      abschnitte={abschnitte}
      ohneLagemeldungsart={ohneLagemeldungsart}
      eigeneStelle={eigeneStelle}
      vorbelegung={rueckmeldungVorbelegung(einheit)}
    />
  );
}
