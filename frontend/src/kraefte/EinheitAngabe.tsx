import { useRef, useState, type ReactNode } from 'react';
import { Space, theme } from 'antd';
import { useQueryClient } from '@tanstack/react-query';
import { bildeEinheit } from '../api/einheiten';
import { einsatzKeys } from '../api/queryKeys';
import type { Einheit } from '../api/types';
import { AnlegenFehler, useAnlegenInAuswahl } from '../components/anlegenInAuswahl';
import { InlineAngabe } from '../components/InlineAngabe';
import { Select } from '../components/Select';
import { einheitDetailPfad } from '../routing/deeplinks';
import { groupEinheitOptions, type EinheitOption } from './kraeftebaumKern';

/** Auswahlwert für „keine Einheit“; keine Einheit hat eine negative ID. */
const OHNE = -1;
/** Auswahlwert des Eintrags „„…“ als Einheit anlegen“ (LLH-2275). */
const ANLEGEN = -2;

export interface EinheitAngabeProps {
  /** Einsatz: Ziel des Rückverweises auf die Einheit und des Anlegens (LLH-2275). */
  einsatzId: number;
  /** Zeilenkennung für die zugänglichen Namen in einer Liste („Einheit zu Anna“). */
  kennung?: string;
  /** Gespeicherte Einheit (Serverstand); `null` = keine. */
  wert: number | null;
  /** Wählbare Einheiten in Baumfolge mit Pfad und Abschnitt (`buildEinheitOptions`). */
  optionen: readonly EinheitOption[];
  darfSchreiben: boolean;
  /** Zusatz hinter dem Namen, etwa die Marke „Einheitsführer“. */
  marke?: ReactNode;
  /**
   * „Keine Einheit“ als eigene erste Wahl (LLH-1093, design.md D3): das Leeren-Kreuz der Auswahl
   * erscheint am Touchschirm nur beim Zeigen. Ohne Angabe bleibt nur das Kreuz.
   */
  ohneOption?: string;
  /**
   * Übernahme mit neuem UND bisherigem Wert: den Endpunkt wählt der Aufrufer (Zuordnung einer
   * Person, eines Fahrzeugs, eines Materials). Lehnt bei Ablehnung ab, dann bleibt die Auswahl mit
   * dem gewählten Wert offen und der Grund steht an ihr. Erfüllt erst, wenn der neue Wert im Cache
   * steht.
   */
  onSpeichern: (neu: number | null, alt: number | null) => Promise<unknown>;
  /**
   * Darf eine neue Einheit gebildet werden (LLH-2275, Regel „Eine Verknüpfung steht an beiden
   * Enden“, Punkt 4)? Dann bietet die Auswahl zu einem unbekannten Namen „„…“ als Einheit anlegen“
   * an; die neue Einheit ist danach gewählt, „Speichern“ ordnet zu. Ohne Angabe kein Eintrag.
   */
  darfAnlegen?: boolean;
}

/** Wortgrenzen statt `anywhere`; `hyphens` braucht die Sprache am Element oder darüber. */
const NAME_STIL = { overflowWrap: 'break-word', hyphens: 'auto' } as const;

/**
 * Einheit als Inline-Angabe (LLH-1073 D3, geteilt mit LLH-1060/1093): wählen, dann „Speichern“;
 * kein Speichern beim Verlassen, denn ein Fehlgriff schriebe sofort einen ETB-Eintrag. Unverändert
 * sendet nichts (`InlineAngabe`). Die Auswahl zeigt den Pfad („Zug 1 › Staffel A“), gruppiert nach
 * dem Abschnitt der Einheit (`groupEinheitOptions`, „ohne Abschnitt“ zuletzt; ohne jeden
 * Abschnitt flach); der Wert zeigt den Namen. Ohne Schreibrecht steht der Name als Text.
 *
 * Eine Einheit, die nicht in `optionen` steht (Liste noch alt), zeigt kein erfundenes Etikett.
 *
 * Der Name führt auf die Einheit-Ansicht, der Stift daneben öffnet die Auswahl (LLH-2275,
 * `InlineAngabe.verweis`). Fehlt die Einheit, legt die Auswahl sie mit dem getippten Namen an
 * (`darfAnlegen`); bis die Liste sie kennt, steht sie als eigene Option darin.
 */
export default function EinheitAngabe({
  einsatzId,
  kennung,
  wert,
  optionen,
  darfSchreiben,
  marke,
  ohneOption,
  onSpeichern,
  darfAnlegen = false,
}: EinheitAngabeProps) {
  const { token } = theme.useToken();
  const qc = useQueryClient();
  // Die Wahl der offenen Eingabe: das Anlegen läuft außerhalb ihres Renders und wählt danach.
  const waehleRef = useRef<(id: number) => void>(() => {});
  // Eine eben gebildete Einheit, bis die Liste sie liefert (sonst stünde ihre Zahl im Feld).
  const [neu, setNeu] = useState<{ id: number; name: string } | null>(null);
  const anlegen = useAnlegenInAuswahl<number, Einheit>({
    sache: 'Einheit',
    wert: ANLEGEN,
    darfAnlegen: darfSchreiben && darfAnlegen,
    vorhandene: optionen.flatMap((o) => [o.name, o.pfad]),
    anlegen: (name) => bildeEinheit(einsatzId, { name }),
    onAngelegt: (e) => {
      setNeu({ id: e.id, name: e.name });
      void qc.invalidateQueries({ queryKey: einsatzKeys.einheiten(einsatzId) });
      void qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
      waehleRef.current(e.id);
    },
  });
  const aktuell = wert != null ? optionen.find((o) => o.id === wert) : undefined;
  // Kein Umbruch mitten im Wort (Entscheidung 14.10.2026, LLH-1073): der Wertknopf bricht überall
  // (`overflow-wrap: anywhere` aus `wertKnopfStil`), damit lange Freitexte die Zelle nicht
  // sprengen. Ein Einheitsname bricht nur an Wortgrenzen oder mit deutscher Silbentrennung und
  // wird dafür lieber zweizeilig. Nur hier, nicht am geteilten Stil.
  const name = (
    <span style={NAME_STIL} lang="de">
      {aktuell?.name ?? 'nicht geladen'}
    </span>
  );
  const option = (o: EinheitOption) => ({ value: o.id, label: o.pfad });
  const gruppen = groupEinheitOptions(optionen);
  const auswahl =
    gruppen.length > 0
      ? gruppen.map((g) => ({
          // Eigener Raum: die Abschnitts-ID träfe sonst den Wert einer Einheit gleicher Zahl.
          key: `abschnitt:${g.schluessel}`,
          label: g.titel,
          title: g.titel,
          options: g.optionen.map(option),
        }))
      : optionen.map(option);
  const ohne = ohneOption ? [{ value: OHNE, label: ohneOption }] : [];
  const neuOption =
    neu && !optionen.some((o) => o.id === neu.id) ? [{ value: neu.id, label: neu.name }] : [];
  const anlegenOption = anlegen.eintrag ? [anlegen.eintrag] : [];
  return (
    <InlineAngabe<number | null>
      etikett="Einheit"
      kennung={kennung}
      wert={wert}
      anzeige={
        marke ? (
          <Space size={token.marginXS} wrap>
            {name}
            {marke}
          </Space>
        ) : (
          name
        )
      }
      leer={(w) => w == null}
      darfSchreiben={darfSchreiben}
      verweis={wert != null ? einheitDetailPfad(einsatzId, wert) : undefined}
      onSpeichern={(gewaehlt) => onSpeichern(gewaehlt, wert)}
      onSchliessen={anlegen.raeume}
      eingabe={({ feld, value, onChange, popup }) => {
        waehleRef.current = (id) => onChange(id);
        return (
          <>
            <Select<number>
              {...feld}
              {...popup}
              value={value ?? (ohneOption ? OHNE : undefined)}
              allowClear
              placeholder="ohne Einheit"
              loading={anlegen.laeuft}
              showSearch={{ optionFilterProp: 'label', onSearch: anlegen.beiSuche }}
              onChange={(v) => {
                if (anlegen.waehle(v)) return;
                onChange(v == null || v === OHNE ? null : v);
              }}
              options={[...ohne, ...auswahl, ...neuOption, ...anlegenOption]}
              popupMatchSelectWidth={false}
              style={{ width: '100%', minWidth: 0 }}
            />
            <AnlegenFehler sache="Einheit" fehler={anlegen.fehler} />
          </>
        );
      }}
    />
  );
}
