import { useState } from 'react';
import type { SelectProps } from 'antd';
import { useQueryClient } from '@tanstack/react-query';
import { legeAbschnittAn } from '../../api/einsatzabschnitte';
import { einsatzKeys } from '../../api/queryKeys';
import type { Einsatzabschnitt } from '../../api/types';
import { AnlegenFehler, useAnlegenInAuswahl } from '../../components/anlegenInAuswahl';
import { nichtGefundenInhalt } from '../../components/SeitenZustand';
import { Select } from '../../components/Select';

/** Wert des Eintrags „… als Abschnitt anlegen“: keine Abschnitts-ID ist negativ. */
const ANLEGEN = -1;

/** Was die Abschnitts-Query der Auswahl liefert: die Daten und ob ihr Abruf scheiterte. */
interface AbschnittKatalog {
  data: readonly Einsatzabschnitt[] | undefined;
  isError: boolean;
  error: unknown;
}

export type AbschnittWahlProps = Omit<
  SelectProps<number>,
  'value' | 'onChange' | 'options' | 'loading' | 'showSearch' | 'notFoundContent'
> & {
  einsatzId: number;
  abschnitte: AbschnittKatalog;
  /** Recht, im Einsatz einen Abschnitt anzulegen; ohne gibt es keinen Eintrag „… anlegen“. */
  darfAnlegen: boolean;
  value?: number | null;
  onChange?: (wert: number | null) => void;
};

/**
 * Auswahl eines Einsatzabschnitts mit Anlegen an Ort und Stelle (LLH-2410, `frontend/AGENTS.md`,
 * „Eine Verknüpfung steht an beiden Enden“, Punkt 4). Ein Abschnitt ist ein leichtes Ziel: der
 * getippte Name genügt, er entsteht auf oberster Ebene und ist danach gewählt; Leitung,
 * Kurzbezeichnung und Über-Abschnitt kommen auf der Seite der Einsatzabschnitte dazu.
 *
 * Dient dem Feld „Abschnitt“ im Kopf der Einheit (in `InlineAngabe`) und den Formularen „Einheit
 * bilden“ und „Einheit aus Vorlage“ (`Form.Item` reicht `value`/`onChange` herein). Übrige Props
 * gehen unverändert an die Auswahl, etwa `feld` und `popup` der Zeile.
 */
export default function AbschnittWahl({
  einsatzId,
  abschnitte,
  darfAnlegen,
  value,
  onChange,
  placeholder = 'Abschnitt zuordnen',
  ...rest
}: AbschnittWahlProps) {
  const qc = useQueryClient();
  // Ein eben angelegter Abschnitt, bis die Liste ihn liefert (sonst stünde seine Zahl im Feld).
  const [neu, setNeu] = useState<{ id: number; name: string } | null>(null);
  const liste = abschnitte.data ?? [];
  const anlegen = useAnlegenInAuswahl<number, Einsatzabschnitt>({
    sache: 'Abschnitt',
    wert: ANLEGEN,
    darfAnlegen,
    vorhandene: liste.map((a) => a.name),
    anlegen: (name) => legeAbschnittAn(einsatzId, { name }),
    onAngelegt: (a) => {
      setNeu({ id: a.id, name: a.name });
      // Sofort in die Liste, wie „Abschnitt anlegen“ (`AbschnittAnlegenModal`).
      qc.setQueryData<Einsatzabschnitt[]>(einsatzKeys.abschnitte(einsatzId), (alt) =>
        alt && !alt.some((x) => x.id === a.id) ? [...alt, a] : alt,
      );
      void qc.invalidateQueries({ queryKey: einsatzKeys.abschnitte(einsatzId) });
      void qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
      onChange?.(a.id);
    },
  });
  const neuOption =
    neu && !liste.some((a) => a.id === neu.id) ? [{ value: neu.id, label: neu.name }] : [];
  return (
    <>
      <Select<number>
        allowClear
        placeholder={placeholder}
        {...rest}
        value={value ?? undefined}
        loading={anlegen.laeuft}
        showSearch={{ optionFilterProp: 'label', onSearch: anlegen.beiSuche }}
        notFoundContent={nichtGefundenInhalt(abschnitte, {
          kein403: 'Abschnitte nicht freigegeben',
          allgemein: 'Abschnitte konnten nicht geladen werden',
        })}
        onChange={(w) => {
          if (anlegen.waehle(w)) return;
          onChange?.(w ?? null);
        }}
        onOpenChange={(offen) => {
          if (offen) anlegen.raeume();
          rest.onOpenChange?.(offen);
        }}
        options={[
          ...liste.map((a) => ({ value: a.id, label: a.name })),
          ...neuOption,
          ...(anlegen.eintrag ? [anlegen.eintrag] : []),
        ]}
      />
      <AnlegenFehler sache="Abschnitt" fehler={anlegen.fehler} />
    </>
  );
}
