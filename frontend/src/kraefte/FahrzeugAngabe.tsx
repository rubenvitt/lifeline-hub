import { useRef, useState } from 'react';
import { Space, theme } from 'antd';
import { useQueryClient } from '@tanstack/react-query';
import { disponiereAdhoc } from '../api/einsatzFahrzeuge';
import { einsatzKeys } from '../api/queryKeys';
import type { Einheit, EinsatzFahrzeug } from '../api/types';
import { AnlegenFehler, useAnlegenInAuswahl } from '../components/anlegenInAuswahl';
import { InlineAngabe } from '../components/InlineAngabe';
import { Select } from '../components/Select';
import { fahrzeugePfad } from '../routing/deeplinks';
import { Kennung } from '../components/instrument';
import { buildFahrzeugOptions, isFremdesFahrzeug } from './einteilungKern';
import { Marke } from '../components/instrument/Marke';

/** Auswahlwert des Eintrags „„…“ als Fahrzeug anlegen“ (LLH-2275); kein Fahrzeug ist negativ. */
const ANLEGEN = -2;

export interface FahrzeugAngabeProps {
  /** Einsatz: Ziel des Rückverweises auf das Fahrzeug und des Anlegens (LLH-2275). */
  einsatzId: number;
  /** Zeilenkennung für die zugänglichen Namen in einer Liste („Fahrzeug zu Anna“). */
  kennung?: string;
  /** Fahrzeug der Person (Serverstand); `null` = keins. */
  wert: number | null;
  /** Einheit der Person: ihre Fahrzeuge stehen in der Auswahl vorn. */
  einheitId: number | null;
  /** Aktive Fahrzeuge des Einsatzes. */
  fahrzeuge: readonly EinsatzFahrzeug[];
  /** Für den Namen der eigenen Einheit im Gruppenkopf der Auswahl. */
  einheiten: readonly Pick<Einheit, 'id' | 'name'>[];
  darfSchreiben: boolean;
  /** Übernahme wie bei `EinheitAngabe`: neuer und bisheriger Wert, Endpunkt beim Aufrufer. */
  onSpeichern: (neu: number | null, alt: number | null) => Promise<unknown>;
  /**
   * Darf ein Ad-hoc-Fahrzeug disponiert werden (Freigabe Fahrzeuge, LLH-2275 Punkt 4)? Dann bietet
   * die Auswahl zu einem unbekannten Funkrufnamen „„…“ als Fahrzeug anlegen“ an; das Fahrzeug ist
   * danach gewählt, „Speichern“ setzt die Person darauf. Ohne Angabe kein Eintrag.
   */
  darfAnlegen?: boolean;
}

/**
 * Fahrzeug einer Person als Inline-Angabe (LLH-1060 D4/D5): wählen, dann „Speichern“. Einheit und
 * Fahrzeug bleiben unabhängig — fährt die Person auf dem Fahrzeug einer anderen Einheit, trägt der
 * Wert die neutrale Marke „andere Einheit“ (Kennzeichnung ohne Status, `Tag` ohne Farbe). Die
 * Auswahl stellt die Fahrzeuge der eigenen Einheit voran. Funkrufnamen in Mono.
 *
 * Der Funkrufname führt auf die Fahrzeugliste mit dieser Zeile, der Stift daneben öffnet die
 * Auswahl (LLH-2275, `InlineAngabe.verweis`). Fehlt das Fahrzeug, disponiert die Auswahl es ad hoc
 * mit dem getippten Funkrufnamen (`darfAnlegen`).
 */
export default function FahrzeugAngabe({
  einsatzId,
  kennung,
  wert,
  einheitId,
  fahrzeuge,
  einheiten,
  darfSchreiben,
  onSpeichern,
  darfAnlegen = false,
}: FahrzeugAngabeProps) {
  const { token } = theme.useToken();
  const qc = useQueryClient();
  // Die Wahl der offenen Eingabe: das Anlegen läuft außerhalb ihres Renders und wählt danach.
  const waehleRef = useRef<(id: number) => void>(() => {});
  // Ein eben disponiertes Fahrzeug, bis die Liste es liefert.
  const [neu, setNeu] = useState<{ id: number; funkrufname: string } | null>(null);
  const anlegen = useAnlegenInAuswahl<number, EinsatzFahrzeug>({
    sache: 'Fahrzeug',
    wert: ANLEGEN,
    darfAnlegen: darfSchreiben && darfAnlegen,
    vorhandene: fahrzeuge.map((f) => f.funkrufname ?? ''),
    anlegen: (funkrufname) => disponiereAdhoc(einsatzId, { funkrufname }),
    onAngelegt: (f) => {
      setNeu({ id: f.id, funkrufname: f.funkrufname ?? '' });
      void qc.invalidateQueries({ queryKey: einsatzKeys.fahrzeuge(einsatzId) });
      void qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
      waehleRef.current(f.id);
    },
  });
  const aktuell = wert != null ? fahrzeuge.find((f) => f.id === wert) : undefined;
  const fremd = aktuell ? isFremdesFahrzeug(aktuell, { einheit_id: einheitId }) : false;
  const eigeneEinheit = einheitId != null ? einheiten.find((e) => e.id === einheitId) : undefined;
  const optionen = buildFahrzeugOptions(fahrzeuge, eigeneEinheit ?? null);
  const neuOption =
    neu && !fahrzeuge.some((f) => f.id === neu.id)
      ? [{ value: neu.id, label: neu.funkrufname }]
      : [];
  const anlegenOption = anlegen.eintrag ? [anlegen.eintrag] : [];
  return (
    <InlineAngabe<number | null>
      etikett="Fahrzeug"
      kennung={kennung}
      wert={wert}
      anzeige={
        <Space size={token.marginXS} wrap>
          {/* Der Funkrufname ist eine Kennung (Mono, ADR-0094); fehlt er, steht das Wort in Text. */}
          {aktuell?.funkrufname ? (
            <Kennung>{aktuell.funkrufname}</Kennung>
          ) : (
            <span>nicht geladen</span>
          )}
          {fremd && <Marke>andere Einheit</Marke>}
        </Space>
      }
      leer={(w) => w == null}
      darfSchreiben={darfSchreiben}
      verweis={wert != null ? fahrzeugePfad(einsatzId, { fahrzeug: wert }) : undefined}
      onSpeichern={(gewaehlt) => onSpeichern(gewaehlt, wert)}
      onSchliessen={anlegen.raeume}
      eingabe={({ feld, value, onChange, popup }) => {
        waehleRef.current = (id) => onChange(id);
        return (
          <>
            <Select<number | null>
              {...feld}
              {...popup}
              value={value ?? undefined}
              allowClear
              placeholder="ohne Fahrzeug"
              loading={anlegen.laeuft}
              showSearch={{ optionFilterProp: 'label', onSearch: anlegen.beiSuche }}
              onChange={(v) => {
                if (anlegen.waehle(v)) return;
                onChange(v ?? null);
              }}
              options={[...optionen, ...neuOption, ...anlegenOption]}
              popupMatchSelectWidth={false}
              style={{ width: '100%', minWidth: 0 }}
            />
            <AnlegenFehler sache="Fahrzeug" fehler={anlegen.fehler} />
          </>
        );
      }}
    />
  );
}
