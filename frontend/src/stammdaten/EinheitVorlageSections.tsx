import { Button, Space, Typography, theme } from 'antd';
import { useState, type CSSProperties, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import DemoMarke from '../components/DemoMarke';
import {
  Paneel,
  PaneelZeile,
  Status,
  monoStil,
  FELD_KLASSE,
  Stapel,
} from '../components/instrument';
import { KennungsLink } from '../components/kennungsLink';
import { Select } from '../components/Select';
import { SpeicherFehler } from '../components/SpeicherHinweis';
import { mitVorgabe } from '../components/vorgabeText';
import {
  replaceVorlageFahrzeuge,
  replaceVorlageMaterial,
  replaceVorlagePersonal,
} from '../api/einheitVorlagen';
import { legeFahrzeugAn, listeFahrzeuge } from '../api/fahrzeuge';
import { legeMaterialAn, listeMaterial } from '../api/material';
import { POSITION_LABELS, POSITION_OPTIONEN, legePersonAn, listePersonal } from '../api/personal';
import { AnlegenFehler, useAnlegenInAuswahl } from '../components/anlegenInAuswahl';
import { globalKeys } from '../api/queryKeys';
import type {
  EinheitVorlage,
  EinheitVorlageMaterial,
  EinheitVorlageMaterialEingabe,
  EinheitVorlagePersonal,
  EinheitVorlagePersonalEingabe,
  Fahrzeug,
  Material,
  MaterialArt,
  Personal,
  StaerkePosition,
} from '../api/types';
import { ART_LABEL } from '../kraefte/materialPosten';
import { demoGroupedOptions } from './demoAuswahl';
import {
  einheitVorlageDetailPath,
  fahrzeugDetailPfad,
  personalDetailPfad,
} from './stammdatenDetail';
import { treeIds } from './einheitVorlagenBaum';
import EinheitVorlageFormModal from './EinheitVorlageFormModal';
import { AufFahrzeug } from './VorlagenPaneel';
import { ZahlFeld } from '../components/ZahlFeld';

/**
 * Die Listen der Vorlagen-Detailseite (LLH-1042): Untereinheiten, Fahrzeuge, Stammbesetzung und
 * Material (LLH-1261). Jeder Handgriff speichert sofort die ganze Liste (PUT, Spec
 * `einheit-vorlagen`, „Fahrzeuge und Stammbesetzung der Vorlage“, „Material der Vorlage“); der Grund einer Ablehnung steht im Paneel, bis zum
 * nächsten Versuch (LFH-1077). Warnungen stehen als Wort am Eintrag („außer Dienst“, „auch in …“),
 * nie nur als Farbe.
 *
 * Fehlt in einer Auswahl das Ziel, legt „„‹Name›“ als … anlegen“ es mit dem Namen an (LLH-2416,
 * `frontend/AGENTS.md`, „Eine Verknüpfung steht an beiden Enden“, Punkt 4); danach ist es gewählt,
 * „… hinzufügen“ nimmt es auf. Material braucht dazu seine Art, deshalb zwei Einträge.
 */

/** Auswahlwerte der Einträge „… anlegen“; keine echte Option ist negativ. */
const ANLEGEN = -2;
const ANLEGEN_VERBRAUCHSGUT = -3;

/** Ein eben angelegter Eintrag, bis die Liste ihn liefert; sonst stünde die rohe ID im Feld. */
function neuOption(neu: { id: number; label: string } | null, ids: readonly number[]) {
  return neu && !ids.includes(neu.id) ? [{ value: neu.id, label: neu.label }] : [];
}

interface SectionProps {
  vorlage: EinheitVorlage;
  vorlagen: readonly EinheitVorlage[];
  isAdmin: boolean;
}

/** Breite der Auswahlfelder in einer Zeile. */
/** Hülle einer Auswahl in einer Listenzeile: Mindestbreite als Feldstufe (Spec `feldbreiten`). */
const AUSWAHL_HUELLE: CSSProperties = { display: 'grid', minWidth: 'var(--lfh-feld-schmal)' };

/**
 * Eine Zeile: links Kennung und Marken, rechts Bedienung; bricht schmal um. Die Abstände folgen
 * der Dichte (Handschuh: Zeilenabstand 16 px, Leitlinie Kriterium 2), damit Kennungs-Link,
 * Auswahl und Knopf nie bündig aneinanderstoßen.
 */
function Row({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  const { token } = theme.useToken();
  return (
    <PaneelZeile
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        columnGap: token.margin,
        rowGap: token.marginSM,
      }}
    >
      <div style={{ flex: '1 1 240px', minWidth: 0 }}>
        <Stapel richtung="zeile" umbruch abstand="sm" ausrichten="mitte">
          {children}
        </Stapel>
      </div>
      {actions != null && (
        <Space size="middle" wrap>
          {actions}
        </Space>
      )}
    </PaneelZeile>
  );
}

/** „außer Dienst“ und „auch in …“ als Wort (Spec `einheit-vorlagen`, „Pflege in der Verwaltung“). */
function Warnings({
  dienststatus,
  auchIn,
  names,
}: {
  dienststatus: string;
  auchIn: number[];
  names: Map<number, string>;
}) {
  return (
    <>
      {dienststatus === 'ausser_dienst' && (
        <Status groesse="klein" ton="achtung" wort="außer Dienst" />
      )}
      {auchIn.length > 0 && (
        <Typography.Text type="secondary">
          auch in {auchIn.map((id) => names.get(id) ?? `Vorlage ${id}`).join(', ')}
        </Typography.Text>
      )}
    </>
  );
}

function useNames(vorlagen: readonly EinheitVorlage[]): Map<number, string> {
  return new Map(vorlagen.map((v) => [v.id, v.name]));
}

// ── Untereinheiten ───────────────────────────────────────────────────────────────────────────

export function UntereinheitenSection({
  vorlage,
  vorlagen,
  isAdmin,
  onCreated,
}: SectionProps & { onCreated: (v: EinheitVorlage) => void }) {
  const [modalOpen, setModalOpen] = useState(false);
  const children = vorlagen.filter((v) => v.ueber_vorlage_id === vorlage.id);
  return (
    <Paneel
      titel="Untereinheiten"
      meta={children.length}
      aktion={
        <Button disabled={!isAdmin} onClick={() => setModalOpen(true)}>
          Untereinheit anlegen
        </Button>
      }
      style={{ marginBlockStart: 'var(--lfh-luft-4)' }}
    >
      {children.length === 0 ? (
        <PaneelZeile>Keine Untereinheiten</PaneelZeile>
      ) : (
        children.map((c) => (
          <Row key={c.id}>
            <KennungsLink to={einheitVorlageDetailPath(c.id)}>{c.name}</KennungsLink>
            <span>{c.typ_label}</span>
            {c.ist_demo && <DemoMarke />}
            {!c.aktiv && <Status groesse="klein" ton="neutral" wort="Inaktiv" />}
          </Row>
        ))
      )}
      <EinheitVorlageFormModal
        open={modalOpen}
        vorlagen={vorlagen}
        parentId={vorlage.id}
        onClose={() => setModalOpen(false)}
        onCreated={onCreated}
      />
    </Paneel>
  );
}

// ── Fahrzeuge ────────────────────────────────────────────────────────────────────────────────

export function FahrzeugeSection({ vorlage, vorlagen, isAdmin }: SectionProps) {
  const qc = useQueryClient();
  const names = useNames(vorlagen);
  const [selected, setSelected] = useState<number | undefined>();
  const fahrzeugeQuery = useQuery({
    queryKey: globalKeys.fahrzeugeListe('alle'),
    queryFn: () => listeFahrzeuge(false),
    enabled: isAdmin,
  });
  const replace = useMutation({
    mutationFn: (ids: number[]) => replaceVorlageFahrzeuge(vorlage.id, ids),
    onSuccess: () => qc.invalidateQueries({ queryKey: globalKeys.einheitVorlagen() }),
  });

  const current = vorlage.fahrzeuge.map((f) => f.fahrzeug_id);
  // Zur Wahl steht, was in Dienst ist und noch nirgends im selben Vorlagen-Baum steht.
  const tree = treeIds(vorlagen, vorlage.id);
  const inTree = new Set(
    vorlagen.filter((v) => tree.has(v.id)).flatMap((v) => v.fahrzeuge.map((f) => f.fahrzeug_id)),
  );
  const candidates = (fahrzeugeQuery.data ?? []).filter(
    (f) => f.dienststatus === 'in_dienst' && !inTree.has(f.id),
  );
  const [neu, setNeu] = useState<{ id: number; label: string } | null>(null);
  const anlegen = useAnlegenInAuswahl<number, Fahrzeug>({
    sache: 'Fahrzeug',
    wert: ANLEGEN,
    darfAnlegen: isAdmin,
    // Gegen alle Fahrzeuge, auch die außer Dienst: der Funkrufname ist eindeutig.
    vorhandene: (fahrzeugeQuery.data ?? []).map((f) => f.funkrufname),
    anlegen: (funkrufname) => legeFahrzeugAn({ funkrufname }),
    onAngelegt: (f) => {
      setNeu({ id: f.id, label: f.funkrufname });
      setSelected(f.id);
      void qc.invalidateQueries({ queryKey: globalKeys.fahrzeuge() });
    },
  });

  return (
    <Paneel
      titel="Fahrzeuge"
      meta={vorlage.fahrzeuge.length}
      style={{ marginBlockStart: 'var(--lfh-luft-4)' }}
    >
      <SpeicherFehler fehler={replace.error} />
      {vorlage.fahrzeuge.length === 0 ? (
        <PaneelZeile>Keine Fahrzeuge</PaneelZeile>
      ) : (
        vorlage.fahrzeuge.map((f) => (
          <Row
            key={f.fahrzeug_id}
            actions={
              isAdmin && (
                <Button
                  danger
                  disabled={replace.isPending}
                  aria-label={`${f.funkrufname} aus der Vorlage entfernen`}
                  onClick={() => replace.mutate(current.filter((id) => id !== f.fahrzeug_id))}
                >
                  Entfernen
                </Button>
              )
            }
          >
            <KennungsLink
              to={fahrzeugDetailPfad(f.fahrzeug_id)}
              data-schrift="kennung"
              style={monoStil('mono')}
            >
              {f.funkrufname}
            </KennungsLink>
            {f.fahrzeugtyp && <span>{f.fahrzeugtyp}</span>}
            {f.ist_demo && <DemoMarke />}
            <Warnings dienststatus={f.dienststatus} auchIn={f.auch_in} names={names} />
          </Row>
        ))
      )}
      {isAdmin && (
        <Row
          actions={
            <Button
              disabled={selected == null}
              loading={replace.isPending}
              onClick={() => {
                if (selected == null) return;
                replace.mutate([...current, selected], {
                  onSuccess: () => {
                    setSelected(undefined);
                    setNeu(null);
                  },
                });
              }}
            >
              Fahrzeug hinzufügen
            </Button>
          }
        >
          {/* Mindestbreite über die Hülle; das Raster streckt die Auswahl auf ihre Breite. */}
          <div style={AUSWAHL_HUELLE}>
            <Select<number>
              aria-label="Fahrzeug wählen"
              placeholder="Fahrzeug wählen"
              value={selected}
              onChange={(v) => {
                if (anlegen.waehle(v)) return;
                setSelected(v);
              }}
              onOpenChange={(offen) => offen && anlegen.raeume()}
              // Der Eintrag „… anlegen“ ist länger als die Auswahl; die Liste nimmt seine Breite.
              popupMatchSelectWidth={false}
              showSearch={{ optionFilterProp: 'label', onSearch: anlegen.beiSuche }}
              loading={fahrzeugeQuery.isLoading || anlegen.laeuft}
              options={[
                ...demoGroupedOptions(
                  candidates,
                  (f) => `${f.funkrufname}${f.fahrzeugtyp ? ` (${f.fahrzeugtyp})` : ''}`,
                ),
                ...neuOption(
                  neu,
                  candidates.map((f) => f.id),
                ),
                ...(anlegen.eintrag ? [anlegen.eintrag] : []),
              ]}
            />
            <AnlegenFehler sache="Fahrzeug" fehler={anlegen.fehler} />
          </div>
        </Row>
      )}
    </Paneel>
  );
}

// ── Stammbesetzung ───────────────────────────────────────────────────────────────────────────

/** Die Liste in PUT-Form, mit einer geänderten oder ohne eine Person. */
function toInput(
  personal: readonly EinheitVorlagePersonal[],
  change?: { personalId: number; patch: Partial<EinheitVorlagePersonalEingabe> | null },
): EinheitVorlagePersonalEingabe[] {
  return personal.flatMap((p) => {
    const row: EinheitVorlagePersonalEingabe = {
      personal_id: p.personal_id,
      fahrzeug_id: p.fahrzeug_id ?? null,
      staerke_position: p.staerke_position ?? null,
    };
    if (change?.personalId !== p.personal_id) return [row];
    return change.patch === null ? [] : [{ ...row, ...change.patch }];
  });
}

export function StammbesetzungSection({ vorlage, vorlagen, isAdmin }: SectionProps) {
  const qc = useQueryClient();
  const names = useNames(vorlagen);
  const [selected, setSelected] = useState<number | undefined>();
  const personalQuery = useQuery({
    queryKey: globalKeys.personalListe('alle'),
    queryFn: () => listePersonal(false),
  });
  const replace = useMutation({
    mutationFn: (personal: EinheitVorlagePersonalEingabe[]) =>
      replaceVorlagePersonal(vorlage.id, personal),
    onSuccess: () => qc.invalidateQueries({ queryKey: globalKeys.einheitVorlagen() }),
  });

  const stammPosition = new Map(
    (personalQuery.data ?? []).map((p) => [p.id, p.staerke_position ?? null]),
  );
  const tree = treeIds(vorlagen, vorlage.id);
  const inTree = new Set(
    vorlagen.filter((v) => tree.has(v.id)).flatMap((v) => v.personal.map((p) => p.personal_id)),
  );
  const candidates = (personalQuery.data ?? []).filter(
    (p) => p.dienststatus === 'in_dienst' && !inTree.has(p.id),
  );
  const [neu, setNeu] = useState<{ id: number; label: string } | null>(null);
  const anlegen = useAnlegenInAuswahl<number, Personal>({
    sache: 'Person',
    wert: ANLEGEN,
    darfAnlegen: isAdmin,
    vorhandene: (personalQuery.data ?? []).map((p) => p.name),
    anlegen: (name) => legePersonAn({ name }),
    onAngelegt: (p) => {
      setNeu({ id: p.id, label: p.name });
      setSelected(p.id);
      void qc.invalidateQueries({ queryKey: globalKeys.personal() });
    },
  });
  const fahrzeugDerVorlage = new Map(
    vorlage.fahrzeuge.map((f) => [
      f.fahrzeug_id,
      { id: f.fahrzeug_id, funkrufname: f.funkrufname },
    ]),
  );
  const fahrzeugOptions = vorlage.fahrzeuge.map((f) => ({
    value: f.fahrzeug_id,
    label: f.funkrufname,
  }));

  return (
    <Paneel
      titel="Stammbesetzung"
      meta={vorlage.personal.length}
      style={{ marginBlockStart: 'var(--lfh-luft-4)' }}
    >
      <SpeicherFehler fehler={replace.error} />
      {vorlage.personal.length === 0 ? (
        <PaneelZeile>Keine Stammbesetzung</PaneelZeile>
      ) : (
        vorlage.personal.map((p) => {
          const stamm = stammPosition.get(p.personal_id);
          const update = (patch: Partial<EinheitVorlagePersonalEingabe> | null) =>
            replace.mutate(toInput(vorlage.personal, { personalId: p.personal_id, patch }));
          return (
            <Row
              key={p.personal_id}
              actions={
                <>
                  {/* Mindestbreite über die Hülle; das Raster streckt die Auswahl auf ihre Breite. */}
                  <div style={AUSWAHL_HUELLE}>
                    <Select<StaerkePosition>
                      aria-label={`Position ${p.name}`}
                      allowClear
                      disabled={!isAdmin || replace.isPending}
                      // Leer gilt die Position aus dem Personalstamm.
                      placeholder={stamm ? mitVorgabe(POSITION_LABELS[stamm]) : 'Position'}
                      value={p.staerke_position ?? undefined}
                      options={POSITION_OPTIONEN}
                      onChange={(value) => update({ staerke_position: value ?? null })}
                    />
                  </div>
                  {/* Mindestbreite über die Hülle; das Raster streckt die Auswahl auf ihre Breite. */}
                  <div style={AUSWAHL_HUELLE}>
                    <Select<number>
                      aria-label={`Fahrzeug ${p.name}`}
                      allowClear
                      disabled={!isAdmin || replace.isPending || fahrzeugOptions.length === 0}
                      placeholder="kein Fahrzeug"
                      value={p.fahrzeug_id ?? undefined}
                      options={fahrzeugOptions}
                      onChange={(value) => update({ fahrzeug_id: value ?? null })}
                    />
                  </div>
                  {isAdmin && (
                    <Button
                      danger
                      disabled={replace.isPending}
                      aria-label={`${p.name} aus der Stammbesetzung entfernen`}
                      onClick={() => update(null)}
                    >
                      Entfernen
                    </Button>
                  )}
                </>
              }
            >
              <KennungsLink to={personalDetailPfad(p.personal_id)}>{p.name}</KennungsLink>
              {/* Das Fahrzeug der Stammbesetzung als Rückverweis (LLH-2416); gewählt im Feld rechts. */}
              {p.fahrzeug_id != null && fahrzeugDerVorlage.has(p.fahrzeug_id) && (
                <AufFahrzeug fahrzeug={fahrzeugDerVorlage.get(p.fahrzeug_id)!} />
              )}
              {p.ist_demo && <DemoMarke />}
              <Warnings dienststatus={p.dienststatus} auchIn={p.auch_in} names={names} />
            </Row>
          );
        })
      )}
      {isAdmin && (
        <Row
          actions={
            <Button
              disabled={selected == null}
              loading={replace.isPending}
              onClick={() => {
                if (selected == null) return;
                replace.mutate([...toInput(vorlage.personal), { personal_id: selected }], {
                  onSuccess: () => {
                    setSelected(undefined);
                    setNeu(null);
                  },
                });
              }}
            >
              Person hinzufügen
            </Button>
          }
        >
          {/* Mindestbreite über die Hülle; das Raster streckt die Auswahl auf ihre Breite. */}
          <div style={AUSWAHL_HUELLE}>
            <Select<number>
              aria-label="Person wählen"
              placeholder="Person wählen"
              value={selected}
              onChange={(v) => {
                if (anlegen.waehle(v)) return;
                setSelected(v);
              }}
              onOpenChange={(offen) => offen && anlegen.raeume()}
              // Der Eintrag „… anlegen“ ist länger als die Auswahl; die Liste nimmt seine Breite.
              popupMatchSelectWidth={false}
              showSearch={{ optionFilterProp: 'label', onSearch: anlegen.beiSuche }}
              loading={personalQuery.isLoading || anlegen.laeuft}
              options={[
                ...demoGroupedOptions(candidates, (p) => p.name),
                ...neuOption(
                  neu,
                  candidates.map((p) => p.id),
                ),
                ...(anlegen.eintrag ? [anlegen.eintrag] : []),
              ]}
            />
            <AnlegenFehler sache="Person" fehler={anlegen.fehler} />
          </div>
        </Row>
      )}
    </Paneel>
  );
}

// ── Material (LLH-1261) ──────────────────────────────────────────────────────────────────────

/** Höchstmenge eines Geräts je Position (`GERAET_JE_POSITION_MAX` im Server, design.md D2). */
export const GERAET_JE_POSITION_MAX = 10;

/** Ein bestimmtes Stück: Gerät mit Bestandsnummer, Menge fest 1 und einmal im Baum. */
function isStueck(m: Pick<EinheitVorlageMaterial, 'art' | 'bestandsnummer'>): boolean {
  return m.art === 'geraet' && m.bestandsnummer != null;
}

/**
 * Die Liste in PUT-Form, mit einer geänderten oder ohne eine Position. Ein Stück geht immer mit
 * Menge 1: bekam ein Gerät erst nach der Pflege eine Bestandsnummer, sperrte seine alte Menge
 * sonst jedes Speichern der Liste (422).
 */
function toMaterialInput(
  material: readonly EinheitVorlageMaterial[],
  change?: { id: number; patch: Partial<EinheitVorlageMaterialEingabe> | null },
): EinheitVorlageMaterialEingabe[] {
  return material.flatMap((m) => {
    const row: EinheitVorlageMaterialEingabe = {
      material_id: m.material_id,
      menge: isStueck(m) ? 1 : m.menge,
      fahrzeug_id: m.fahrzeug_id ?? null,
    };
    if (change?.id !== m.id) return [row];
    return change.patch === null ? [] : [{ ...row, ...change.patch }];
  });
}

/**
 * Menge einer Position: gespeichert wird beim Verlassen des Felds oder mit Enter, nicht je
 * Tastendruck; ein leeres oder gleiches Feld schickt nichts, und derselbe Wert geht nicht zweimal
 * hinaus (Enter, dann Verlassen), bis der Server eine neue Menge liefert.
 */
function MengeFeld({
  bezeichnung,
  menge,
  max,
  disabled,
  onCommit,
}: {
  bezeichnung: string;
  menge: number;
  max?: number;
  disabled: boolean;
  onCommit: (menge: number) => void;
}) {
  const [wert, setWert] = useState<number | null>(menge);
  const [gespeichert, setGespeichert] = useState(menge);
  const [gesendet, setGesendet] = useState<number | null>(null);
  if (gespeichert !== menge) {
    // Der Server hat eine neue Menge geliefert: das Feld folgt ihr.
    setGespeichert(menge);
    setWert(menge);
    setGesendet(null);
  }
  const commit = () => {
    if (wert == null || wert < 1 || wert === menge) {
      setWert(menge);
      return;
    }
    if (wert === gesendet) return;
    setGesendet(wert);
    onCommit(wert);
  };
  return (
    <div className={FELD_KLASSE} style={{ width: '100%', maxWidth: 'var(--lfh-feld-kurz)' }}>
      <ZahlFeld
        aria-label={`Menge ${bezeichnung}`}
        min={1}
        max={max}
        ganz
        // Ohne Formular darüber: eine Menge außerhalb bleibt im Feld stehen und geht nicht hinaus.
        nurGueltig
        disabled={disabled}
        value={wert}
        onChange={setWert}
        onBlur={commit}
        onPressEnter={commit}
      />
    </div>
  );
}

export function MaterialSection({ vorlage, vorlagen, isAdmin }: SectionProps) {
  const qc = useQueryClient();
  const [selected, setSelected] = useState<number | undefined>();
  const materialQuery = useQuery({
    queryKey: globalKeys.materialListe('alle'),
    queryFn: () => listeMaterial(false),
    enabled: isAdmin,
  });
  const replace = useMutation({
    mutationFn: (material: EinheitVorlageMaterialEingabe[]) =>
      replaceVorlageMaterial(vorlage.id, material),
    onSuccess: () => qc.invalidateQueries({ queryKey: globalKeys.einheitVorlagen() }),
  });

  // Zur Wahl steht, was in Dienst ist; ein Stück (Gerät mit Bestandsnummer) nur, solange es
  // nirgends im selben Vorlagen-Baum steht. Verbrauchsgut darf mehrfach stehen.
  const tree = treeIds(vorlagen, vorlage.id);
  const stueckeImBaum = new Set(
    vorlagen
      .filter((v) => tree.has(v.id))
      .flatMap((v) => v.material.filter(isStueck).map((m) => m.material_id)),
  );
  const candidates = (materialQuery.data ?? []).filter(
    (m) => m.dienststatus === 'in_dienst' && !(isStueck(m) && stueckeImBaum.has(m.id)),
  );
  const fahrzeugOptions = vorlage.fahrzeuge.map((f) => ({
    value: f.fahrzeug_id,
    label: f.funkrufname,
  }));
  const fahrzeugDerVorlage = new Map(
    vorlage.fahrzeuge.map((f) => [
      f.fahrzeug_id,
      { id: f.fahrzeug_id, funkrufname: f.funkrufname },
    ]),
  );
  const [neu, setNeu] = useState<{ id: number; label: string } | null>(null);
  // Material braucht seine Art: ein Eintrag je Art, beide zum selben getippten Namen.
  const anlegenAls = (art: MaterialArt, wert: number) => ({
    sache: ART_LABEL[art],
    wert,
    darfAnlegen: isAdmin,
    vorhandene: (materialQuery.data ?? []).map((m) => m.bezeichnung),
    anlegen: (bezeichnung: string) =>
      legeMaterialAn({
        bezeichnung,
        art,
        kategorie: null,
        bestandsnummer: null,
        traegerorganisation: null,
        standort: null,
        bemerkung: null,
      }),
    onAngelegt: (m: Material) => {
      setNeu({ id: m.id, label: m.bezeichnung });
      setSelected(m.id);
      void qc.invalidateQueries({ queryKey: globalKeys.material() });
    },
  });
  const alsGeraet = useAnlegenInAuswahl<number, Material>(anlegenAls('geraet', ANLEGEN));
  const alsVerbrauchsgut = useAnlegenInAuswahl<number, Material>(
    anlegenAls('verbrauchsgut', ANLEGEN_VERBRAUCHSGUT),
  );

  return (
    <Paneel
      titel="Material"
      meta={vorlage.material.length}
      style={{ marginBlockStart: 'var(--lfh-luft-4)' }}
    >
      <SpeicherFehler fehler={replace.error} />
      {vorlage.material.length === 0 ? (
        <PaneelZeile>Kein Material</PaneelZeile>
      ) : (
        vorlage.material.map((m) => {
          const update = (patch: Partial<EinheitVorlageMaterialEingabe> | null) =>
            replace.mutate(toMaterialInput(vorlage.material, { id: m.id, patch }));
          return (
            <Row
              key={m.id}
              actions={
                <>
                  <MengeFeld
                    bezeichnung={m.bezeichnung}
                    menge={m.menge}
                    max={m.art === 'geraet' ? GERAET_JE_POSITION_MAX : undefined}
                    disabled={!isAdmin || replace.isPending || isStueck(m)}
                    onCommit={(menge) => update({ menge })}
                  />
                  {/* Mindestbreite über die Hülle; das Raster streckt die Auswahl auf ihre Breite. */}
                  <div style={AUSWAHL_HUELLE}>
                    <Select<number>
                      aria-label={`Ort ${m.bezeichnung}`}
                      allowClear
                      disabled={!isAdmin || replace.isPending || fahrzeugOptions.length === 0}
                      placeholder="an der Einheit"
                      value={m.fahrzeug_id ?? undefined}
                      options={fahrzeugOptions}
                      onChange={(value) => update({ fahrzeug_id: value ?? null })}
                    />
                  </div>
                  {isAdmin && (
                    <Button
                      danger
                      disabled={replace.isPending}
                      aria-label={`${m.bezeichnung} aus der Vorlage entfernen`}
                      onClick={() => update(null)}
                    >
                      Entfernen
                    </Button>
                  )}
                </>
              }
            >
              <span>{m.bezeichnung}</span>
              {m.bestandsnummer && <span style={monoStil('mono')}>{m.bestandsnummer}</span>}
              <Typography.Text type="secondary">{ART_LABEL[m.art]}</Typography.Text>
              {/* Der Ort als Rückverweis (LLH-2416); gewählt im Feld rechts. */}
              {m.fahrzeug_id != null && fahrzeugDerVorlage.has(m.fahrzeug_id) && (
                <AufFahrzeug fahrzeug={fahrzeugDerVorlage.get(m.fahrzeug_id)!} />
              )}
              {m.ist_demo && <DemoMarke />}
              {m.dienststatus === 'ausser_dienst' && (
                <Status groesse="klein" ton="achtung" wort="außer Dienst" />
              )}
            </Row>
          );
        })
      )}
      {isAdmin && (
        <Row
          actions={
            <Button
              disabled={selected == null}
              loading={replace.isPending}
              onClick={() => {
                if (selected == null) return;
                replace.mutate(
                  [...toMaterialInput(vorlage.material), { material_id: selected, menge: 1 }],
                  {
                    onSuccess: () => {
                      setSelected(undefined);
                      setNeu(null);
                    },
                  },
                );
              }}
            >
              Material hinzufügen
            </Button>
          }
        >
          {/* Mindestbreite über die Hülle; das Raster streckt die Auswahl auf ihre Breite. */}
          <div style={AUSWAHL_HUELLE}>
            <Select<number>
              aria-label="Material wählen"
              placeholder="Material wählen"
              value={selected}
              onChange={(v) => {
                if (alsGeraet.waehle(v) || alsVerbrauchsgut.waehle(v)) return;
                setSelected(v);
              }}
              onOpenChange={(offen) => {
                if (!offen) return;
                alsGeraet.raeume();
                alsVerbrauchsgut.raeume();
              }}
              // Der Eintrag „… anlegen“ ist länger als die Auswahl; die Liste nimmt seine Breite.
              popupMatchSelectWidth={false}
              showSearch={{
                optionFilterProp: 'label',
                onSearch: (text) => {
                  alsGeraet.beiSuche(text);
                  alsVerbrauchsgut.beiSuche(text);
                },
              }}
              loading={materialQuery.isLoading || alsGeraet.laeuft || alsVerbrauchsgut.laeuft}
              options={[
                ...demoGroupedOptions(
                  candidates,
                  (m) => `${m.bezeichnung}${m.bestandsnummer ? ` (${m.bestandsnummer})` : ''}`,
                ),
                ...neuOption(
                  neu,
                  candidates.map((m) => m.id),
                ),
                ...(alsGeraet.eintrag ? [alsGeraet.eintrag] : []),
                ...(alsVerbrauchsgut.eintrag ? [alsVerbrauchsgut.eintrag] : []),
              ]}
            />
            <AnlegenFehler sache="Material" fehler={alsGeraet.fehler ?? alsVerbrauchsgut.fehler} />
          </div>
        </Row>
      )}
    </Paneel>
  );
}
