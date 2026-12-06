import { AutoComplete } from 'antd';
import { useMemo } from 'react';
import { AnlegenFehler, useAnlegenInAuswahl } from '../components/anlegenInAuswahl';
import { teilwortSuche } from '../components/teilwortSuche';
import { NACHFORDERUNG_ZIEL_TEXT_MAX } from '../api/eingabegrenzen';
import { zielOptionen, type ZielAbschnitt, type ZielRaum } from './zielVorschlaege';

/** Wert des Eintrags „… anlegen“: kein Name, den jemand tippt oder ein Raum trägt. */
const ANLEGEN_RAUM = '\u0000raum-anlegen';
const SACHE = 'Bereitstellungsraum';

/**
 * „Wohin“ einer Nachforderung (LLH-1089 D5) mit „„‹Name›“ als Bereitstellungsraum anlegen“
 * (LLH-2412, `frontend/AGENTS.md`, „Eine Verknüpfung steht an beiden Enden“, Punkt 4). Das Feld
 * trägt weiter den Namen; erst beim Absenden wird daraus Raum, Abschnitt oder Freitext
 * (`zielAusText`). Freitext bleibt erlaubt, der Eintrag ist nur ein Angebot: ein getippter Name,
 * den es nicht gibt, würde sonst still Freitext.
 *
 * Nur Bereitstellungsräume, keine Abschnitte (Entscheidung 05.12.2026). Angelegt wird mit dem
 * Namen allein; `onRaumAnlegen` kehrt erst zurück, wenn die Liste der Räume den neuen kennt, damit
 * das Absenden ihn als Ziel auflöst. Ohne `onRaumAnlegen` (kein Recht) kein Eintrag.
 */
export default function WohinFeld({
  value,
  onChange,
  raeume,
  abschnitte,
  onRaumAnlegen,
  placeholder,
}: {
  value?: string;
  onChange?: (wert: string) => void;
  raeume: readonly ZielRaum[];
  abschnitte: readonly ZielAbschnitt[];
  onRaumAnlegen?: ((name: string) => Promise<unknown>) | null;
  placeholder?: string;
}) {
  const gruppen = useMemo(() => zielOptionen(raeume, abschnitte), [raeume, abschnitte]);
  const vorhandene = useMemo(
    () => gruppen.flatMap((g) => g.options.map((o) => o.label)),
    [gruppen],
  );
  const anlegen = useAnlegenInAuswahl<string, unknown>({
    sache: SACHE,
    wert: ANLEGEN_RAUM,
    darfAnlegen: onRaumAnlegen != null,
    vorhandene,
    anlegen: (name) => onRaumAnlegen!(name),
    onAngelegt: (_neu, name) => onChange?.(name),
  });
  const optionen = anlegen.eintrag
    ? [...gruppen, { value: anlegen.eintrag.value, label: anlegen.eintrag.label }]
    : gruppen;
  return (
    <>
      <AutoComplete
        aria-label="Wohin"
        value={value}
        options={optionen}
        showSearch={teilwortSuche}
        allowClear
        placeholder={placeholder}
        maxLength={NACHFORDERUNG_ZIEL_TEXT_MAX}
        onSearch={anlegen.beiSuche}
        onChange={(wert: string | undefined) => {
          // Der Eintrag „… anlegen“ kommt nie ins Feld: dort steht weiter der getippte Name.
          if (anlegen.waehle(wert)) return;
          anlegen.raeume();
          onChange?.(wert ?? '');
        }}
      />
      <AnlegenFehler sache={SACHE} fehler={anlegen.fehler} />
    </>
  );
}
