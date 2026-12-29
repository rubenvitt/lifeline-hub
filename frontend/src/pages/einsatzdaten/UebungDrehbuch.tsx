import { useId, useState, type ReactNode } from 'react';
import { Button, Switch } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { uebungszeit } from '../../anzeige/dauer';
import {
  aendereBesetzung,
  ladeBesetzung,
  ladeDrehbuchAuswahl,
  setzeGespielt,
  setzeSprachmodell,
} from '../../api/drehbuch';
import { listeEinheiten } from '../../api/einheiten';
import { listeUhs } from '../../api/einsatzUhs';
import { einsatzKeys } from '../../api/queryKeys';
import type {
  DrehbuchKopf,
  Rollenart,
  UebungAnzeige,
  UebungRolle,
  Zuordnung,
} from '../../api/types';
import {
  Knopfreihe,
  monoStil,
  Segmentleiste,
  Stapel,
  Textstufe,
} from '../../components/instrument';
import { Select } from '../../components/Select';
import { SpeicherFehler } from '../../components/SpeicherHinweis';
import { IconChevronRechts, IconChevronRunter } from '../../icons';
import { STELLENART } from '../../stammdaten/drehbuch/drehbuchText';

/** Eine Rolle mit ihrer Stelle im Formular; `null` heißt: noch keine gewählt. */
type Wahl = Record<string, number | null>;

interface RolleZeile {
  role: string;
  kind: Rollenart;
  suggest?: string | null;
}

const gleich = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Stellen des Einsatzes, auf die Rollen eines Drehbuchs fallen können. */
function useStellen(einsatzId: number, aktiv: boolean) {
  const einheiten = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
    enabled: aktiv,
  });
  const uhs = useQuery({
    queryKey: einsatzKeys.uhs(einsatzId),
    queryFn: () => listeUhs(einsatzId),
    enabled: aktiv,
  });
  return {
    einheiten: (einheiten.data ?? [])
      .filter((e) => e.aufgeloest_at == null)
      .map((e) => ({ value: e.id, label: e.name })),
    uhs: (uhs.data ?? [])
      .filter((u) => u.storniert_at == null)
      .map((u) => ({ value: u.id, label: u.bezeichnung })),
  };
}

type Stellen = ReturnType<typeof useStellen>;

/** Vorschlag: die Stelle, deren Name dem Vorschlag oder dem Namen der Rolle gleicht. */
function vorschlag(cast: readonly RolleZeile[], stellen: Stellen): Wahl {
  const wahl: Wahl = {};
  const vergeben = new Set<string>();
  for (const r of cast) {
    if (r.kind === 'leitstelle') continue;
    const liste = r.kind === 'uhs' ? stellen.uhs : stellen.einheiten;
    const treffer = liste.find(
      (s) =>
        !vergeben.has(`${r.kind}:${s.value}`) &&
        (gleich(s.label, r.suggest ?? '') || gleich(s.label, r.role)),
    );
    wahl[r.role] = treffer?.value ?? null;
    if (treffer) vergeben.add(`${r.kind}:${treffer.value}`);
  }
  return wahl;
}

/** Die erste Rolle ohne Stelle als Satz, sonst `null`. */
function fehlt(cast: readonly RolleZeile[], wahl: Wahl): string | null {
  const r = cast.find((r) => r.kind !== 'leitstelle' && wahl[r.role] == null);
  if (!r) return null;
  return `Der Rolle „${r.role}“ fehlt ${r.kind === 'uhs' ? 'eine UHS' : 'eine Einheit'}`;
}

function zuordnung(cast: readonly RolleZeile[], wahl: Wahl): Zuordnung[] {
  return cast.map((r) =>
    r.kind === 'uhs'
      ? { role: r.role, uhs_id: wahl[r.role] ?? undefined }
      : r.kind === 'einheit'
        ? { role: r.role, unit_id: wahl[r.role] ?? undefined }
        : { role: r.role },
  );
}

/** Zeilen „Rolle · Stellenart · Stelle“; ohne `onChange` nur zur Ansicht. */
function ZuordnungZeilen({
  cast,
  wahl,
  stellen,
  onChange,
  disabled,
  schmal = false,
  zusatz,
}: {
  cast: readonly RolleZeile[];
  wahl: Wahl;
  stellen: Stellen;
  onChange?: (w: Wahl) => void;
  disabled?: boolean;
  /** Schmale Spalte (Regie, LLH-2717): Rolle und Art in einer Zeile, die Stelle darunter. */
  schmal?: boolean;
  /**
   * Je Rolle ein Zusatz (Schalter gespielt/besetzt, LLH-2718): schmal in einer Zeile über beide
   * Spalten, sonst als vierte Spalte.
   */
  zusatz?: (index: number) => ReactNode;
}) {
  // Die Stelle steht schmal in einer eigenen Zeile über beide Spalten.
  const stelle = schmal ? { gridColumn: '1 / -1', marginBlockEnd: 'var(--lfh-luft-2)' } : {};
  return (
    <div
      data-lfh="uebung-zuordnung"
      style={{
        display: 'grid',
        gridTemplateColumns: schmal
          ? 'minmax(0, 1fr) max-content'
          : zusatz
            ? 'minmax(8rem, max-content) max-content minmax(12rem, 1fr) max-content'
            : 'minmax(8rem, max-content) max-content minmax(12rem, 1fr)',
        columnGap: 'var(--lfh-luft-3)',
        rowGap: 'var(--lfh-luft-1)',
        alignItems: 'center',
      }}
    >
      {cast.map((r, index) => {
        const liste = r.kind === 'uhs' ? stellen.uhs : stellen.einheiten;
        const wert = wahl[r.role] ?? null;
        // Eine Stelle trägt nur eine Rolle: die anderer Rollen fallen aus der Auswahl.
        const belegt = new Set(
          cast
            .filter((a) => a.kind === r.kind && a.role !== r.role)
            .map((a) => wahl[a.role])
            .filter((v): v is number => v != null),
        );
        return (
          <div key={r.role} style={{ display: 'contents' }}>
            <Textstufe>{r.role}</Textstufe>
            <Textstufe ton="gedaempft">{STELLENART[r.kind]}</Textstufe>
            {r.kind === 'leitstelle' ? (
              <div style={stelle}>
                <Textstufe ton="gedaempft">spielt die Regie</Textstufe>
              </div>
            ) : onChange ? (
              <Select
                aria-label={`Stelle für ${r.role}`}
                value={wert}
                placeholder={r.kind === 'uhs' ? 'UHS wählen' : 'Einheit wählen'}
                disabled={disabled}
                options={liste.filter((s) => !belegt.has(s.value))}
                onChange={(v: number) => onChange({ ...wahl, [r.role]: v })}
                style={{ width: '100%', ...stelle }}
                showSearch={{ optionFilterProp: 'label' }}
              />
            ) : (
              <div style={stelle}>
                <Textstufe>{liste.find((s) => s.value === wert)?.label ?? '–'}</Textstufe>
              </div>
            )}
            {zusatz && <div style={stelle}>{zusatz(index)}</div>}
          </div>
        );
      })}
    </div>
  );
}

/**
 * Vorbereiten mit Drehbuch (LLH-2716): Drehbuch wählen und seine Rollen den Stellen des Einsatzes
 * zuordnen. Ohne Drehbuch bleibt der Weg von Teil 1.
 */
export function DrehbuchVorbereiten({
  einsatzId,
  gesperrt,
  laeuft,
  onVorbereiten,
}: {
  einsatzId: number;
  gesperrt: boolean;
  laeuft: boolean;
  onVorbereiten: (drehbuch?: { script_id: number; cast: Zuordnung[] }) => void;
}) {
  const auswahl = useQuery({
    queryKey: einsatzKeys.uebungDrehbuecher(einsatzId),
    queryFn: () => ladeDrehbuchAuswahl(einsatzId),
  });
  const stellen = useStellen(einsatzId, true);
  const [gewaehlt, setGewaehlt] = useState<DrehbuchKopf | null>(null);
  const [wahl, setWahl] = useState<Wahl>({});
  const drehbuecher = auswahl.data ?? [];

  const waehle = (id: number | null) => {
    const kopf = drehbuecher.find((d) => d.id === id) ?? null;
    setGewaehlt(kopf);
    setWahl(kopf ? vorschlag(kopf.cast, stellen) : {});
  };
  const luecke = gewaehlt ? fehlt(gewaehlt.cast, wahl) : null;

  return (
    <Stapel abstand="sm">
      {drehbuecher.length > 0 && (
        <Stapel richtung="zeile" abstand="sm" ausrichten="mitte" umbruch>
          <Textstufe ton="gedaempft">Drehbuch</Textstufe>
          <Select
            aria-label="Drehbuch"
            allowClear
            placeholder="Drehbuch wählen"
            value={gewaehlt?.id ?? null}
            disabled={gesperrt}
            options={drehbuecher.map((d) => ({ value: d.id, label: d.title }))}
            onChange={(v: number | undefined) => waehle(v ?? null)}
            style={{ minWidth: 280, flex: '1 1 280px' }}
          />
          {gewaehlt && (
            <span style={monoStil('monoKlein')}>
              {gewaehlt.inject_count} Einlagen · {uebungszeit(gewaehlt.duration_ms)} Dauer
            </span>
          )}
        </Stapel>
      )}
      {gewaehlt && gewaehlt.cast.length > 0 && (
        <ZuordnungZeilen
          cast={gewaehlt.cast}
          wahl={wahl}
          stellen={stellen}
          onChange={setWahl}
          disabled={gesperrt}
        />
      )}
      {luecke && <Textstufe ton="gedaempft">{luecke}</Textstufe>}
      <Knopfreihe>
        {gewaehlt && (
          <Button disabled={gesperrt} onClick={() => onVorbereiten()}>
            Ohne Drehbuch vorbereiten
          </Button>
        )}
        <Button
          type="primary"
          disabled={gesperrt || luecke != null}
          loading={laeuft}
          onClick={() =>
            onVorbereiten(
              gewaehlt
                ? { script_id: gewaehlt.id, cast: zuordnung(gewaehlt.cast, wahl) }
                : undefined,
            )
          }
        >
          Übung vorbereiten
        </Button>
      </Knopfreihe>
    </Stapel>
  );
}

/**
 * Drehbuch und Zuordnung der vorbereiteten oder laufenden Übung (LLH-2716). Ändern geht nur,
 * solange die Übung vorbereitet ist.
 */
export function UebungBesetzungAnzeige({
  einsatzId,
  uebung,
  darf,
  inRegie = false,
}: {
  einsatzId: number;
  uebung: UebungAnzeige;
  darf: boolean;
  /** Im Paneel „Stellen“ der Regie (LLH-2717): schmal, ohne Kopf (der Titel steht im Seitenkopf). */
  inRegie?: boolean;
}) {
  const qc = useQueryClient();
  const besetzung = useQuery({
    queryKey: einsatzKeys.uebungBesetzung(einsatzId),
    queryFn: () => ladeBesetzung(einsatzId),
    enabled: darf,
  });
  const stellen = useStellen(einsatzId, darf && (besetzung.data?.cast.length ?? 0) > 0);
  const [entwurf, setEntwurf] = useState<Wahl | null>(null);
  const aendern = useMutation({
    mutationFn: (cast: Zuordnung[]) => aendereBesetzung(einsatzId, cast),
    onSuccess: (neu) => {
      qc.setQueryData(einsatzKeys.uebungBesetzung(einsatzId), neu);
      setEntwurf(null);
    },
  });

  const umschalten = useMutation({
    mutationFn: ({ nr, played }: { nr: number; played: boolean }) =>
      setzeGespielt(einsatzId, nr, played),
    onSuccess: (neu) => qc.setQueryData(einsatzKeys.uebungBesetzung(einsatzId), neu),
  });
  const sprachmodell = useMutation({
    mutationFn: (an: boolean) => setzeSprachmodell(einsatzId, an),
    onSuccess: (neu) => qc.setQueryData(einsatzKeys.uebungBesetzung(einsatzId), neu),
  });
  const schalterId = useId();

  const b = besetzung.data;
  if (!b?.script_title) return null;
  const istWahl: Wahl = Object.fromEntries(
    b.cast.map((r) => [r.role, r.uhs_id ?? r.unit_id ?? null]),
  );
  const wahl = entwurf ?? istWahl;
  const luecke = entwurf ? fehlt(b.cast, entwurf) : null;
  const vorbereitet = uebung.state === 'vorbereitet';
  // Ältere Server kennen den Schalter nicht (LLH-2723).
  const mitSprachmodell = inRegie && b.language_model_available === true;

  return (
    <Stapel abstand="sm">
      {!inRegie && (
        <Stapel richtung="zeile" abstand="sm" ausrichten="mitte" umbruch>
          <Textstufe ton="gedaempft">Drehbuch</Textstufe>
          <Textstufe>{b.script_title}</Textstufe>
          <span style={monoStil('monoKlein')}>{b.inject_count} Einlagen</span>
        </Stapel>
      )}
      {mitSprachmodell && b.cast.length > 0 && (
        <Stapel richtung="zeile" abstand="sm" ausrichten="mitte">
          <Switch
            id={schalterId}
            checked={b.language_model}
            disabled={!darf || uebung.state === 'beendet' || sprachmodell.isPending}
            loading={sprachmodell.isPending}
            onChange={(an) => sprachmodell.mutate(an)}
          />
          <label htmlFor={schalterId}>
            <Textstufe>Sprachmodell formuliert</Textstufe>
          </label>
        </Stapel>
      )}
      <SpeicherFehler fehler={sprachmodell.error} titel="Sprachmodell nicht umgeschaltet" />
      {b.cast.length > 0 && (
        <ZuordnungZeilen
          schmal={inRegie}
          cast={b.cast}
          wahl={wahl}
          stellen={stellen}
          onChange={entwurf ? setEntwurf : undefined}
          disabled={aendern.isPending}
          zusatz={
            darf && !entwurf && uebung.state !== 'beendet'
              ? (i) => {
                  const rolle = b.cast[i]!;
                  return (
                    <GespieltSchalter
                      rolle={rolle}
                      mitFakten={inRegie}
                      mitWortlaut={mitSprachmodell}
                      onWechsel={(played) => umschalten.mutate({ nr: rolle.nr, played })}
                    />
                  );
                }
              : undefined
          }
        />
      )}
      {luecke && <Textstufe ton="gedaempft">{luecke}</Textstufe>}
      <SpeicherFehler fehler={aendern.error} titel="Zuordnung nicht geändert" />
      <SpeicherFehler fehler={umschalten.error} titel="Nicht umgeschaltet" />
      {darf && vorbereitet && b.cast.some((r) => r.kind !== 'leitstelle') && (
        <Knopfreihe>
          {entwurf ? (
            <>
              <Button onClick={() => setEntwurf(null)}>Abbrechen</Button>
              <Button
                type="primary"
                disabled={luecke != null}
                loading={aendern.isPending}
                onClick={() => aendern.mutate(zuordnung(b.cast, entwurf))}
              >
                Zuordnung speichern
              </Button>
            </>
          ) : (
            <Button onClick={() => setEntwurf(istWahl)}>Zuordnung ändern</Button>
          )}
        </Knopfreihe>
      )}
    </Stapel>
  );
}

const GESPIELT_OPTIONEN = [
  { wert: 'gespielt', label: 'gespielt' },
  { wert: 'besetzt', label: 'besetzt' },
] as const;

/**
 * Gespielt oder besetzt je Rolle (LLH-2718), auch während der Übung: Gespielt handelt die App
 * an der Stelle, besetzt arbeiten dort Menschen. Daneben der Zustand, den das Modell meldet, und
 * in der Regie das Faktenblatt (LLH-2722), aus dem die Stelle Rückfragen beantwortet.
 */
function GespieltSchalter({
  rolle,
  mitFakten,
  mitWortlaut,
  onWechsel,
}: {
  rolle: UebungRolle;
  mitFakten: boolean;
  /** Wie der Wortlaut der Stelle entstand (LLH-2723), nur wenn die Org ein Sprachmodell hat. */
  mitWortlaut: boolean;
  onWechsel: (played: boolean) => void;
}) {
  // Ältere Server liefern kein Faktenblatt.
  const fakten = rolle.facts ?? [];
  return (
    <Stapel abstand="xs">
      <Stapel richtung="zeile" abstand="sm" ausrichten="mitte" umbruch>
        <Segmentleiste<'gespielt' | 'besetzt'>
          beschriftung={`${rolle.role} gespielt oder besetzt`}
          wert={rolle.played ? 'gespielt' : 'besetzt'}
          onWechsel={(w) => onWechsel(w === 'gespielt')}
          optionen={GESPIELT_OPTIONEN}
        />
        {rolle.played && rolle.state && <Textstufe ton="gedaempft">{rolle.state}</Textstufe>}
      </Stapel>
      {mitWortlaut && rolle.wording && (
        <Stapel richtung="zeile" abstand="sm" ausrichten="mitte" umbruch>
          <Textstufe ton="gedaempft">Wortlaut</Textstufe>
          <span style={monoStil('monoKlein')}>
            {rolle.wording.model} × Sprachmodell · {rolle.wording.template} × Textbaustein
          </span>
        </Stapel>
      )}
      {mitFakten && rolle.played && fakten.length > 0 && (
        <Faktenblatt rolle={rolle.role} fakten={fakten} />
      )}
    </Stapel>
  );
}

/** Das Faktenblatt einer gespielten Stelle, aufklappbar: der Sprechzettel für Rückfragen. */
function Faktenblatt({ rolle, fakten }: { rolle: string; fakten: string[] }) {
  const [offen, setOffen] = useState(false);
  const listeId = useId();
  return (
    <Stapel abstand="xs">
      <Button
        type="link"
        aria-expanded={offen}
        aria-controls={listeId}
        aria-label={`Faktenblatt ${rolle}`}
        icon={offen ? <IconChevronRunter /> : <IconChevronRechts />}
        onClick={() => setOffen(!offen)}
        style={{ alignSelf: 'flex-start', paddingInline: 0 }}
      >
        Faktenblatt
      </Button>
      {offen && (
        <ul id={listeId} style={{ margin: 0, paddingInlineStart: '1.25em' }}>
          {fakten.map((f) => (
            <li key={f}>
              <Textstufe>{f}</Textstufe>
            </li>
          ))}
        </ul>
      )}
    </Stapel>
  );
}
