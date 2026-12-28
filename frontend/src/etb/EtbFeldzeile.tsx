import { AutoComplete, Button, Dropdown, Input, type InputRef, type RefSelectProps } from 'antd';
import type { Dayjs } from 'dayjs';
import { useState, type ComponentRef, type CSSProperties, type ReactNode, type Ref } from 'react';
import type { EtbTyp, MeldeWeg } from '../api/types';
import { ETB_PARTEI_MAX } from '../api/eingabegrenzen';
import { ZeitpunktEingabe, type ZeitHinweis } from '../anzeige/ZeitpunktEingabe';
import { uhrzeit } from '../anzeige/zeitDarstellung';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import StammdatenFeld, { type Vorschlagsquelle } from '../components/StammdatenFeld';
import { FELD_KLASSE, Segmentleiste, schriftStil, useRollen } from '../components/instrument';
import { Select } from '../components/Select';
import { useMinutenTakt } from '../components/useMinutenTakt';
import { serverJetzt } from '../offline/serveruhr';
import { etbTyp, etbTypFarbe } from '../theme/statusFarben';
import BuchstabierHilfe from './BuchstabierHilfe';
import { MELDEWEG_OPTIONEN, TYP_BEFEHLE, type MetadatenWerte } from './schnellerfassungModell';
import './etbFeldzeile.css';

/*
 * Feldzeile der ETB-Erfassung (Change `kwc2yszv-etb-neuentwurf`, design.md D2; Spec
 * `etb-schnellerfassung-tastatur`, „Feste Felder der Erfassung“). Typ, Zeit, Von, An und Meldeweg
 * stehen als feste, beschriftete Felder über dem Inhalt, in der Reihenfolge des Papier-ETB; Tab
 * läuft sie der Reihe nach ab und danach in den Inhalt. Es gibt keinen „offenen Editor“ mehr: jedes
 * Feld schreibt direkt in `metadaten`, ein Wert gilt, sobald das Feld verlassen wird. Enter in einem
 * Feld übernimmt und springt in den Inhalt (`onFertig`), gesendet wird nur aus dem Inhalt.
 */

/** Die Typen der Feldzeile in der Folge des Entwurfs: Meldung, Anordnung, Entscheidung, Lage. */
const TYPEN: readonly EtbTyp[] = TYP_BEFEHLE;

/** Name der Typgruppe (Spec „Typwort statt Slash-Präfix“). */
export const TYP_GRUPPE = 'Typ des Eintrags';

/** Wortlaut der fehlenden Pflichtseite am Feld und in der Fußzeile. */
export const FEHLT: Record<'von' | 'an', string> = {
  von: 'Absender fehlt',
  an: 'Empfänger fehlt',
};

/**
 * Ein Grund für die Seiten, die ohne Standard der Rufname der Abfrage füllt (LLH-1764): EINE
 * Meldung statt je Seite, und sie nennt den Weg, weil die Abfrage über der Zeile steht.
 */
export function rufnameFehltText(seiten: readonly ('von' | 'an')[]): string {
  const was = seiten.length > 1 ? 'Absender und Empfänger fehlen' : FEHLT[seiten[0]];
  return `${was} – Rufname oben eintragen`;
}

/** Ref eines Vorschlagsfelds (antds `AutoComplete` in `StammdatenFeld`). */
export type ParteiRef = ComponentRef<typeof AutoComplete>;

export interface FeldRefs {
  zeit: Ref<InputRef>;
  von: Ref<ParteiRef>;
  an: Ref<ParteiRef>;
  meldeweg: Ref<RefSelectProps>;
  veranlassung: Ref<InputRef>;
}

/** Ein Typ als Knopf mit Pfeil und Menü (unter `md`, Spec „Typwort statt Slash-Präfix“). */
export function TypKnopf({
  typ,
  gesperrt,
  onTyp,
  typen = TYPEN,
}: {
  typ: EtbTyp;
  gesperrt: boolean;
  onTyp: (typ: EtbTyp) => void;
  typen?: readonly EtbTyp[];
}) {
  const { token } = useRollen();
  const farbe = etbTypFarbe(typ, token);
  return (
    <Dropdown
      trigger={['click']}
      autoFocus
      disabled={gesperrt}
      menu={{
        items: typen.map((t) => ({
          key: t,
          label: (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: token.marginXS }}>
              <span
                aria-hidden="true"
                data-lfh="typ-punkt"
                style={{
                  width: 6,
                  height: 6,
                  flex: '0 0 6px',
                  background: etbTypFarbe(t, token).kante,
                }}
              />
              {etbTyp[t].label}
            </span>
          ),
        })),
        selectable: true,
        selectedKeys: [typ],
        onClick: ({ key }) => onTyp(key as EtbTyp),
      }}
    >
      <Button
        disabled={gesperrt}
        aria-label={`${TYP_GRUPPE}: ${etbTyp[typ].label}`}
        style={{ font: 'inherit', color: farbe.wort, boxShadow: `inset 0 -2px 0 ${farbe.kante}` }}
      >
        <span
          aria-hidden="true"
          style={{ width: 6, height: 6, flex: '0 0 6px', background: farbe.kante }}
        />
        {etbTyp[typ].label} ▾
      </Button>
    </Dropdown>
  );
}

/** Beschriftetes Feld: das Wort links, das Feld daneben (ab `md`) oder darin (Handschirm). */
function Beschriftet({
  label,
  children,
  schmal,
  style,
}: {
  label: string;
  children: ReactNode;
  schmal: boolean;
  style?: CSSProperties;
}) {
  const { token, rollen } = useRollen();
  return (
    <span
      data-lfh="etb-feld"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: token.marginXS,
        minWidth: 0,
        ...(schmal ? { width: '100%' } : {}),
        ...style,
      }}
    >
      <span
        aria-hidden="true"
        style={{
          ...schriftStil('textKlein'),
          color: rollen.text2,
          flex: '0 0 auto',
          ...(schmal ? { width: 32 } : {}),
        }}
      >
        {label}
      </span>
      {children}
    </span>
  );
}

interface ParteiFeldProps {
  feld: 'von' | 'an';
  /** Was das Feld zeigt: ausdrücklich Gesetztes oder die Vorgabe des Typs. */
  wert: string | undefined;
  /** Der angezeigte Wert kommt aus der Vorgabe (eigene Stelle). */
  ausVorgabe: boolean;
  quellen: readonly Vorschlagsquelle[];
  fehler: boolean;
  fehlerId?: string;
  gesperrt: boolean;
  feldRef: Ref<ParteiRef>;
  breite: number | string;
  onSetzen: (feld: 'von' | 'an', wert: string | undefined) => void;
  onFertig: () => void;
}

/**
 * Von oder An als Vorschlagsfeld (Spec `stammdaten-feld`). Solange nicht getippt wird, zeigt es den
 * wirksamen Wert; getippter Text gilt beim Verlassen, bei Enter oder mit einem Vorschlag. Leer
 * verlassen heißt „nicht ausdrücklich gesetzt“: dann gilt wieder die Vorgabe des Typs. Wer die
 * Vorgabe unverändert verlässt, setzt nichts — ein Typwechsel wendet die Vorgabe dann neu an.
 */
function ParteiFeld({
  feld,
  wert,
  ausVorgabe,
  quellen,
  fehler,
  fehlerId,
  gesperrt,
  feldRef,
  breite,
  onSetzen,
  onFertig,
}: ParteiFeldProps) {
  /** Getippter Text; `null` = es wird nicht getippt, das Feld zeigt den wirksamen Wert. */
  const [text, setText] = useState<string | null>(null);
  const label = feld === 'von' ? 'Von' : 'An';

  function uebernimm(roh: string) {
    setText(null);
    const neu = roh.trim();
    if (ausVorgabe && neu === wert) return;
    onSetzen(feld, neu === '' ? undefined : neu);
  }

  return (
    <span
      data-lfh={`etb-feld-${feld}`}
      data-vorgabe={ausVorgabe ? 'ja' : undefined}
      title={ausVorgabe ? 'Vorgabe: eigene Stelle' : undefined}
      style={{ display: 'inline-flex', minWidth: 0, width: breite }}
      // Beim Betreten ist der Wert markiert: wer tippt, ersetzt die Vorgabe, statt an „ELW 1“
      // anzuhängen (wie das Feld Zeit).
      onFocus={(e) => {
        const feld = e.target;
        if (!(feld instanceof HTMLInputElement) || text !== null) return;
        // Nach dem Bild: ein Mausklick setzte die Schreibmarke sonst gleich wieder. Nur, solange
        // noch niemand getippt hat: ein Tastendruck vor dem Bild würde sonst markiert und vom
        // nächsten überschrieben („Florian“ würde „lorian“).
        const beimBetreten = feld.value;
        requestAnimationFrame(() => {
          if (document.activeElement === feld && feld.value === beimBetreten) feld.select();
        });
      }}
      onBlur={(e) => {
        // Nur, wenn der Fokus das Feld samt Liste verlässt (die Liste hängt im Portal).
        const ziel = e.relatedTarget as Node | null;
        if (ziel && e.currentTarget.contains(ziel)) return;
        if (text !== null) uebernimm(text);
      }}
    >
      <StammdatenFeld
        nurText
        ref={feldRef}
        aria-label={label}
        aria-invalid={fehler || undefined}
        aria-describedby={fehler ? fehlerId : undefined}
        disabled={gesperrt}
        placeholder={feld === 'von' ? 'Absender' : 'Empfänger'}
        maxLength={ETB_PARTEI_MAX}
        // Die Marke „frei“ steht in der Zeile, nicht darunter: die Feldzeile hat ein Höhenbudget.
        style={{ width: '100%', flexWrap: 'nowrap' }}
        quellen={quellen}
        value={text ?? wert ?? ''}
        onChange={setText}
        onWahl={(v) => uebernimm(v.wert)}
        onEnter={(t) => uebernimm(t)}
        // Nur Enter springt in den Inhalt; Tab gibt der Browser an das nächste Feld weiter
        // (Spec `stammdaten-feld`, „Tab nach dem Tippen“).
        onUebernahme={(u) => {
          // Der Freitext-Eintrag per Klick ruft weder `onWahl` noch `onEnter` (Review E7).
          if (!u.vorschlag) uebernimm(u.text);
          if (u.weg === 'enter') onFertig();
        }}
        onEscape={() => setText(null)}
      />
      {/* Buchstabierhilfe (LFH-110), additiv und ohne Tab-Stopp. */}
      <BuchstabierHilfe text={text ?? wert ?? ''} zu={label} ohneTabstopp disabled={gesperrt} />
    </span>
  );
}

export interface EtbFeldzeileProps {
  /** `null` in der Berichtigung: der Typ ist dort fest. */
  typ: EtbTyp | null;
  onTyp: (typ: EtbTyp) => void;
  /** Die wählbaren Typen (Mitarbeit: Meldung und Lage, LLH-1817); fehlt: alle vier. */
  typen?: readonly EtbTyp[];
  metadaten: MetadatenWerte;
  wirksam: MetadatenWerte;
  ausVorgabe: (feld: 'von' | 'an') => boolean;
  quellen: readonly Vorschlagsquelle[];
  onFeld: <F extends keyof MetadatenWerte>(feld: F, wert: MetadatenWerte[F]) => void;
  onFertig: () => void;
  /** Fehlende Pflichtseiten nach einem Sendeversuch, mit der Kennung ihres Grunds. */
  pflicht: ('von' | 'an')[];
  pflichtId: (feld: 'von' | 'an') => string;
  /** Grund am Feld Zeit (Zukunft, unlesbares `/zeit`, angehaltenes Senden) und seine Kennung. */
  zeitGrund: string | null;
  zeitGrundId: string;
  /** Die Fußzeile nennt unter `zeitGrundId` etwas zum Feld Zeit (Grund oder Hinweis). */
  zeitBeschrieben?: boolean;
  /**
   * Hinweis des Felds Zeit (Grund, Deutung, „gestern“) für die Fußzeile: im 190 px schmalen Feld
   * verdrängte er die Eingabe (LLH-1917).
   */
  onZeitHinweis?: (hinweis: ZeitHinweis | null) => void;
  /** Das Feld Zeit hat eine unlesbare Eingabe verworfen (Grund) oder nicht mehr (`null`), LLH-1866. */
  onZeitDiscard?: (grund: string | null) => void;
  /** Steigt, wenn das Feld Zeit neu einhängen soll (eine Zeit aus `/zeit`, LLH-1866). */
  zeitFeldKey?: number;
  /** Die Ereigniszeit weicht ab (Nachtrag): Feld in der Achtungsrolle. */
  nachtrag: boolean;
  veranlassungOffen: boolean;
  onVeranlassungSchliessen: () => void;
  gesperrt: boolean;
  schmal: boolean;
  /**
   * Niedriges Fenster ab `md` (`useViewport().istNiedrigBei`): Typ-Knopf, Felder und `anhang` (die Fußzeile)
   * stehen in einer waagerecht rollenden Zeile.
   */
  einzeilig?: boolean;
  /** Was im einzeiligen Modus hinter den Feldern in derselben Zeile steht (Fußzeile). */
  anhang?: ReactNode;
  refs: FeldRefs;
}

export default function EtbFeldzeile({
  typ,
  onTyp,
  typen = TYPEN,
  metadaten,
  wirksam,
  ausVorgabe,
  quellen,
  onFeld,
  onFertig,
  pflicht,
  pflichtId,
  zeitGrund,
  zeitGrundId,
  zeitBeschrieben = false,
  onZeitHinweis,
  onZeitDiscard,
  zeitFeldKey = 0,
  nachtrag,
  veranlassungOffen,
  onVeranlassungSchliessen,
  gesperrt,
  schmal,
  einzeilig = false,
  anhang,
  refs,
}: EtbFeldzeileProps) {
  const { token } = useRollen();
  const { konventionen } = useAnzeigeKonventionen();
  // Der Platzhalter nennt die Uhrzeit von „jetzt“ und läuft mit der Minute (`useMinutenTakt`).
  useMinutenTakt();
  const jetztText = uhrzeit(serverJetzt(), konventionen);

  const zeit = (
    <Beschriftet label="Zeit" schmal={schmal}>
      <ZeitpunktEingabe
        key={zeitFeldKey}
        art="ereignis"
        kurzAnzeige
        kalenderOhneTabstopp
        ref={refs.zeit}
        aria-label="Zeit"
        aria-describedby={zeitGrund || zeitBeschrieben ? zeitGrundId : undefined}
        aria-invalid={zeitGrund ? true : undefined}
        data-lfh="etb-feld-zeit"
        data-nachtrag={nachtrag ? 'ja' : undefined}
        disabled={gesperrt}
        placeholder={`jetzt · ${jetztText}`}
        status={zeitGrund ? 'error' : nachtrag ? 'warning' : undefined}
        style={{ width: schmal ? '100%' : 190 }}
        value={metadaten.ereigniszeit ?? null}
        onChange={(v: Dayjs | null) => onFeld('ereigniszeit', v ?? undefined)}
        onOk={() => onFertig()}
        onDiscard={onZeitDiscard}
        onHinweis={onZeitHinweis}
      />
    </Beschriftet>
  );

  const partei = (feld: 'von' | 'an') => (
    <Beschriftet label={feld === 'von' ? 'Von' : 'An'} schmal={schmal}>
      <ParteiFeld
        feld={feld}
        wert={wirksam[feld]}
        ausVorgabe={ausVorgabe(feld)}
        quellen={quellen}
        fehler={pflicht.includes(feld)}
        fehlerId={pflichtId(feld)}
        gesperrt={gesperrt}
        feldRef={refs[feld]}
        breite={schmal ? '100%' : feld === 'von' ? 250 : 220}
        onSetzen={(f, w) => onFeld(f, w)}
        onFertig={onFertig}
      />
    </Beschriftet>
  );

  const meldeweg = (
    <Beschriftet label="Weg" schmal={schmal}>
      {/* Breite über die Hülle (Feldstufe `kurz`); `FELD_KLASSE` streckt die Auswahl auf sie. */}
      <span className={FELD_KLASSE} style={{ width: schmal ? '100%' : 'var(--lfh-feld-kurz)' }}>
        <Select<MeldeWeg>
          ref={refs.meldeweg}
          aria-label="Meldeweg"
          disabled={gesperrt}
          allowClear
          placeholder="–"
          options={MELDEWEG_OPTIONEN}
          value={metadaten.meldeweg ?? null}
          onChange={(v) => onFeld('meldeweg', v ?? undefined)}
          onSelect={() => onFertig()}
        />
      </span>
    </Beschriftet>
  );

  const veranlassung = (veranlassungOffen || metadaten.veranlassung) && (
    <Beschriftet label="Veranlassung" schmal={schmal}>
      {/* Breite über die Hülle (Feldstufe `schmal`). */}
      <span className={FELD_KLASSE} style={{ width: schmal ? '100%' : 'var(--lfh-feld-schmal)' }}>
        <Input
          ref={refs.veranlassung}
          aria-label="Veranlassung"
          disabled={gesperrt}
          maxLength={ETB_PARTEI_MAX}
          value={metadaten.veranlassung ?? ''}
          onChange={(e) => onFeld('veranlassung', e.target.value || undefined)}
          onPressEnter={() => onFertig()}
          onBlur={(e) => {
            if (!e.target.value.trim()) {
              onFeld('veranlassung', undefined);
              onVeranlassungSchliessen();
            }
          }}
        />
      </span>
    </Beschriftet>
  );

  if (schmal) {
    // Handschirm (Zeichenfläche „Handy schreiben“): Zeit und Weg nebeneinander, Von und An auf
    // voller Breite. Den Typ trägt der Knopf vor dem Inhalt; er steht auch eingeklappt.
    return (
      <div
        data-lfh="etb-feldzeile"
        style={{ display: 'flex', flexDirection: 'column', gap: token.marginXS }}
      >
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
            gap: token.marginXS,
          }}
        >
          {zeit}
          {meldeweg}
        </div>
        {partei('von')}
        {partei('an')}
        {veranlassung}
      </div>
    );
  }

  if (einzeilig) {
    return (
      <div
        data-lfh="etb-feldzeile"
        data-einzeilig="ja"
        style={{
          display: 'flex',
          flexWrap: 'nowrap',
          overflowX: 'auto',
          minWidth: 0,
          alignItems: 'center',
          columnGap: token.marginSM,
        }}
      >
        {typ != null && <TypKnopf typ={typ} gesperrt={gesperrt} onTyp={onTyp} typen={typen} />}
        {zeit}
        {partei('von')}
        {partei('an')}
        {meldeweg}
        {veranlassung}
        {anhang}
      </div>
    );
  }

  return (
    <div
      data-lfh="etb-feldzeile"
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        columnGap: token.marginSM,
        rowGap: token.marginXS,
      }}
    >
      {typ != null && (
        <Segmentleiste<EtbTyp>
          beschriftung={TYP_GRUPPE}
          wert={typ}
          onWechsel={(t) => {
            if (!gesperrt) onTyp(t);
          }}
          optionen={typen.map((t) => {
            const farbe = etbTypFarbe(t, token);
            return {
              wert: t,
              label: etbTyp[t].label,
              punkt: farbe.kante,
              kante: farbe.kante,
              // Beim Senden steht der Typ fest; das Segment nennt den Grund (Segmentleiste).
              gesperrt: gesperrt ? 'Eintrag wird gesendet' : undefined,
            };
          })}
        />
      )}
      {zeit}
      {partei('von')}
      {partei('an')}
      {meldeweg}
      {veranlassung}
    </div>
  );
}
