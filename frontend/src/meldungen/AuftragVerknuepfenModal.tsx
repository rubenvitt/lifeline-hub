import { Form, Select } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { listeAuftraege } from '../api/auftraege';
import { einsatzKeys } from '../api/queryKeys';
import type { Auftrag, Meldung } from '../api/types';
import { ErfassungsModal, type Speicherung } from '../components/Erfassung';
import { Feld } from '../components/instrument';
import { pflicht } from '../components/pflichtRegel';

/** Offen heißt hier: noch nicht vollzogen, abgenommen oder aufgehoben. */
const OFFEN = new Set<Auftrag['bearbeitungsstatus']>(['offen', 'in_arbeit']);

/**
 * Die Aufträge, mit denen sich eine Meldung verknüpfen lässt (LLH-2411): nicht aufgehoben und
 * noch ohne Meldung, denn ein Auftrag hat höchstens eine. Offene zuerst, dann zuletzt erteilte,
 * bei Gleichstand die höhere Kennung. Rein, für den Test exportiert.
 */
export function waehlbareAuftraege(liste: readonly Auftrag[]): Auftrag[] {
  return liste
    .filter((a) => a.bearbeitungsstatus !== 'aufgehoben' && a.meldung_id == null)
    .sort((a, b) => {
      const offenA = OFFEN.has(a.bearbeitungsstatus);
      if (offenA !== OFFEN.has(b.bearbeitungsstatus)) return offenA ? -1 : 1;
      const zeit = b.erteilt_at.localeCompare(a.erteilt_at);
      return zeit !== 0 ? zeit : b.id - a.id;
    });
}

/** „#4 Sandsäcke füllen · 2. Zug“: Kennung, Text, Empfänger — woran man den Auftrag erkennt. */
function auftragEtikett(a: Auftrag): string {
  const kennung = a.lfd_nr != null ? `#${a.lfd_nr} ` : '';
  const empfaenger = a.empfaenger.map((e) => e.snap_anzeige).join(', ');
  return `${kennung}${a.auftrag_text}${empfaenger ? ` · ${empfaenger}` : ''}`;
}

interface FormWerte {
  task_id?: number;
}

interface Props {
  offen: boolean;
  einsatzId: number;
  meldung: Meldung | null;
  senden: boolean;
  onAbbrechen: () => void;
  /**
   * Verknüpfen. **Muss bei Ablehnung ablehnen** (`mutateAsync`): eine Ablehnung (409, 422) steht
   * im Dialog, die Auswahl bleibt. Geschlossen wird im `onSuccess` des Aufrufers.
   */
  onVerknuepfen: (taskId: number) => Promise<unknown>;
  /** Die Verknüpfen-Mutation: ihr Fehler steht im Dialog (LFH-1077). */
  speicherung?: Speicherung;
}

/**
 * „Mit Auftrag verknüpfen …“ an einer Meldung (LLH-2411, Regel „Eine Verknüpfung steht an beiden
 * Enden“, `frontend/AGENTS.md`): ein bestehender Auftrag wird ihr Bezug, ohne einen neuen zu
 * erteilen. Die Auswahl liest die Vollliste der Aufträge (derselbe Cache wie Überblick und
 * Sprungpalette) und zeigt nur, was der Server annähme.
 */
export default function AuftragVerknuepfenModal(props: Props) {
  // Je Meldung ein eigenes Formular, wie „In die Lage übernehmen“ (Review LLH-2010).
  return <VerknuepfenDialog key={props.meldung?.id ?? 'ohne'} {...props} />;
}

function VerknuepfenDialog({
  offen,
  einsatzId,
  meldung,
  senden,
  onAbbrechen,
  onVerknuepfen,
  speicherung,
}: Props) {
  const [form] = Form.useForm<FormWerte>();
  const query = useQuery({
    queryKey: einsatzKeys.auftraege(einsatzId),
    queryFn: () => listeAuftraege(einsatzId),
    enabled: offen,
  });
  const optionen = useMemo(
    () =>
      waehlbareAuftraege(query.data ?? []).map((a) => ({ value: a.id, label: auftragEtikett(a) })),
    [query.data],
  );
  const titel = meldung?.lfd_nr != null ? `Meldung #${meldung.lfd_nr}` : 'Meldung';

  return (
    <ErfassungsModal<FormWerte>
      offen={offen}
      titel={`${titel} mit Auftrag verknüpfen`}
      form={form}
      breite={520}
      initialValues={{}}
      erfassenText="Verknüpfen"
      laeuft={senden}
      speicherung={speicherung}
      speicherFehlerTitel="Nicht verknüpft"
      onErfassen={(w) =>
        w.task_id != null ? onVerknuepfen(w.task_id) : Promise.reject(new Error('Kein Auftrag'))
      }
      // Geschlossen hat der Aufrufer schon in seinem `onSuccess`.
      onFertig={() => {}}
      onAbbrechen={onAbbrechen}
    >
      <Feld name="task_id" label="Auftrag" rules={[pflicht('Auftrag')]} abstand="ohne">
        <Select
          showSearch
          optionFilterProp="label"
          options={optionen}
          loading={query.isLoading}
          placeholder="Auftrag wählen"
          notFoundContent={query.isLoading ? 'Lädt …' : 'Kein Auftrag ohne Meldung'}
        />
      </Feld>
    </ErfassungsModal>
  );
}
