import { useEffect, useMemo, useState } from 'react';
import { Collapse, Input, Tooltip } from 'antd';
import { serializeAnySpec } from '@einsatzzeichen/core/exact';
import type { AnySpec, SymbolKind, SymbolSpec } from '@einsatzzeichen/schema';
import { Select } from '../../components/Select';
import type { FreiesZeichenUpdate } from '../../api/types';
import { FELD_KLASSE, Stapel, Textstufe, useRollen } from '../../components/instrument';
import {
  Farbfeld,
  KACHEL_BILD,
  Raster,
  ZeichenAufPlatte,
  kachelFarben,
  kachelStil,
  type RasterEintrag,
} from './zeichenKachel';
import { freiesZeichen } from '../../zeichen/freiesZeichen';
import { abonniereZuletztVerwendet, leseZuletztVerwendet } from './zuletztVerwendet';
import {
  detailOptionen,
  detailVon,
  grundzeichenOptionen,
  grundzeichenVon,
  KEINE_DETAILS,
  leseEntwurf,
  mitDetail,
  mitGrundzeichen,
  mitSymbol,
  symbolOptionen,
  symbolVon,
  zeichenName,
  type DetailAchse,
} from './zeichenWahl';

/**
 * Der Entwurf im Picker: wie {@link FreiesZeichenUpdate}, aber `zeichen_spec` darf `null` sein —
 * „Kein Grundzeichen“ ohne gewähltes Symbol ist noch kein Zeichen. Platzieren, Setzen und das
 * Speichern im Inspector warten dann, bis ein Symbol gewählt ist ({@link hatZeichen}).
 */
export type ZeichenEntwurf = Omit<FreiesZeichenUpdate, 'zeichen_spec'> & {
  zeichen_spec: string | null;
};

/** Trägt der Entwurf ein Zeichen? Nur dann darf er platziert oder gespeichert werden. */
export function hatZeichen(entwurf: ZeichenEntwurf): entwurf is FreiesZeichenUpdate {
  return entwurf.zeichen_spec != null;
}

export interface FreiesZeichenPickerProps {
  /** Der Entwurf: das Zeichen als `zeichen_spec` (`serializeAnySpec`), dazu die Bezeichnung. */
  wert: ZeichenEntwurf;
  onChange: (entwurf: ZeichenEntwurf) => void;
  /**
   * Enter im Picker: auf einer Kachel, in einem Suchfeld und in der Bezeichnung. Ohne diesen
   * Callback (Inspector) sendet Enter nichts — das Platzieren gehört der Leiste. Ein Entwurf ohne
   * Zeichen wird nie gesendet.
   *
   * Der Callback bringt die Spec mit: die Bezeichnung wird erst beim Verlassen übernommen, und eine
   * per Enter gewählte Kachel steht in derselben Runde noch nicht im State des Aufrufers.
   */
  onAbsenden?: (spec: FreiesZeichenUpdate) => void;
  /**
   * Fokus beim Einhängen ins Grundzeichen-Suchfeld, Vorgabe an (wer die Leiste öffnet, will
   * tippen). Der Inspector setzt `false`: er hängt beim Marker-Klick ein und verschluckte sonst die
   * nächste Tastatureingabe auf der Karte.
   */
  autoFokus?: boolean;
  /**
   * Feld „Bezeichnung“ unter „Details“, Vorgabe an. Ohne (Zeichenbegriffe der Stammdaten, LLH-2579)
   * geht es nur um das Zeichen: Kürzel und Name trägt das Formular drumherum.
   */
  mitBezeichnung?: boolean;
}

export {
  KACHEL_BILD,
  ZeichenAufPlatte,
  ganzeReihenHoehe,
  kachelFarben,
  kachelStil,
} from './zeichenKachel';

/** Kantenlänge der großen Vorschau. */
const VORSCHAU_BILD = 56;

/** Hinweis in der Vorschau, solange „Kein Grundzeichen“ noch kein Symbol trägt. */
export const OHNE_ZEICHEN_HINWEIS = 'Symbol wählen';

/** Die Auswahlen unter „Details“ in ihrer Reihenfolge — vom Träger zum Beiwerk. */
const DETAIL_ACHSEN: { achse: Exclude<DetailAchse, 'farbe'>; label: string }[] = [
  { achse: 'organisation', label: 'Organisation' },
  { achse: 'fachaufgabe', label: 'Fachaufgabe' },
  { achse: 'einheit', label: 'Einheit' },
];

/**
 * Controlled Editor eines freien taktischen Zeichens aus dem Vokabular von @einsatzzeichen (LFH-836,
 * design.md D7): Bild-Raster mit Suche, „zuletzt verwendet" und Enter-Weg. Kein `<Form>`: das
 * Absenden gehört der Leiste.
 *
 * „Kein Grundzeichen“ ohne gewähltes Symbol ist noch kein Zeichen: der Picker meldet einen Entwurf
 * ohne Zeichen (`zeichen_spec: null`). Die Vorschau zeigt dann „Symbol wählen“, Enter sendet nichts,
 * und der Aufrufer sperrt Platzieren bzw. Speichern ({@link hatZeichen}), bis ein Symbol gewählt ist.
 */
export default function FreiesZeichenPicker({
  wert,
  onChange,
  onAbsenden,
  autoFokus = true,
  mitBezeichnung = true,
}: FreiesZeichenPickerProps) {
  const { token, rollen } = useRollen();
  const [zuletzt, setZuletzt] = useState(leseZuletztVerwendet);

  // Geschrieben wird an der Platzier-Stelle (`useKartenInteraktion`); ohne das Signal zeigte ein
  // montierter Picker den Stand vom Einhängen.
  useEffect(() => abonniereZuletztVerwendet(() => setZuletzt(leseZuletztVerwendet())), []);

  /** Das gewählte Zeichen; `null` nach „Kein Grundzeichen“, solange kein Symbol gewählt ist. */
  const entwurf = useMemo(
    () => (wert.zeichen_spec == null ? null : leseEntwurf(wert.zeichen_spec)),
    [wert.zeichen_spec],
  );
  const grundzeichen: SymbolKind | null = entwurf ? grundzeichenVon(entwurf) : null;
  const koerper = grundzeichen ? (entwurf as SymbolSpec) : null;

  // Das Vokabular zeichnet jeden Kandidaten probeweise (D7): Optionen je Entwurfsstand gemerkt.
  const gzEintraege = useMemo<RasterEintrag[]>(
    () => [{ id: null, label: 'Kein Grundzeichen' }, ...grundzeichenOptionen()],
    [],
  );
  const symbolEintraege = useMemo<RasterEintrag[]>(
    () =>
      koerper
        ? [{ id: null, label: 'Kein Symbol' }, ...symbolOptionen(koerper)]
        : symbolOptionen(null),
    [koerper],
  );
  // Ohne Grundzeichen (auch „Kein Grundzeichen“ vor der Symbolwahl) nur die Bezeichnung.
  const details = useMemo(() => (koerper ? detailOptionen(koerper) : KEINE_DETAILS), [koerper]);
  const vorschau = useMemo(
    () =>
      wert.zeichen_spec == null ? null : freiesZeichen({ zeichen_spec: wert.zeichen_spec }).drawing,
    [wert.zeichen_spec],
  );

  const mitSpec = (spec: AnySpec): FreiesZeichenUpdate => ({
    ...wert,
    zeichen_spec: serializeAnySpec(spec),
  });
  const melde = onChange;

  /**
   * Übernimmt eine Spec und sendet sie — dieselbe frische Spec an beide, weil der Aufrufer seinen
   * State in dieser Runde noch nicht hat.
   */
  const uebernimmUndSende = (spec: FreiesZeichenUpdate) => {
    if (!onAbsenden) return;
    melde(spec);
    onAbsenden(spec);
  };

  /** Der Entwurf nach einer Grundzeichen-Kachel; `null` heißt „Kein Grundzeichen“ (noch kein Zeichen). */
  const nachGrundzeichen = (id: string | null): FreiesZeichenUpdate | null => {
    if (id == null) return null;
    // Nach „Kein Grundzeichen“ beginnt ein neues Grundzeichen von vorn.
    return mitSpec(
      entwurf ? mitGrundzeichen(entwurf, id as SymbolKind) : { kind: id as SymbolKind },
    );
  };
  /** „Kein Grundzeichen“ an einem Körper: noch kein Zeichen. Ein freistehendes bleibt, wie es ist. */
  const waehleGrundzeichen = (id: string | null) => {
    const neu = nachGrundzeichen(id);
    if (neu) melde(neu);
    else if (koerper) melde({ ...wert, zeichen_spec: null });
  };

  const nachSymbol = (id: string | null): FreiesZeichenUpdate | null => {
    // Ohne Körper ist das Symbol das ganze Zeichen (freistehend).
    const spec = mitSymbol(
      koerper ?? (entwurf && grundzeichenVon(entwurf) === null ? entwurf : null),
      id,
    );
    return spec ? mitSpec(spec) : null;
  };

  /**
   * Ein Griff in die Leiste tauscht das Zeichen, nicht die Platzierung: Name und Ansichts-Bindung
   * bleiben.
   */
  const uebernimm = (zeichenSpec: string) => melde({ ...wert, zeichen_spec: zeichenSpec });

  const mitLabel = (roh: string): ZeichenEntwurf => ({ ...wert, label: roh.trim() || null });

  /**
   * Die Bezeichnung ist kontrolliert, mit eigenem Tipp-Merker: das Feld folgt `wert.label`, solange
   * nicht getippt wird, und übernommen wird nur Getipptes — ein `defaultValue` zeigte nach einer
   * fremden Änderung den alten Namen und schriebe ihn beim Verlassen zurück. Kein
   * `key={wert.label}`: der Remount verwürfe gerade Getipptes.
   *
   * Übernommen wird erst beim Verlassen, nicht je Anschlag.
   */
  const [bezeichnung, setBezeichnung] = useState(wert.label ?? '');
  const [bezeichnungGetippt, setBezeichnungGetippt] = useState(false);
  if (!bezeichnungGetippt && bezeichnung !== (wert.label ?? '')) setBezeichnung(wert.label ?? '');
  const bezeichnungUebernehmen = (): ZeichenEntwurf | null => {
    setBezeichnungGetippt(false);
    const spec = mitLabel(bezeichnung);
    return spec.label !== (wert.label ?? null) ? spec : null;
  };

  const leistenKnopf = { ...kachelStil(token), ...kachelFarben(rollen, false) };
  const farbOptionen = details.farbe;

  return (
    <div data-lfh="zeichen-picker">
      <Stapel abstand="xs">
        <div
          style={{
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            minHeight: VORSCHAU_BILD,
          }}
          aria-label="Vorschau"
        >
          {vorschau ? (
            <ZeichenAufPlatte drawing={vorschau} size={VORSCHAU_BILD} />
          ) : (
            <Textstufe ton="gedaempft">{OHNE_ZEICHEN_HINWEIS}</Textstufe>
          )}
        </div>

        {zuletzt.length > 0 && (
          <Stapel
            role="group"
            aria-label="Zuletzt verwendet"
            richtung="zeile"
            umbruch
            abstand="xxs"
          >
            {zuletzt.map((z) => {
              const name = zeichenName(leseEntwurf(z));
              return (
                /* Name als `aria-label` samt Tooltip: sechs ausgeschriebene DV-102-Namen sprengten
                 die Leiste. Die kanonische Spec ist der Schlüssel (die Leiste ist entdoppelt). */
                <Tooltip key={z} title={name}>
                  <button
                    type="button"
                    aria-label={name}
                    onClick={() => uebernimm(z)}
                    style={leistenKnopf}
                  >
                    <ZeichenAufPlatte
                      drawing={freiesZeichen({ zeichen_spec: z }).drawing}
                      size={KACHEL_BILD}
                    />
                  </button>
                </Tooltip>
              );
            })}
          </Stapel>
        )}

        <Raster
          gruppenName="Grundzeichen"
          suchName="Grundzeichen suchen"
          autoFocus={autoFokus}
          eintraege={gzEintraege}
          gewaehlt={grundzeichen}
          onWaehle={waehleGrundzeichen}
          onWaehleUndSende={
            onAbsenden
              ? (id) => {
                  const neu = nachGrundzeichen(id);
                  if (neu) uebernimmUndSende(neu);
                  // „Kein Grundzeichen“: ein schon freistehendes Zeichen gilt, sonst nur wählen.
                  else if (hatZeichen(wert) && !koerper) uebernimmUndSende(wert);
                  else waehleGrundzeichen(id);
                }
              : undefined
          }
        />

        {symbolEintraege.some((e) => e.id != null) && (
          <Raster
            gruppenName="Symbol"
            suchName="Symbol suchen"
            eintraege={symbolEintraege}
            gewaehlt={entwurf ? symbolVon(entwurf) : null}
            onWaehle={(id) => {
              const neu = nachSymbol(id);
              if (neu) melde(neu);
            }}
            onWaehleUndSende={
              onAbsenden
                ? (id) => {
                    const neu = nachSymbol(id);
                    if (neu) uebernimmUndSende(neu);
                  }
                : undefined
            }
          />
        )}

        <Collapse
          ghost
          items={[
            {
              key: 'details',
              label: 'Details',
              // Ohne `forceRender` stünden die Felder erst beim Aufklappen im Baum — die Zählung
              // „offen liegen nur zwei" wäre trivial.
              forceRender: true,
              children: (
                <div data-lfh="zeichen-details">
                  {/* `FELD_KLASSE` streckt die Auswahlen auf die volle Breite. */}
                  <Stapel abstand="xs" className={FELD_KLASSE}>
                    {DETAIL_ACHSEN.map(({ achse, label }) =>
                      details[achse].length > 0 ? (
                        <Select
                          key={achse}
                          aria-label={label}
                          allowClear
                          placeholder={label}
                          value={(koerper && detailVon(koerper, achse)) ?? undefined}
                          options={details[achse]}
                          onChange={(v?: string) =>
                            melde(mitSpec(mitDetail(koerper!, achse, v ?? null)))
                          }
                        />
                      ) : null,
                    )}

                    {/* Farbe nur aus der Palette und nur, wo das Zeichen eine Füllung trägt (D6). */}
                    {farbOptionen.length > 0 && (
                      <Select
                        aria-label="Farbe"
                        allowClear
                        placeholder="Farbe"
                        value={(koerper && detailVon(koerper, 'farbe')) ?? undefined}
                        options={farbOptionen}
                        optionRender={(o) => (
                          <span>
                            <Farbfeld farbe={o.data.farbe} rand={rollen.steuerRahmen} />
                            {o.data.label}
                          </span>
                        )}
                        labelRender={(o) => {
                          const option = farbOptionen.find((f) => f.value === o.value);
                          return option ? (
                            <span>
                              <Farbfeld farbe={option.farbe} rand={rollen.steuerRahmen} />
                              {option.label}
                            </span>
                          ) : (
                            o.label
                          );
                        }}
                        onChange={(v?: string) =>
                          melde(mitSpec(mitDetail(koerper!, 'farbe', v ?? null)))
                        }
                      />
                    )}

                    {mitBezeichnung && (
                      <Input
                        aria-label="Bezeichnung"
                        placeholder="Bezeichnung"
                        value={bezeichnung}
                        onChange={(e) => {
                          setBezeichnung(e.target.value);
                          setBezeichnungGetippt(true);
                        }}
                        onBlur={() => {
                          if (!bezeichnungGetippt) return;
                          const spec = bezeichnungUebernehmen();
                          if (spec) onChange(spec);
                        }}
                        onPressEnter={() => {
                          const geaendert = bezeichnungUebernehmen();
                          const stand = geaendert ?? wert;
                          // Mit `onAbsenden` (Leiste) platziert Enter; ohne (Inspector) oder ohne
                          // Zeichen übernimmt es nur den getippten Namen.
                          if (onAbsenden && hatZeichen(stand)) uebernimmUndSende(stand);
                          else if (geaendert) onChange(geaendert);
                        }}
                      />
                    )}
                  </Stapel>
                </div>
              ),
            },
          ]}
        />
      </Stapel>
    </div>
  );
}
