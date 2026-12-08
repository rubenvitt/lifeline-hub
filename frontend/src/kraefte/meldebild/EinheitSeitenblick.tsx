import { Button, Drawer } from 'antd';
import type { AbrufZustand } from '../../api/abrufZustand';
import type { Dayjs } from 'dayjs';
import { useEffect, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { StaerkeSchreibweise } from '../../anzeige/KuerzelErklaerung';
import { staerkeText } from '../../anzeige/staerke';
import { zeitKurz } from '../../anzeige/zeitDarstellung';
import { HERVORGEHOBEN } from '../../components/Datensicht';
import {
  Augenbraue,
  Datenfeld,
  Datenraster,
  Status,
  schriftStil,
  useRollen,
} from '../../components/instrument';
import { statusFlaeche } from '../../components/instrument/statusFlaeche';
import { KennungsLink } from '../../components/kennungsLink';
import { ZeilenFehler } from '../../components/SpeicherHinweis';
import type { ZeilenGrund } from '../../components/useZeilenFehler';
import { useViewport } from '../../components/useViewport';
import { MODUL_AUFTRAEGE_GESPERRT } from '../../components/nurAnsicht';
import { KEINE_BERECHTIGUNG } from '../../einsatz/modulRegistry';
import { MELDEWEG_WORT } from '../../meldungen/rueckmeldung';
import { auftraegePfad, einheitDetailPfad, einsatzabschnittePfad } from '../../routing/deeplinks';
import type { SchichtplanGrenzwerte } from '../../api/types';
import DauerMitEinstufung from '../DauerMitEinstufung';
import EinheitZeichen from '../EinheitZeichen';
import KraeftebaumZelle, { type SprungGesperrt } from '../KraeftebaumZelle';
import { besatzungText } from '../kraeftebaumKern';
import type { RasterZeile, RueckmeldungAnzeige } from '../meldebildRaster';
import { ankerText, type Einstufung, type LaufendeDauer } from '../zeitachse';
import { rueckmeldungText } from './einheitenSpalten';
import type { AbloesungPlanen } from './abloesungAusweg';
import type { Hinweis } from './hinweise';
import { lagewort } from './lagewort';
import {
  HelferTelefon,
  HelferZeichen,
  useSeitenblickHelfer,
  type SeitenblickHelfer,
} from './seitenblickHelfer';

/**
 * Seitenblick einer Einheit (LLH-2241, design.md D6): die ganze Einheit auf einen Blick, rechts
 * als Drawer, am Handy als Vollbild. Nur ansehen (`frontend/AGENTS.md`, „Nur ansehen: Drawer“);
 * bedient wird allein der Status: der Handstatus einer Einheit ohne Fahrzeug, der FMS-Status
 * jedes Fahrzeugs (LLH-2245) und der Status jedes Materialpostens (LLH-2431), alle als Auslöser an
 * der Statusanzeige. Personen stehen nur zum Lesen. Ein Hinweis trägt seinen Ausweg als Knopf
 * („Rückmeldung erfassen“, „Desinfektion erfassen“). Was die Einheit nennt (Abschnitt, Auftrag, Fahrzeuge, Personen, Material),
 * führt auf dessen Ansicht (LLH-2275, „Eine Verknüpfung steht an beiden Enden“).
 *
 * Datenquelle ist die Einheitenzeile des UNGEFILTERTEN Rasters: auch wenn die Suche nur eine
 * Person trifft, steht hier die ganze Einheit, und `markiert` hebt den Treffer hervor.
 */
export interface ImEinsatzEintrag {
  dauer: LaufendeDauer;
  einstufung: Einstufung | null;
}

interface EinheitSeitenblickProps {
  einsatzId: number;
  /** Die Einheitenzeile aus `rasterVoll`; `null` schließt. */
  zeile: RasterZeile | null;
  rueckmeldung: RueckmeldungAnzeige | null;
  imEinsatz: ImEinsatzEintrag | null;
  grenzwerte?: SchichtplanGrenzwerte;
  hinweise: readonly Hinweis[];
  /** Zustand der Aufträge: gesperrt, Fehler und Laden heißen nicht „kein Auftrag“. */
  auftraege: AbrufZustand;
  /** Ohne Freigabe oder Liste des Personals sind Stärke und Besatzung unbekannt, nie 0 (LLH-1462). */
  personalBekannt: boolean;
  /** Schlüssel einer Mittelzeile, die hervorgehoben und in den Blick gerollt wird. */
  markiert: string | null;
  jetzt: Dayjs;
  /** Auslöser für den Handstatus; `null` ohne Schreibrecht. */
  handStatus: ((z: RasterZeile) => ReactNode) | null;
  handFehler: ZeilenGrund | null;
  /**
   * Auslöser für den FMS-Status einer Fahrzeugzeile (LLH-2245, Schreibweg
   * `kraefte/useFahrzeugStatusWechsel.ts`); `null` ohne Schreibrecht oder Katalog, dann bleibt der
   * Status lesend. Liefert er für eine Zeile `null`, ebenso.
   */
  fahrzeugStatus: ((z: RasterZeile) => ReactNode) | null;
  /** Grund einer Ablehnung je Fahrzeug (`mittelId`), unter dessen Zeile. */
  fahrzeugFehler: (efId: number) => ZeilenGrund | null;
  sprungGesperrt: SprungGesperrt;
  /** Wirksamer Abschnitt der Einheit: Ziel ihres Abschnittsnamens (LLH-2275); fehlt er, Text. */
  abschnittVon?: (einheitId: number) => number | null;
  /**
   * Darf die Helfer-Übersicht gelesen werden (`hatRecht(…, 'incident:helpers')`, LLH-2282)? Nur dann
   * zeigen Personen mit aktivem Helfer das Zeichen „Helfer-App“ und die Telefonnummer (LLH-2393).
   */
  helferLesbar?: boolean;
  /**
   * Ausweg der Rückmeldung (LLH-2274, `frontend/AGENTS.md`, „Ein Hinweis trägt seinen Ausweg“):
   * öffnet die vorbelegte Erfassung, oder gesperrt mit Kurzgrund. Fehlt er, gibt es keinen Knopf
   * (etwa ohne lesbare Meldungen).
   */
  rueckmeldungErfassen?: RueckmeldungErfassen | null;
  /**
   * Auslöser für den Status einer Materialzeile (LLH-2431, derselbe Schreibweg wie Materialliste
   * und „Material am Ort“: `kraefte/useMaterialStatusWechsel.tsx`); `null` ohne Schreibrecht, dann
   * bleibt der Status lesend. Liefert er für eine Zeile `null`, ebenso.
   */
  materialStatus?: ((z: RasterZeile) => ReactNode) | null;
  /** Grund einer Ablehnung je Posten (`mittelId`), unter dessen Zeile. */
  materialFehler?: (emId: number) => ZeilenGrund | null;
  /**
   * Ausweg des Hinweises „Desinfektion nötig“ (LLH-2431, `frontend/AGENTS.md`, „Ein Hinweis trägt
   * seinen Ausweg“), je Mittelzeile (`mittelKey`): erfasst die Desinfektion, oder gesperrt mit
   * Kurzgrund. `null` für jeden anderen Zustand des Postens.
   */
  desinfektionErfassen?: (mittelKey: string) => DesinfektionErfassen | null;
  /**
   * Ziel von „Besatzung erfassen“ an einem Fahrzeug ohne erfasste Besatzung (LLH-2431): die
   * Fahrzeugliste mit aufgeklappter Besatzung. Fehlt es oder liefert es `null` (nur Ansicht),
   * bleibt es beim Text: „Besatzung nicht erfasst“ ist ein neutraler Stand ohne Gelb oder Rot und
   * steht an jedem Fahrzeug; ein gesperrter Knopf mit Kurzgrund je Zeile wäre dort nur Lärm.
   */
  besatzungZiel?: (z: RasterZeile) => string | null;
  /**
   * Ausweg der Hinweise „Dienst zu lang“ und „Ruhe zu kurz“ (LLH-2501): „Ablösung planen“ springt
   * auf die Schicht der Einheit (`abloesungAusweg.ts`), oder gesperrt mit Kurzgrund. Fehlt er,
   * gibt es keinen Knopf.
   */
  abloesungPlanen?: AbloesungPlanen | null;
  onEinheit: (einheitId: number) => void;
  onSchliessen: () => void;
}

export type RueckmeldungErfassen = { onOeffnen: () => void } | { gesperrt: string };
export type DesinfektionErfassen =
  | {
      onErfassen: () => void;
      laeuft?: boolean;
      /** Ein anderer Statuswechsel läuft: der Knopf wartet sichtbar, statt den Klick zu schlucken. */
      wartet?: boolean;
      /** Grund der letzten Ablehnung, am Hinweis: dort wurde gehandelt. */
      fehler?: ZeilenGrund | null;
    }
  | { gesperrt: string };

/** Der Knopf eines Auswegs am Hinweis; gesperrt steht der Grund sichtbar daneben (M16). */
function AuswegKnopf({
  lfh,
  text,
  name,
  onClick,
  gesperrt,
  laeuft,
  wartet = false,
}: {
  lfh: string;
  text: string;
  /** Zugänglicher Name mit der Kennung der Zeile, wenn der Knopf mehrfach stehen kann. */
  name?: string;
  onClick?: () => void;
  gesperrt: string | null;
  laeuft?: boolean;
  /** Kurz gesperrt ohne Grundtext, solange ein anderer Schreibweg derselben Art läuft. */
  wartet?: boolean;
}) {
  const { token, rollen } = useRollen();
  return (
    <span
      style={{
        display: 'inline-flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: token.marginXS,
      }}
    >
      <Button
        data-lfh={lfh}
        aria-label={name}
        disabled={gesperrt != null || wartet}
        loading={laeuft}
        onClick={onClick}
      >
        {text}
      </Button>
      {gesperrt && (
        <span style={{ ...schriftStil('textKlein'), color: rollen.gedaempft }}>{gesperrt}</span>
      )}
    </span>
  );
}

function RueckmeldungKnopf({ erfassen }: { erfassen: RueckmeldungErfassen }) {
  return (
    <AuswegKnopf
      lfh="rueckmeldung-erfassen"
      text="Rückmeldung erfassen"
      onClick={'onOeffnen' in erfassen ? erfassen.onOeffnen : undefined}
      gesperrt={'gesperrt' in erfassen ? erfassen.gesperrt : null}
    />
  );
}

/** „Desinfektion erfassen“ setzt den Posten wieder einsatzbereit, mit Quittung und Rückweg. */
function DesinfektionKnopf({
  erfassen,
  posten,
}: {
  erfassen: DesinfektionErfassen;
  posten: string | null;
}) {
  return (
    <AuswegKnopf
      lfh="desinfektion-erfassen"
      text="Desinfektion erfassen"
      name={posten ? `Desinfektion erfassen für ${posten}` : undefined}
      onClick={'onErfassen' in erfassen ? erfassen.onErfassen : undefined}
      gesperrt={'gesperrt' in erfassen ? erfassen.gesperrt : null}
      laeuft={'onErfassen' in erfassen ? erfassen.laeuft : undefined}
      wartet={'onErfassen' in erfassen ? erfassen.wartet : undefined}
    />
  );
}

function istDienstHinweis(h: Hinweis): boolean {
  return h.art === 'dienst_zu_lang' || h.art === 'ruhe_zu_kurz';
}

function istRueckmeldungHinweis(h: Hinweis): boolean {
  return h.art === 'rueckmeldung_keine' || h.art === 'rueckmeldung_ueberfaellig';
}

export const SEITENBLICK_BREITE = 480;

/** Wie die Lage-Spalte der Liste: ein gesperrtes oder fehlendes Modul ist nie „kein Auftrag“. */
function auftragText(zustand: AbrufZustand, z: RasterZeile): string {
  if (zustand === 'gesperrt') return MODUL_AUFTRAEGE_GESPERRT;
  if (zustand === 'fehler') return 'Aufträge nicht abrufbar';
  if (zustand === 'laden') return '…';
  const a = z.auftrag;
  if (!a) return 'kein Auftrag';
  return [a.nr != null ? `Nr. ${a.nr}` : null, a.text].filter(Boolean).join(' ');
}

/** Der Auftrag führt auf seine Zeile, wie in der Lage-Spalte der Liste (`einheitenSpalten`). */
function AuftragAngabe({
  zustand,
  zeile: z,
  einsatzId,
}: {
  zustand: AbrufZustand;
  zeile: RasterZeile;
  einsatzId: number;
}) {
  const text = auftragText(zustand, z);
  return zustand === 'daten' && z.auftrag ? (
    <KennungsLink to={auftraegePfad(einsatzId, { auftrag: z.auftrag.id })}>{text}</KennungsLink>
  ) : (
    <>{text}</>
  );
}

function Abschnitt({ titel, children }: { titel: string; children: ReactNode }) {
  const { token } = useRollen();
  return (
    <section
      aria-label={titel}
      style={{ display: 'flex', flexDirection: 'column', gap: token.marginXS }}
    >
      <Augenbraue als="h3" style={{ margin: 0 }}>
        {titel}
      </Augenbraue>
      {children}
    </section>
  );
}

function MittelZeile({
  zeile: z,
  einsatzId,
  gesperrt,
  markiert,
  einzug = 0,
  nebentext,
  nebenaktion,
  ausloeser,
  helfer,
}: {
  zeile: RasterZeile;
  einsatzId: number;
  gesperrt: SprungGesperrt;
  markiert: string | null;
  einzug?: number;
  nebentext?: string | null;
  /** Ein Sprung unter dem Namen, etwa „Besatzung erfassen“ (LLH-2431). */
  nebenaktion?: ReactNode;
  /** Bedienbarer Status statt der Anzeige (`frontend/AGENTS.md`, „Statuswechsel in Kräfte-Listen“). */
  ausloeser?: ReactNode;
  /** Aktiver Helfer der Person: Zeichen am Namen, Telefon rechts. */
  helfer?: SeitenblickHelfer;
}) {
  const { token, rollen } = useRollen();
  return (
    <div
      data-lfh="seitenblick-mittel"
      data-key={z.key}
      className={z.key === markiert ? HERVORGEHOBEN : undefined}
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: token.marginXS,
        paddingBlock: token.paddingXXS,
        paddingInlineStart: einzug,
        borderBlockEnd: `1px solid ${rollen.linie}`,
      }}
    >
      {/* Der Name nimmt den Platz: Telefon und Status stehen zusammen rechts. */}
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: token.marginXS }}>
          <KraeftebaumZelle zeile={z} einsatzId={einsatzId} gesperrt={gesperrt} />
          {helfer && <HelferZeichen />}
        </span>
        {nebentext && (
          <span style={{ display: 'block', ...schriftStil('textKlein'), color: rollen.gedaempft }}>
            {nebentext}
          </span>
        )}
        {nebenaktion && <span style={{ display: 'block' }}>{nebenaktion}</span>}
      </span>
      {helfer && <HelferTelefon phone={helfer.phone} />}
      {ausloeser ??
        (z.status && (
          <Status
            groesse="klein"
            ton={z.status.ton}
            code={z.status.code ?? undefined}
            wort={z.status.wort}
            trenner
          />
        ))}
    </div>
  );
}

export default function EinheitSeitenblick({
  einsatzId,
  zeile: z,
  rueckmeldung,
  imEinsatz,
  grenzwerte,
  hinweise,
  auftraege,
  personalBekannt,
  markiert,
  jetzt,
  handStatus,
  handFehler,
  fahrzeugStatus,
  fahrzeugFehler,
  sprungGesperrt,
  abschnittVon,
  helferLesbar = false,
  rueckmeldungErfassen = null,
  materialStatus = null,
  materialFehler,
  desinfektionErfassen,
  besatzungZiel,
  abloesungPlanen = null,
  onEinheit,
  onSchliessen,
}: EinheitSeitenblickProps) {
  const { token, rollen } = useRollen();
  const { istSchmal } = useViewport();
  const navigate = useNavigate();
  const { konventionen } = useAnzeigeKonventionen();
  const zeit = (utc: string) => zeitKurz(utc, konventionen);
  const helferJePerson = useSeitenblickHelfer(einsatzId, z != null && helferLesbar);
  const helferVon = (p: RasterZeile) =>
    p.art === 'person' && p.mittelId != null ? helferJePerson.get(p.mittelId) : undefined;

  useEffect(() => {
    if (!z || !markiert) return;
    // Nach dem Öffnen des Drawers: erst dann steht die Zeile im DOM.
    const t = window.setTimeout(() => {
      document
        .querySelector(`[data-lfh="seitenblick-mittel"][data-key="${markiert}"]`)
        ?.scrollIntoView?.({ block: 'nearest' });
    }, 0);
    return () => window.clearTimeout(t);
  }, [z, markiert]);

  const kinder = z?.children ?? [];
  const fahrzeuge = kinder.filter((k) => k.art === 'fahrzeug');
  const ohneFahrzeug = kinder.flatMap((k) =>
    k.art === 'person' ? [k] : k.art === 'ohne-fahrzeug' ? (k.children ?? []) : [],
  );
  const material = kinder
    .filter((k) => k.art === 'material-gruppe')
    .flatMap((k) => k.children ?? []);
  const untereinheiten = kinder.filter((k) => k.art === 'einheit' && k.einheitId != null);
  const einheitenGesperrt = sprungGesperrt('einheiten');
  const l = z ? lagewort(z.einheitStatus) : null;
  const letzte = rueckmeldung?.letzte ?? null;
  const abschnittId = z?.einheitId != null ? (abschnittVon?.(z.einheitId) ?? null) : null;
  const abschnittZiel =
    abschnittId != null && !sprungGesperrt('einsatzabschnitte')
      ? einsatzabschnittePfad(einsatzId, { abschnitt: abschnittId })
      : null;

  /** Eine Materialzeile: der Status ist ihr Auslöser, eine Ablehnung steht darunter (LLH-2431). */
  const materialZeile = (m: RasterZeile, einzug = 0) => {
    const fehler = m.mittelId != null ? (materialFehler?.(m.mittelId) ?? null) : null;
    return (
      <div key={m.key}>
        <MittelZeile
          zeile={m}
          einsatzId={einsatzId}
          gesperrt={sprungGesperrt}
          markiert={markiert}
          einzug={einzug}
          ausloeser={materialStatus?.(m)}
        />
        {fehler && <ZeilenFehler fehler={fehler.fehler} fallback={fehler.fallback} />}
      </div>
    );
  };
  /** Name des Postens zu einem Hinweis, auch aus der Beladung eines Fahrzeugs. */
  const postenName = (mittelKey: string | null): string | null =>
    [...material, ...fahrzeuge.flatMap((f) => f.children ?? [])]
      .flatMap((k) => (k.art === 'material-gruppe' ? (k.children ?? []) : [k]))
      .find((k) => k.key === mittelKey)?.bezeichnung ?? null;

  return (
    <Drawer
      open={z != null}
      onClose={onSchliessen}
      size={istSchmal ? '100%' : SEITENBLICK_BREITE}
      title={z?.bezeichnung}
      destroyOnHidden
      extra={
        z?.einheitId != null && (
          <Button
            type="link"
            disabled={einheitenGesperrt}
            title={einheitenGesperrt ? KEINE_BERECHTIGUNG : undefined}
            onClick={() => navigate(einheitDetailPfad(einsatzId, z.einheitId!))}
          >
            In Einheiten öffnen
          </Button>
        )
      }
    >
      {z && l && (
        <div
          data-lfh="einheit-seitenblick"
          style={{ display: 'flex', flexDirection: 'column', gap: token.marginLG }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: token.marginSM }}>
            <EinheitZeichen tz={z.tz} />
            <span
              data-lfh="seitenblick-zusatz"
              style={{ ...schriftStil('textKlein'), color: rollen.gedaempft }}
            >
              {[
                z.zusatz,
                z.abschnitt && abschnittZiel ? (
                  <KennungsLink key="abschnitt" to={abschnittZiel}>
                    {z.abschnitt}
                  </KennungsLink>
                ) : (
                  z.abschnitt
                ),
                z.abgestelltAus ? `aus ${z.abgestelltAus}` : null,
              ]
                .filter(Boolean)
                .flatMap((teil, i) => (i > 0 ? [' · ', teil] : [teil]))}
            </span>
          </div>

          <Datenraster spalten={2} beschriftung={`Lage ${z.bezeichnung}`}>
            <Datenfeld label="Lage">
              {l.wort}
              {l.zusatz && (
                <span style={{ ...schriftStil('textKlein'), color: rollen.gedaempft }}>
                  {', '}
                  {l.zusatz}
                </span>
              )}
            </Datenfeld>
            <Datenfeld label="Auftrag">
              <AuftragAngabe zustand={auftraege} zeile={z} einsatzId={einsatzId} />
            </Datenfeld>
            <Datenfeld
              label={
                <>
                  Kräfte (<StaerkeSchreibweise />)
                </>
              }
              mono
            >
              {personalBekannt && z.staerke ? staerkeText(z.staerke) : '—'}
            </Datenfeld>
            <Datenfeld label="Rückmeldung">
              {rueckmeldung ? (
                <span
                  style={{
                    color: rueckmeldung.zustand !== 'aktuell' ? rollen.alarmText : undefined,
                  }}
                >
                  {rueckmeldungText(rueckmeldung, jetzt)}
                  {letzte && `, ${zeit(letzte.ereigniszeit)} · ${MELDEWEG_WORT[letzte.meldeweg]}`}
                </span>
              ) : (
                '—'
              )}
              {/* Einmal je Seitenblick: steht ein Hinweis zur Rückmeldung, trägt er den Knopf. */}
              {rueckmeldungErfassen && !hinweise.some(istRueckmeldungHinweis) && (
                <div style={{ marginTop: token.marginXXS }}>
                  <RueckmeldungKnopf erfassen={rueckmeldungErfassen} />
                </div>
              )}
            </Datenfeld>
            {imEinsatz && (
              <Datenfeld label="Im Einsatz">
                <DauerMitEinstufung
                  lfh="im-einsatz"
                  minuten={imEinsatz.dauer.minuten}
                  einstufung={imEinsatz.einstufung}
                  grenzwerte={grenzwerte}
                  zeit={zeit}
                  zusatz={ankerText(imEinsatz.dauer.anker, zeit(imEinsatz.dauer.beginnAt))}
                />
              </Datenfeld>
            )}
            {z.handStatus && handStatus && (
              <Datenfeld label="Status">
                {handStatus(z)}
                {handFehler && (
                  <ZeilenFehler fehler={handFehler.fehler} fallback={handFehler.fallback} />
                )}
              </Datenfeld>
            )}
          </Datenraster>

          {hinweise.length > 0 && (
            <Abschnitt titel="Hinweise">
              <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                {hinweise.map((h) => (
                  <li
                    key={`${h.art}-${h.mittelKey ?? ''}`}
                    data-lfh="seitenblick-hinweis"
                    data-ton={h.rolle}
                    style={{
                      color: statusFlaeche(rollen, h.rolle).text,
                      boxShadow: `inset 3px 0 0 ${statusFlaeche(rollen, h.rolle).kante}`,
                      paddingInlineStart: token.paddingSM,
                      paddingBlock: token.paddingXXS,
                    }}
                  >
                    {(() => {
                      // Der Ausweg des Hinweises (LLH-2274, LLH-2431): der Knopf mit dem Verb.
                      const desinfektion =
                        h.art === 'material' && h.mittelKey != null
                          ? (desinfektionErfassen?.(h.mittelKey) ?? null)
                          : null;
                      const grund =
                        desinfektion && 'onErfassen' in desinfektion
                          ? (desinfektion.fehler ?? null)
                          : null;
                      const ausweg =
                        rueckmeldungErfassen && istRueckmeldungHinweis(h) ? (
                          <RueckmeldungKnopf erfassen={rueckmeldungErfassen} />
                        ) : abloesungPlanen && istDienstHinweis(h) ? (
                          <AuswegKnopf
                            lfh="abloesung-planen"
                            text="Ablösung planen"
                            onClick={
                              'ziel' in abloesungPlanen
                                ? () => void navigate(abloesungPlanen.ziel)
                                : undefined
                            }
                            gesperrt={
                              'gesperrt' in abloesungPlanen ? abloesungPlanen.gesperrt : null
                            }
                            wartet={'wartet' in abloesungPlanen}
                          />
                        ) : desinfektion ? (
                          <DesinfektionKnopf
                            erfassen={desinfektion}
                            posten={postenName(h.mittelKey)}
                          />
                        ) : null;
                      return ausweg ? (
                        <span
                          style={{
                            display: 'flex',
                            flexWrap: 'wrap',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: token.marginXS,
                          }}
                        >
                          {h.text}
                          {ausweg}
                          {grund && (
                            <span style={{ flexBasis: '100%' }}>
                              <ZeilenFehler fehler={grund.fehler} fallback={grund.fallback} />
                            </span>
                          )}
                        </span>
                      ) : (
                        h.text
                      );
                    })()}
                  </li>
                ))}
              </ul>
            </Abschnitt>
          )}

          {fahrzeuge.length > 0 && (
            <Abschnitt titel={`Fahrzeuge · ${fahrzeuge.length}`}>
              {fahrzeuge.map((f) => {
                const fehler = f.mittelId != null ? fahrzeugFehler(f.mittelId) : null;
                const besatzungLink =
                  personalBekannt && f.besatzung?.urteil === 'nicht_erfasst'
                    ? (besatzungZiel?.(f) ?? null)
                    : null;
                return (
                  <div key={f.key}>
                    <MittelZeile
                      zeile={f}
                      einsatzId={einsatzId}
                      gesperrt={sprungGesperrt}
                      markiert={markiert}
                      nebentext={personalBekannt && f.besatzung ? besatzungText(f.besatzung) : null}
                      nebenaktion={
                        besatzungLink && (
                          // „Besatzung nicht erfasst“ führt an die Stelle, an der sie erfasst wird
                          // (LLH-2431): die Fahrzeugliste mit aufgeklappter Besatzung.
                          <KennungsLink
                            to={besatzungLink}
                            aria-label={`Besatzung erfassen für ${f.bezeichnung}`}
                          >
                            Besatzung erfassen{' '}
                            <span aria-hidden="true" className="lfh-sprung-zeichen">
                              ›
                            </span>
                          </KennungsLink>
                        )
                      }
                      ausloeser={fahrzeugStatus?.(f)}
                    />
                    {fehler && <ZeilenFehler fehler={fehler.fehler} fallback={fehler.fallback} />}
                    {(f.children ?? [])
                      .flatMap((k) => (k.art === 'material-gruppe' ? (k.children ?? []) : [k]))
                      .map((k) =>
                        k.art === 'material' ? (
                          materialZeile(k, token.paddingLG)
                        ) : (
                          <MittelZeile
                            key={k.key}
                            zeile={k}
                            einsatzId={einsatzId}
                            gesperrt={sprungGesperrt}
                            markiert={markiert}
                            einzug={token.paddingLG}
                            helfer={helferVon(k)}
                          />
                        ),
                      )}
                  </div>
                );
              })}
            </Abschnitt>
          )}

          {ohneFahrzeug.length > 0 && (
            <Abschnitt titel={`Ohne Fahrzeug · ${ohneFahrzeug.length}`}>
              {ohneFahrzeug.map((p) => (
                <MittelZeile
                  key={p.key}
                  zeile={p}
                  einsatzId={einsatzId}
                  gesperrt={sprungGesperrt}
                  markiert={markiert}
                  helfer={helferVon(p)}
                />
              ))}
            </Abschnitt>
          )}

          {material.length > 0 && (
            <Abschnitt titel={`Material · ${material.length}`}>
              {material.map((m) => materialZeile(m))}
            </Abschnitt>
          )}

          {untereinheiten.length > 0 && (
            <Abschnitt titel={`Untereinheiten · ${untereinheiten.length}`}>
              {untereinheiten.map((u) => (
                <Button
                  key={u.key}
                  type="link"
                  style={{ justifyContent: 'flex-start', paddingInline: 0 }}
                  onClick={() => onEinheit(u.einheitId!)}
                >
                  {u.bezeichnung}
                </Button>
              ))}
            </Abschnitt>
          )}
        </div>
      )}
    </Drawer>
  );
}
