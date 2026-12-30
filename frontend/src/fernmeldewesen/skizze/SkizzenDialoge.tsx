/**
 * Dialoge der Fernmeldeskizze (LFH-893, 6.3, 7.2, 7.3): Anlegen (externe Stelle, Komponente,
 * Bereich), „Verbinden mit …“ (Suche über Schienen und Stellen), Artwahl einer Verbindung (Feld
 * und Liste am Fükw, Radial am Tablet) und die Rückfrage vor Unumkehrbarem. Jede Maske wird nur montiert,
 * solange sie offen ist; gespeichert wird über die Handlungen der Fläche, ein Scheitern steht IN
 * der Maske.
 */
import { Button, Form, Input, Modal, Typography } from 'antd';
import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { Betriebsart } from '../../api/types';
import type { Komponentenart, Verbindungsart } from '../../api/fernmeldeskizzeVertrag';
import { ErfassungsModal } from '../../components/Erfassung';
import { Feld, SegmentFeld, Textstufe, useRollen } from '../../components/instrument/index';
import { Select } from '../../components/Select';
import { SpeicherFehler } from '../../components/SpeicherHinweis';
import type { Fernmeldenetz } from '../fernmeldeskizze';
import { EXTERNE_STELLENARTEN, STELLENART_LABEL } from '../kommunikationsplan';
import type { ExterneStellenart } from '../skizzenAktionen';
import {
  KOMPONENTENARTEN,
  VERBINDUNGSARTEN,
  komponentenartWort,
  verbindungsartWort,
} from '../skizzenZeichen';
import { filtereAuswahl, verbindenZiele, type VerbindenZiel } from './bedienung';
import { pflicht } from '../../components/pflichtRegel';
import { randkante, wahlGrund } from '../../theme/randkante';

// ── Anlegen ──────────────────────────────────────────────────────────────────────────────────

export type AnlegenArt = 'extern' | 'komponente' | 'bereich' | 'sprechgruppe';

/** Vorgabe der Bezeichnung eines neuen Bereichs (Spec „Bereich anlegen“). */
export const BEREICH_VORGABE = 'Rückwärtiger Bereich';

interface AnlegenWerte {
  stellenart?: ExterneStellenart;
  komponentenart?: Komponentenart;
  bezeichnung?: string;
  betriebsart?: Betriebsart;
}

const TITEL: Record<AnlegenArt, string> = {
  extern: 'Externe Stelle anlegen',
  komponente: 'Komponente anlegen',
  bereich: 'Bereich anlegen',
  sprechgruppe: 'Sprechgruppe anlegen',
};

const BETRIEBSART_OPTIONEN = [
  { wert: 'TMO', label: 'TMO' },
  { wert: 'DMO', label: 'DMO' },
] as const satisfies readonly { wert: Betriebsart; label: string }[];

export function AnlegenDialog({
  art,
  onExtern,
  onKomponente,
  onBereich,
  onSprechgruppe,
  onSchliessen,
}: {
  art: AnlegenArt;
  onExtern: (stellenart: ExterneStellenart, bezeichnung: string) => Promise<unknown>;
  onKomponente: (art: Komponentenart, bezeichnung: string | null) => Promise<unknown>;
  onBereich: (bezeichnung: string) => Promise<unknown>;
  onSprechgruppe: (bezeichnung: string, betriebsart: Betriebsart) => Promise<unknown>;
  onSchliessen: () => void;
}) {
  const [form] = Form.useForm<AnlegenWerte>();
  const [fehler, setFehler] = useState<unknown>(null);
  const [laeuft, setLaeuft] = useState(false);
  const initial: AnlegenWerte =
    art === 'extern'
      ? { stellenart: 'leitstelle' }
      : art === 'komponente'
        ? { komponentenart: 'repeater' }
        : art === 'sprechgruppe'
          ? {}
          : { bezeichnung: BEREICH_VORGABE };
  return (
    <ErfassungsModal<AnlegenWerte>
      offen
      titel={TITEL[art]}
      form={form}
      initialValues={initial}
      erfassenText="Anlegen"
      laeuft={laeuft}
      onErfassen={async (w) => {
        setFehler(null);
        setLaeuft(true);
        try {
          const bezeichnung = w.bezeichnung?.trim() ?? '';
          if (art === 'extern') await onExtern(w.stellenart!, bezeichnung);
          else if (art === 'komponente') await onKomponente(w.komponentenart!, bezeichnung || null);
          else if (art === 'sprechgruppe') await onSprechgruppe(bezeichnung, w.betriebsart!);
          else await onBereich(bezeichnung || BEREICH_VORGABE);
        } catch (e) {
          setFehler(e);
          throw e;
        } finally {
          setLaeuft(false);
        }
      }}
      onFertig={onSchliessen}
      onAbbrechen={onSchliessen}
    >
      {art === 'extern' ? (
        <Feld label="Art" name="stellenart" rules={[pflicht('Art')]}>
          <Select
            options={EXTERNE_STELLENARTEN.map((a) => ({ value: a, label: STELLENART_LABEL[a] }))}
          />
        </Feld>
      ) : null}
      {art === 'komponente' ? (
        <Feld label="Art" name="komponentenart" rules={[pflicht('Art')]}>
          <Select
            options={KOMPONENTENARTEN.map((a) => ({ value: a, label: komponentenartWort(a) }))}
          />
        </Feld>
      ) : null}
      <Feld
        label="Bezeichnung"
        name="bezeichnung"
        rules={[
          ...(art === 'extern' || art === 'sprechgruppe'
            ? [pflicht('Bezeichnung', { whitespace: true })]
            : []),
          { max: 100, message: 'Höchstens 100 Zeichen' },
        ]}
      >
        <Input />
      </Feld>
      {art === 'sprechgruppe' ? (
        <Feld label="Betriebsart" name="betriebsart" rules={[pflicht('Betriebsart')]}>
          <SegmentFeld<Betriebsart> beschriftung="Betriebsart" optionen={BETRIEBSART_OPTIONEN} />
        </Feld>
      ) : null}
      <SpeicherFehler fehler={fehler} />
    </ErfassungsModal>
  );
}

// ── Artwahl ──────────────────────────────────────────────────────────────────────────────────

/** Halbmesser des Radialmenüs je Knopfbreite: neun Knöpfe ohne Überlappung. */
function radialMasse(knopf: { breite: number; hoehe: number }) {
  const n = VERBINDUNGSARTEN.length;
  const halbmesser = Math.ceil((knopf.breite + 8) / (2 * Math.sin(Math.PI / n)));
  return {
    halbmesser,
    breite: 2 * halbmesser + knopf.breite,
    hoehe: 2 * halbmesser + knopf.hoehe,
  };
}

/** Lage eines Knopfes im Radial: im Uhrzeigersinn, der erste oben. */
export function radialPlatz(i: number, n: number, halbmesser: number): { x: number; y: number } {
  const winkel = -Math.PI / 2 + (2 * Math.PI * i) / n;
  return {
    x: Math.round(halbmesser * Math.cos(winkel)),
    y: Math.round(halbmesser * Math.sin(winkel)),
  };
}

// ── Auswahlschritt mit Suchfeld ────────────────────────────────────────────────────────────

/** Ein Eintrag eines {@link SuchAuswahl}-Schritts. */
export interface SuchEintrag {
  key: string;
  label: string;
  /** Gedämpftes Wort vor dem Eintrag, etwa „Zuordnen“. */
  vorsatz?: string;
  /** Gedämpfter Zusatz hinter dem Eintrag, etwa der Rufname. */
  zusatz?: string | null;
  /** Bezeichnung in Monoschrift (Sprechgruppen). */
  mono?: boolean;
}

/**
 * Ein Schritt im Dialog „Verbinden mit …“ (LLH-2310): Feld mit gefilterter Liste, ganz ohne
 * Zeiger bedienbar. Tippen filtert (das Filtern macht der Aufrufer), Pfeile wählen, Enter
 * übernimmt, Escape geht mit `onZurueck` einen Schritt zurück (sonst schließt der Dialog). Jeder
 * Schritt des Dialogs hat dieses eine Muster, damit sich alle gleich bedienen.
 */
export function SuchAuswahl({
  beschriftung,
  platzhalter,
  listenName,
  kennung,
  suche,
  onSuche,
  eintraege,
  leer,
  onWahl,
  onZurueck,
}: {
  /** Name des Feldes für Vorleser. */
  beschriftung: string;
  platzhalter: string;
  /** Name der Liste für Vorleser. */
  listenName: string;
  /** `data-lfh` der Hülle. */
  kennung: string;
  suche: string;
  onSuche: (suche: string) => void;
  eintraege: readonly SuchEintrag[];
  /** Wortlaut ohne Treffer. */
  leer: string;
  onWahl: (index: number) => void;
  onZurueck?: () => void;
}) {
  const { token, rollen } = useRollen();
  const listeId = useId();
  const [aktiv, setAktiv] = useState(0);
  const liste = useRef<HTMLUListElement | null>(null);
  const index = Math.min(aktiv, Math.max(0, eintraege.length - 1));
  const optionId = (i: number) => `${listeId}-${i}`;
  const taste = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = eintraege.length;
      if (n === 0) return;
      const neu = (index + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
      setAktiv(neu);
      liste.current?.children[neu]?.scrollIntoView?.({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (eintraege.length > 0) onWahl(index);
    } else if (e.key === 'Escape' && onZurueck) {
      e.stopPropagation();
      onZurueck();
    }
  };
  return (
    <div data-lfh={kennung}>
      <Input
        autoFocus
        role="combobox"
        aria-label={beschriftung}
        aria-expanded
        aria-controls={listeId}
        aria-autocomplete="list"
        aria-activedescendant={eintraege.length > 0 ? optionId(index) : undefined}
        placeholder={platzhalter}
        value={suche}
        onChange={(e) => {
          onSuche(e.target.value);
          setAktiv(0);
        }}
        onKeyDown={taste}
      />
      <ul
        ref={liste}
        id={listeId}
        role="listbox"
        aria-label={listenName}
        style={{
          listStyle: 'none',
          margin: 0,
          marginBlockStart: token.marginSM,
          padding: 0,
          maxHeight: '50vh',
          overflowY: 'auto',
        }}
      >
        {eintraege.map((z, i) => (
          <li
            key={z.key}
            id={optionId(i)}
            role="option"
            aria-selected={i === index}
            data-lfh="skizze-verbinden-ziel"
            onClick={() => onWahl(i)}
            onMouseMove={() => setAktiv(i)}
            style={{
              minHeight: token.controlHeight,
              display: 'flex',
              alignItems: 'center',
              gap: token.marginSM,
              paddingInline: token.paddingSM,
              cursor: 'pointer',
              borderInlineStart: randkante(i === index ? rollen.bedien : 'transparent'),
              background: i === index ? wahlGrund() : undefined,
              fontWeight: i === index ? 600 : undefined,
            }}
          >
            {z.vorsatz ? (
              <span style={{ color: rollen.gedaempft, minWidth: '5em' }}>{z.vorsatz}</span>
            ) : null}
            <span style={z.mono ? { fontFamily: token.fontFamilyCode } : undefined}>{z.label}</span>
            {z.zusatz ? <span style={{ color: rollen.gedaempft }}>{z.zusatz}</span> : null}
          </li>
        ))}
      </ul>
      {eintraege.length === 0 ? (
        <Textstufe als="p" ton="gedaempft">
          {leer}
        </Textstufe>
      ) : null}
    </div>
  );
}

const BETRIEBSART_EINTRAEGE: SuchEintrag[] = BETRIEBSART_OPTIONEN.map((o) => ({
  key: o.wert,
  label: o.label,
}));

/**
 * Der zweite Schritt von „‹Name› als Sprechgruppe anlegen“: die Betriebsart, mit Feld und Liste
 * wie jeder Schritt des Dialogs (LLH-2310). Escape geht zurück.
 */
export function BetriebsartAuswahl({
  onWahl,
  onAbbrechen,
}: {
  onWahl: (betriebsart: Betriebsart) => void;
  onAbbrechen: () => void;
}) {
  const [suche, setSuche] = useState('');
  const treffer = useMemo(() => filtereAuswahl(BETRIEBSART_EINTRAEGE, suche), [suche]);
  return (
    <SuchAuswahl
      beschriftung="Betriebsart"
      platzhalter="Betriebsart suchen"
      listenName="Betriebsarten"
      kennung="skizze-betriebsartwahl"
      suche={suche}
      onSuche={setSuche}
      eintraege={treffer}
      leer="Keine Betriebsart gefunden."
      onWahl={(i) => onWahl(treffer[i].key as Betriebsart)}
      onZurueck={onAbbrechen}
    />
  );
}

const ART_EINTRAEGE: SuchEintrag[] = VERBINDUNGSARTEN.map((a) => ({
  key: a,
  label: verbindungsartWort(a),
}));

/**
 * Die Art einer neuen Verbindung (D6): am Fükw Feld und gefilterte Liste wie der erste Schritt
 * von „Verbinden mit …“ (LLH-2310), am Tablet radial um den Finger, ohne Feld (keine
 * Bildschirmtastatur); dort blättern die Pfeiltasten einer angesteckten Tastatur. Medium und
 * Status bekommen Vorgaben und stehen danach im Eigenschaftspaneel. Escape geht zurück.
 */
export function ArtAuswahl({
  radial,
  onWahl,
  onAbbrechen,
}: {
  radial: boolean;
  onWahl: (art: Verbindungsart) => void;
  onAbbrechen: () => void;
}) {
  const { token } = useRollen();
  const [suche, setSuche] = useState('');
  const treffer = useMemo(() => filtereAuswahl(ART_EINTRAEGE, suche), [suche]);
  if (!radial) {
    return (
      <SuchAuswahl
        beschriftung="Art der Verbindung"
        platzhalter="Art suchen"
        listenName="Arten"
        kennung="skizze-artwahl"
        suche={suche}
        onSuche={setSuche}
        eintraege={treffer}
        leer="Keine Art gefunden."
        onWahl={(i) => onWahl(treffer[i].key as Verbindungsart)}
        onZurueck={onAbbrechen}
      />
    );
  }
  const taste = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onAbbrechen();
      return;
    }
    const schritt =
      e.key === 'ArrowRight' || e.key === 'ArrowDown'
        ? 1
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
          ? -1
          : 0;
    if (schritt === 0) return;
    e.preventDefault();
    const knoepfe = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    const n = knoepfe.length;
    const i = knoepfe.findIndex((k) => k === document.activeElement);
    // Steht der Fokus auf „Abbrechen“ in der Mitte, geht es beim ersten bzw. letzten weiter.
    const neu = i < 0 ? (schritt === 1 ? 0 : n - 1) : (i + schritt + n) % n;
    knoepfe[neu]?.focus();
  };
  const knopf = { breite: 7 * token.fontSize + 2 * token.paddingSM, hoehe: token.controlHeight };
  const m = radialMasse(knopf);
  return (
    <div
      role="menu"
      aria-label="Art der Verbindung"
      data-lfh="skizze-artwahl"
      data-radial="true"
      onKeyDown={taste}
      style={{ position: 'relative', width: m.breite, height: m.hoehe, marginInline: 'auto' }}
    >
      {VERBINDUNGSARTEN.map((a, i) => {
        const p = radialPlatz(i, VERBINDUNGSARTEN.length, m.halbmesser);
        return (
          <Button
            key={a}
            role="menuitem"
            autoFocus={i === 0}
            onClick={() => onWahl(a)}
            style={{
              position: 'absolute',
              left: m.breite / 2 + p.x - knopf.breite / 2,
              top: m.hoehe / 2 + p.y - knopf.hoehe / 2,
              width: knopf.breite,
              paddingInline: token.paddingXS,
            }}
          >
            {verbindungsartWort(a)}
          </Button>
        );
      })}
      <Button
        onClick={onAbbrechen}
        style={{
          position: 'absolute',
          left: m.breite / 2 - knopf.breite / 2,
          top: m.hoehe / 2 - knopf.hoehe / 2,
          width: knopf.breite,
        }}
      >
        Abbrechen
      </Button>
    </div>
  );
}

/** Die Artwahl nach einem Zug vom Anschluss auf eine Stelle. */
export function ArtDialog({
  von,
  nach,
  radial,
  onWahl,
  onSchliessen,
}: {
  von: string;
  nach: string;
  radial: boolean;
  onWahl: (art: Verbindungsart) => Promise<unknown>;
  onSchliessen: () => void;
}) {
  const [fehler, setFehler] = useState<unknown>(null);
  const laeuft = useRef(false);
  return (
    <Modal
      open
      title={`Verbindung ${von} – ${nach}`}
      footer={null}
      onCancel={onSchliessen}
      destroyOnHidden
      width={radial ? 'auto' : undefined}
    >
      <ArtAuswahl
        radial={radial}
        onAbbrechen={onSchliessen}
        onWahl={(art) => {
          if (laeuft.current) return;
          laeuft.current = true;
          setFehler(null);
          onWahl(art)
            .then(onSchliessen, setFehler)
            .finally(() => {
              laeuft.current = false;
            });
        }}
      />
      <SpeicherFehler fehler={fehler} />
    </Modal>
  );
}

// ── „Verbinden mit …“ ───────────────────────────────────────────────────────────────────────

/**
 * Suche über Schienen (zuordnen) und Stellen (Punkt-zu-Punkt), ganz ohne Zeiger bedienbar
 * (Spec „Zuordnen mit der Tastatur“): Tippen filtert, Pfeile wählen, Enter bestätigt. Eine Stelle
 * führt zur Artwahl, ein neuer Name zur Betriebsart; beide Schritte bedienen sich wie der erste
 * ({@link SuchAuswahl}, LLH-2310), Escape führt dort zurück, die Suche bleibt stehen.
 */
export function VerbindenDialog({
  netz,
  quelle,
  radial,
  onZuordnen,
  onAnlegenUndZuordnen,
  onVerbinden,
  onSchliessen,
}: {
  netz: Fernmeldenetz;
  quelle: string;
  radial: boolean;
  onZuordnen: (sprechgruppeId: number) => Promise<unknown>;
  /** Legt die einsatzlokale Sprechgruppe an und ordnet sie der Stelle zu. */
  onAnlegenUndZuordnen: (bezeichnung: string, betriebsart: Betriebsart) => Promise<unknown>;
  onVerbinden: (nach: string, art: Verbindungsart) => Promise<unknown>;
  onSchliessen: () => void;
}) {
  const [suche, setSuche] = useState('');
  const [ziel, setZiel] = useState<VerbindenZiel | null>(null);
  const [fehler, setFehler] = useState<unknown>(null);
  const [laeuft, setLaeuft] = useState(false);
  const ziele = useMemo(() => verbindenZiele(netz, quelle, suche), [netz, quelle, suche]);
  const eintraege = useMemo<SuchEintrag[]>(
    () =>
      ziele.map((z) => ({
        key: z.key,
        label: z.label,
        vorsatz: z.art === 'schiene' ? 'Zuordnen' : z.art === 'anlegen' ? 'Anlegen' : 'Verbindung',
        zusatz: z.zusatz,
        mono: z.art === 'schiene',
      })),
    [ziele],
  );
  const name = netz.stellen.find((s) => s.key === quelle)?.bezeichnung ?? quelle;

  const ausfuehren = (p: () => Promise<unknown>) => {
    if (laeuft) return;
    setFehler(null);
    setLaeuft(true);
    p()
      .then(onSchliessen, setFehler)
      .finally(() => setLaeuft(false));
  };
  const waehle = (z: VerbindenZiel | undefined) => {
    if (!z || laeuft) return;
    if (z.art === 'schiene' && z.sprechgruppeId != null) {
      const id = z.sprechgruppeId;
      ausfuehren(() => onZuordnen(id));
    } else setZiel(z);
  };
  const verbindenTitel =
    ziel?.art === 'anlegen'
      ? `Betriebsart der neuen Sprechgruppe „${ziel.name}“`
      : ziel
        ? `Verbindung ${name} – ${ziel.label}`
        : `Verbinden mit … (${name})`;

  return (
    <Modal
      open
      title={verbindenTitel}
      footer={null}
      onCancel={onSchliessen}
      destroyOnHidden
      width={ziel && ziel.art !== 'anlegen' && radial ? 'auto' : undefined}
    >
      <div data-lfh="skizze-verbinden-dialog">
        {ziel?.art === 'anlegen' ? (
          <BetriebsartAuswahl
            onAbbrechen={() => setZiel(null)}
            onWahl={(betriebsart) =>
              ausfuehren(() => onAnlegenUndZuordnen(ziel.name ?? '', betriebsart))
            }
          />
        ) : ziel ? (
          <ArtAuswahl
            radial={radial}
            onAbbrechen={() => setZiel(null)}
            onWahl={(art) => ausfuehren(() => onVerbinden(ziel.key, art))}
          />
        ) : (
          <SuchAuswahl
            beschriftung="Sprechgruppe oder Stelle suchen"
            platzhalter="Sprechgruppe oder Stelle suchen"
            listenName="Ziele"
            kennung="skizze-verbinden-suche"
            suche={suche}
            onSuche={setSuche}
            eintraege={eintraege}
            leer="Kein Ziel gefunden."
            onWahl={(i) => waehle(ziele[i])}
          />
        )}
        <SpeicherFehler fehler={fehler} />
      </div>
    </Modal>
  );
}

// ── Rückfrage ────────────────────────────────────────────────────────────────────────────────

/** Rückfrage vor einer Handlung, die nicht nur zurückgenommen wird (Leitlinie Datensatz-Aktionen). */
export function Rueckfrage({
  titel,
  text,
  okText,
  onOk,
  onSchliessen,
}: {
  titel: string;
  text: string;
  okText: string;
  onOk: () => Promise<unknown>;
  onSchliessen: () => void;
}) {
  const [fehler, setFehler] = useState<unknown>(null);
  const [laeuft, setLaeuft] = useState(false);
  return (
    <Modal
      open
      title={titel}
      okText={okText}
      cancelText="Abbrechen"
      okButtonProps={{ danger: true, loading: laeuft }}
      onOk={() => {
        setFehler(null);
        setLaeuft(true);
        onOk()
          .then(onSchliessen, setFehler)
          .finally(() => setLaeuft(false));
      }}
      onCancel={onSchliessen}
      destroyOnHidden
    >
      <Typography.Paragraph>{text}</Typography.Paragraph>
      <SpeicherFehler fehler={fehler} />
    </Modal>
  );
}
