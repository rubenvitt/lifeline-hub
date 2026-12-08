import { useMemo } from 'react';
import type { MaterialArt } from '../api/types';
import { Select } from '../components/Select';
import { Segmentleiste } from '../components/instrument';
import { useMaterialOrtKontext } from '../kraefte/MaterialOrtAngabe';
import { buildOrtOptions } from '../kraefte/materialOrtWahl';
import { ART_OPTIONEN, OHNE_ORT_WERT } from '../kraefte/materialPosten';

/*
 * Felder „Art“ und „Ort“ eines Materialpostens aus einer Nachforderung: „Als Material übernehmen“
 * (LLH-1226) und der Dialog „Eintreffen“ (LLH-2296) teilen sie.
 */

/** Die Segmente „Art“; Gerät oder Verbrauchsgut, Wörter aus `ART_OPTIONEN` (LLH-1224 D1). */
export function ArtFeld({
  value,
  onChange,
}: {
  value?: MaterialArt;
  onChange?: (a: MaterialArt) => void;
}) {
  return (
    <Segmentleiste<MaterialArt>
      beschriftung="Art"
      wert={value ?? 'geraet'}
      onWechsel={(art) => onChange?.(art)}
      optionen={ART_OPTIONEN}
    />
  );
}

/**
 * Die Ort-Auswahl der Materialliste als Formularfeld (D11, LLH-1225 D7): dieselben Optionen
 * ({@link buildOrtOptions}) aus denselben Abrufen. Steht im Dialog, der beim Schließen abbaut
 * (`destroyOnHidden`): die Orte lädt die Seite nur, solange übernommen wird.
 */
export function OrtFeld({
  einsatzId,
  id,
  value,
  onChange,
}: {
  einsatzId: number;
  id?: string;
  value?: string;
  onChange?: (wert: string) => void;
}) {
  const { kontext } = useMaterialOrtKontext(einsatzId, true);
  const optionen = useMemo(() => buildOrtOptions(kontext.quellen), [kontext.quellen]);
  return (
    <Select<string>
      id={id}
      value={value}
      onChange={(v) => onChange?.(v ?? OHNE_ORT_WERT)}
      options={optionen}
    />
  );
}
