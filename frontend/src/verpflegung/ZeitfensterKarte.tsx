import { Button, Collapse, Flex } from 'antd';
import type { Dayjs } from 'dayjs';
import { useId, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import type {
  ModulFreigaben,
  VerpflegungAusgabe,
  VerpflegungEmpfaenger,
  Verpflegungsstelle,
  VerpflegungZeitfenster,
  ZeitfensterPatch,
} from '../api/types';
import { MenueAusloeser } from '../components/MenueAusloeser';
import { useKartenKontext } from '../components/useKartenKontext';
import { useOffeneBearbeitungGrund } from '../components/offeneBearbeitung';
import { SprungKnopf } from '../components/Sprung';
import {
  Kennzahl,
  Kennzahlenband,
  Stapel,
  Textstufe,
  Zeitachseneintrag,
  monoStil,
  useRollen,
} from '../components/instrument';
import { useViewport } from '../components/useViewport';
import type { VorgemerkteAusgabe } from '../offline/useVorgemerkteAusgaben';
import { useEinsatzPfade } from '../routing/EinsatzPfade';
import { rollenFarbe, verpflegungDeckung } from '../theme/statusFarben';
import EmpfaengerStand from './EmpfaengerStand';
import ZeitfensterBearbeiten from './ZeitfensterBearbeiten';
import { FEHLT_TON, deckungEinstufung } from './deckung';
import {
  LEERE_EMPFAENGER,
  empfaengerText,
  ohneEmpfaengerMenge,
  standKopf,
  verpflegungsstand,
} from './empfaengerKern';
import { stellenName, zeilenJeStelle } from './stellenKern';
import {
  KOSTFORM_LABEL,
  belegteKostformen,
  nachforderungsAnzahl,
  sonderkostText,
  sonderkostVoll,
  uhrzeit,
  VERPFLEGUNGSART_LABEL,
  zeitfensterKennung,
  zeitraumText,
} from './verpflegungText';
import { Kette, KopfKette, Wortlaut, useTrenner } from '../components/instrument/kette';
import { Status } from '../components/instrument/Status';
import { Marke } from '../components/instrument/Marke';
import { kartenkante } from '../theme/randkante';

export interface ZeitfensterKarteProps {
  zeitfenster: VerpflegungZeitfenster;
  jetzt: Dayjs;
  darfSchreiben: boolean;
  /**
   * „Ausgabe nachtragen“ und der Sprung in die Ausgabe: am Spiegel ein Antrag, auch ohne
   * Schreibrecht (LLH-1492). Vorgabe `darfSchreiben`.
   */
  darfAusgeben?: boolean;
  /**
   * Modul Nachforderungen für die Person bedienbar (und Freigaben bekannt). Ohne: kein
   * „Nachfordern" und am Verweis nur „Nachforderung #n".
   */
  nachforderungenFrei: boolean;
  /** Aufgelöster Name einer Nachforderung — nur bei freiem Modul befragt. */
  nachforderungName?: (id: number) => string | undefined;
  /** „Ausgabe nachtragen“: das Formular mit Zeitpunkt, Ort und Bemerkung (LLH-1032, D8). */
  onAusgabeNachtragen?: (zf: VerpflegungZeitfenster) => void;
  /**
   * „Bedarf bearbeiten“ an der Karte (LLH-1139): schaltet die Karte in den Bearbeiten-Zustand und
   * speichert nur die geänderten Felder. Lehnt bei Ablehnung ab (`mutateAsync`), der Grund steht
   * an der Karte. Ohne: keine Aktion „Bedarf bearbeiten“ (Gerät, ohne Planungsrecht). `basis` ist
   * der Stand beim Öffnen (LLH-1414), `undefined` nach „Meine Änderung übernehmen“.
   */
  onBedarfSpeichern?: (
    zf: VerpflegungZeitfenster,
    patch: ZeitfensterPatch,
    basis: string | undefined,
  ) => Promise<unknown>;
  /** „Verwerfen und neu laden“ nach einem 409 beim Speichern des Bedarfs. */
  onBedarfNeuLaden?: () => void;
  /** `freigabenQuery.data` für die Bedarfsvorschläge beim Bearbeiten. */
  freigaben?: ModulFreigaben;
  onNachfordern?: (zf: VerpflegungZeitfenster) => void;
  /**
   * Weg des Nachschubs bei Fehlmenge: „Nachfordern" (Vorgabe, braucht das Modul Nachforderungen)
   * oder „Fehlmenge melden" an die Einsatzleitung, wie beim Verpflegungsgerät (LFH-1044).
   * Beides ruft `onNachfordern`.
   */
  nachschub?: 'nachfordern' | 'melden';
  onLoeschen?: (zf: VerpflegungZeitfenster) => void;
  onZuruecknehmen?: (ausgabe: VerpflegungAusgabe, zf: VerpflegungZeitfenster) => void;
  /**
   * Auf diesem Gerät vorgemerkte, vom Server noch nicht bestätigte Ausgaben (LFH-688). Sie
   * stehen als „ausstehend“ in der Liste und zählen NICHT in Ausgegeben, Fehlmenge und
   * Einstufung — die kommen allein vom Server (design.md D8).
   */
  ausstehend?: readonly VorgemerkteAusgabe[];
  /**
   * Die Verpflegungsstellen des Einsatzes (LLH-1040), für Namen und Kennzeichen der Aufstellung
   * je Stelle und der Ausgaben. Gerechnet wird nichts: das Ist je Stelle steht in `je_stelle`.
   */
  stellen?: readonly Verpflegungsstelle[];
  /**
   * Die Empfängerliste (LLH-1055) für den Empfänger an jeder Ausgabe und die Klappe „Einheiten“
   * mit „Ohne Ausgabe“ (LLH-2419 V2). Ohne Einheiten im Einsatz gibt es die Klappe nicht.
   */
  empfaenger?: VerpflegungEmpfaenger;
}

type Aktionsschluessel = 'nachtragen' | 'bearbeiten' | 'nachfordern' | 'loeschen';

interface Aktion {
  key: Aktionsschluessel;
  label: string;
  danger?: boolean;
  /** Kurzgrund, warum die Aktion gerade nicht geht (eine andere Bearbeitung ist offen). */
  gesperrt?: string;
}

/**
 * Ein Verpflegungszeitfenster.
 *
 * Einstufung mit zwei Kanälen: Wort im `Status` und EINE Randfarbe (`alarm` bei
 * Unterdeckung). Die Fehlmenge steht IMMER als Zahl da; bei Unterdeckung über `alarmText`.
 * Nichts blinkt.
 *
 * Lagebild statt Werkbank (LLH-2419 V1): immer sichtbar sind Kopf, Kennzahlenband, die Klappköpfe
 * „Ausgaben“ und „Einheiten“ und die Aktionszeile. Was man nur beim Nachsehen oder Korrigieren
 * braucht, liegt eingeklappt; erfasst wird in der Ausgabeansicht.
 *
 * Kennzahlen mit Notizen (LLH-2419 V1/V3): unter „Bedarf“ die Aufteilung als Text („Kräfte 120 ·
 * Betreute 80“, Gruppen mit 0 entfallen, kein Balken: er las sich wie Fortschritt), unter
 * „ausgegeben“ das Ist je Stelle, unter allen dreien die Sonderkost („davon 14 vegetarisch“). Nur
 * belegte Kostformen. Eine fehlende Kostform steht unter „fehlt“ ausdrücklich, auch bei gedeckter
 * Gesamtzahl, sonst sähe eine Unterdeckung gedeckt aus. Am schmalen Schirm stehen die drei
 * Kennzahlen in einer Zeile (V6).
 *
 * Aktionen (LLH-1032, design.md D8): Erfasst wird in der Ausgabeansicht; dorthin führt der Sprung
 * „Ausgabe öffnen“ mit Schreibrecht, auch bei einem vergangenen Zeitfenster: dort fragt die
 * Ausgabeansicht einmal nach, statt das Zählen zu sperren (LLH-2276). Als
 * Sprung (LFH-616) zählt er nicht zu den Aktionen und trägt die Steuerhöhe über `SprungKnopf`.
 * „Ausgabe nachtragen“, „Bedarf bearbeiten“, „Nachfordern“ bzw. „Fehlmenge melden“ und „Löschen“
 * sind gleichrangige Aktionen: ab drei nach der Rechteprüfung liegen ALLE im Dreipunkt-Menü, am
 * schmalen Schirm schon ab zwei (LLH-2419 V6), „Löschen" rot hinter dem Trenner, daneben steht nur
 * der Sprung. Ohne Schreibrecht fällt die Aktionszeile weg. Jeder zugängliche Name trägt die
 * Zeilenkennung (Bezeichnung + Zeitraum).
 *
 * Stellen (LLH-1040, design.md D13 Punkt 4): die Verpflegungsart als neutrale Marke neben der
 * Bezeichnung. Das Ist je Stelle aus `je_stelle` steht als Notiz unter „ausgegeben“, NUR wenn es
 * nicht leer ist. Kein Bedarf je Stelle: die einzige Fehlmenge bleibt das Gesamt-„fehlt“. Ein
 * Sprung je Karte (LLH-2419 V1, Entscheidung 03.12.2026): die Stelle wählt die Ausgabeansicht
 * (gemerkte Wahl, sonst die einzige zugeordnete). Ausgaben an einer Stelle nennen die Stelle statt
 * des Orts.
 *
 * Bearbeiten in der Ansicht (LLH-1139, `frontend/AGENTS.md`, „Bearbeiten in der Ansicht“): „Bedarf
 * bearbeiten“ öffnet kein Modal, die Karte selbst wird zur Eingabe (`ZeitfensterBearbeiten`): der
 * Kopf bleibt, Kennzahlen, Ausgaben und Aktionen weichen den Feldern mit Speichern/Abbrechen
 * darunter. Höchstens eine Karte der Seite ist offen (Merker der Seite); an den übrigen steht
 * „Bedarf bearbeiten“ gesperrt mit Grund.
 *
 * Ausgaben (LLH-2419 V1/V6): die Buchungen liegen in der Klappe „Ausgaben · n gebucht · m
 * zurückgenommen · k ausstehend“. „Zurücknehmen“ ist dort ein leiser Textknopf mit derselben
 * Zielgröße; die Rückfrage bleibt.
 *
 * Empfänger (LLH-1055 Teil II): jede Ausgabe nennt ihren Empfänger („an 2. Gruppe“, „Zuführung
 * Deich“). Die Klappe „Einheiten“ nennt im Kopf, wie viele ohne Ausgabe, ohne Eintreffen und mit
 * Ausgabe sind und wie viel EP ohne Empfänger ging (LLH-2419 V2: sonst stünde „gedeckt“ neben
 * „0 mit Ausgabe“ ohne Erklärung), und zeigt aufgeklappt `EmpfaengerStand`. Eingeklappt, weil die
 * Karte sonst je Einheit eine Zeile länger würde.
 */
export default function ZeitfensterKarte({
  zeitfenster: zf,
  jetzt,
  darfSchreiben,
  darfAusgeben = darfSchreiben,
  nachforderungenFrei,
  nachforderungName,
  onAusgabeNachtragen,
  onBedarfSpeichern,
  onBedarfNeuLaden,
  freigaben,
  onNachfordern,
  nachschub = 'nachfordern',
  onLoeschen,
  onZuruecknehmen,
  ausstehend = [],
  stellen = [],
  empfaenger = LEERE_EMPFAENGER,
}: ZeitfensterKarteProps) {
  const { token, rollen } = useRollen();
  const trenner = useTrenner();
  const { istSchmal } = useViewport();
  const { konventionen } = useAnzeigeKonventionen();
  const pfade = useEinsatzPfade();
  const stufe = deckungEinstufung(zf, jetzt);
  const darstellung = verpflegungDeckung[stufe];
  const kante = stufe === 'offen' ? rollen.linie : rollenFarbe(darstellung.rolle, token);
  const kennung = zeitfensterKennung(zf, konventionen);
  const kostformen = belegteKostformen(zf.bedarf.sonderkost, zf.ausgegeben.sonderkost);
  const [bearbeiten, setBearbeiten] = useState(false);
  // Grund, solange eine ANDERE Bearbeitung der Seite offen ist (die eigene blendet die Aktionen aus).
  const bearbeitenGesperrt = useOffeneBearbeitungGrund();
  const sperrGrundId = useId();
  const aktionenRef = useRef<HTMLDivElement>(null);
  // Ziel der Fokusrückgabe: „Bedarf bearbeiten“ oder, gebündelt, der Menüauslöser — erst nach dem
  // Schließen wieder im Baum, deshalb beim Lesen gesucht.
  const ausloeserRef = useMemo<RefObject<HTMLElement | null>>(
    () => ({
      get current() {
        return (
          aktionenRef.current?.querySelector<HTMLElement>(
            '[data-aktion="bearbeiten"], [aria-label^="Aktionen zu"]',
          ) ?? null
        );
      },
    }),
    [],
  );

  // ── Aktionen, gezählt NACH der Rechteprüfung ──────────────────────────────────────────
  const hatGueltigeAusgabe = zf.ausgaben.some((a) => a.zurueckgenommen_at == null);
  const aktionen: Aktion[] = darfSchreiben
    ? ([
        onAusgabeNachtragen && { key: 'nachtragen', label: 'Ausgabe nachtragen' },
        onBedarfSpeichern && {
          key: 'bearbeiten',
          label: 'Bedarf bearbeiten',
          gesperrt: bearbeitenGesperrt,
        },
        onNachfordern &&
          (nachschub === 'melden' || nachforderungenFrei) &&
          nachforderungsAnzahl(zf) > 0 && {
            key: 'nachfordern',
            label: nachschub === 'melden' ? 'Fehlmenge melden' : 'Nachfordern',
          },
        onLoeschen && !hatGueltigeAusgabe && { key: 'loeschen', label: 'Löschen', danger: true },
      ].filter(Boolean) as Aktion[])
    : darfAusgeben && onAusgabeNachtragen
      ? [{ key: 'nachtragen', label: 'Ausgabe nachtragen' }]
      : [];
  const sprung = darfAusgeben;
  const jeStelle = zeilenJeStelle(zf, stellen);
  /** Stelle statt Ort: eine Ausgabe an einer Stelle nennt die Stelle, ohne den Ort. */
  const woText = (stelleId: number | null | undefined, ort: string | null | undefined) =>
    stelleId != null
      ? `${trenner}${stellenName(stelleId, stellen)}`
      : ort
        ? `${trenner}${ort}`
        : '';
  /** „ · an 2. Gruppe“; leer ohne Empfänger. */
  const anText = (
    a: Pick<VerpflegungAusgabe, 'einheit_id' | 'abschnitt_id' | 'betreuungsstelle_id'>,
  ) => {
    const t = empfaengerText(a, empfaenger);
    return t ? `${trenner}${t}` : '';
  };
  const vorgemerkt = ausstehend.map((v) => v.aktion.daten);
  const stand = verpflegungsstand(zf, empfaenger, vorgemerkt);
  const hatEinheiten = empfaenger.einheiten.length > 0;
  const einheitenKopf = standKopf(stand, ohneEmpfaengerMenge(zf));
  const zurueckgenommen = zf.ausgaben.filter((a) => a.zurueckgenommen_at != null).length;
  const ausgabenKopf = [
    'Ausgaben',
    `${zf.ausgaben.length - zurueckgenommen} gebucht`,
    zurueckgenommen > 0 ? `${zurueckgenommen} zurückgenommen` : null,
    ausstehend.length > 0 ? `${ausstehend.length} ausstehend` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  // Notizen der Kennzahlen (LLH-2419 V1/V3): je Teil eine Zeile, leere fallen weg.
  const zeilen = (teile: readonly ReactNode[]) => {
    const da = teile.filter((t) => t != null && t !== false && t !== '');
    return da.length === 0
      ? undefined
      : da.map((t, i) => (
          <span key={i} style={{ display: 'block' }}>
            {t}
          </span>
        ));
  };
  const bedarfNotiz = zeilen([
    [
      zf.bedarf.kraefte > 0 && `Kräfte ${zf.bedarf.kraefte}`,
      zf.bedarf.betreute > 0 && `Betreute ${zf.bedarf.betreute}`,
      zf.bedarf.weitere > 0 && `weitere ${zf.bedarf.weitere}`,
    ]
      .filter(Boolean)
      .join(' · '),
    ...kostformen
      .filter((k) => zf.bedarf.sonderkost[k] > 0)
      .map((k) => `davon ${zf.bedarf.sonderkost[k]} ${KOSTFORM_LABEL[k]}`),
  ]);
  const ausgegebenNotiz = zeilen([
    ...jeStelle.map((z) => (
      <span data-lfh="je-stelle-text" data-stelle={z.stelleId ?? undefined}>
        {[z.bezeichnung, ...z.kennzeichen, `${z.ausgegeben} EP`].join(' · ')}
      </span>
    )),
    ...kostformen
      .filter((k) => zf.ausgegeben.sonderkost[k] > 0)
      .map((k) => `davon ${zf.ausgegeben.sonderkost[k]} ${KOSTFORM_LABEL[k]}`),
  ]);
  const fehltNotiz = zeilen(
    kostformen
      .filter((k) => zf.fehlmenge.sonderkost[k] > 0)
      .map((k) => {
        const n = zf.fehlmenge.sonderkost[k];
        // „davon“ nur, wenn die Kostform in der Gesamtzahl steckt; fehlt sie bei gedeckter
        // Gesamtzahl, steht sie für sich.
        const text = `${n <= zf.fehlmenge.gesamt ? 'davon ' : ''}${n} ${KOSTFORM_LABEL[k]}`;
        return (
          <span
            data-lfh="sonderkost-fehlt"
            data-kostform={k}
            style={{
              fontWeight: 500,
              color: stufe === 'unterdeckung' ? rollen.alarmText : rollen.text2,
            }}
          >
            {text}
          </span>
        );
      }),
  );
  // Schmal schon ab zwei im Menü (LLH-2419 V6): drei Knöpfe brächen sonst in zwei Zeilen um.
  const gebuendelt = aktionen.length >= (istSchmal ? 2 : 3);
  const fuehreAus = (key: Aktionsschluessel) => {
    if (key === 'nachtragen') onAusgabeNachtragen?.(zf);
    if (key === 'bearbeiten') setBearbeiten(true);
    if (key === 'nachfordern') onNachfordern?.(zf);
    if (key === 'loeschen') onLoeschen?.(zf);
  };
  /*
   * Kontextmenü (LLH-1598, Spec `datensatz-aktionsmenue`, „Eine Karte mit mehreren Knöpfen …“):
   * dieselben `aktionen` wie Knöpfe und ⋮, ohne den Sprung „Ausgabe öffnen“. Während der eigenen
   * Bearbeitung sind die Aktionen ausgeblendet, also auch das Menü.
   */
  const { ausloeser, menue: kontextMenue } = useKartenKontext<Aktionsschluessel>({
    aktionen:
      bearbeiten && onBedarfSpeichern
        ? []
        : aktionen.map((a) => ({
            key: a.key,
            label: a.label,
            onWahl: () => fuehreAus(a.key),
            ...(a.danger ? { gefahr: true as const } : {}),
            ...(a.gesperrt != null ? { gesperrt: true as const, sperrgrund: a.gesperrt } : {}),
          })),
    zugaenglicherName: `Aktionen zu Zeitfenster ${kennung}`,
  });

  return (
    <article
      {...ausloeser}
      data-lfh="verpflegung-karte"
      data-einstufung={stufe}
      data-alarm={stufe === 'unterdeckung' ? 'true' : undefined}
      aria-label={`Zeitfenster ${kennung}`}
      style={{
        minWidth: 0,
        marginBottom: token.marginXS,
        background: rollen.paneel,
        border: `1px solid ${rollen.linie}`,
        borderInlineStart: kartenkante(kante),
        color: rollen.text,
      }}
    >
      <Flex
        justify="space-between"
        align="center"
        gap={token.marginXS}
        wrap
        style={{ paddingBlock: token.paddingSM, paddingInline: token.padding }}
      >
        <Stapel richtung="zeile" abstand="sm" umbruch ausrichten="baseline">
          <Textstufe stufe="kartentitel" umbruch="ueberall">
            {zf.bezeichnung}
          </Textstufe>
          <span
            data-lfh="verpflegung-zeitraum"
            style={{ ...monoStil('monoKlein'), color: rollen.text2 }}
          >
            {zeitraumText(zf, konventionen)}
          </span>
          {zf.verpflegungsart && (
            // Neutrale Marke ohne `color`: kein Status, der Text trägt die Bedeutung.
            <Marke data-lfh="verpflegungsart" style={{ marginInlineEnd: 0 }}>
              {VERPFLEGUNGSART_LABEL[zf.verpflegungsart]}
            </Marke>
          )}
        </Stapel>
        <Status darstellung={darstellung} />
      </Flex>

      {bearbeiten && onBedarfSpeichern ? (
        <div
          data-lfh="verpflegung-bearbeiten"
          style={{ paddingInline: token.padding, borderBlockStart: `1px solid ${rollen.flaeche2}` }}
        >
          <ZeitfensterBearbeiten
            zeitfenster={zf}
            freigaben={freigaben}
            jetzt={jetzt}
            stellen={stellen}
            onSpeichern={(patch, basis) => onBedarfSpeichern(zf, patch, basis)}
            onNeuLaden={onBedarfNeuLaden}
            onSchliessen={() => setBearbeiten(false)}
            ausloeserRef={ausloeserRef}
          />
        </div>
      ) : (
        <>
          <Kennzahlenband
            alsInhalt
            beschriftung={`Deckung ${kennung}`}
            // Drei Spalten auch am Handy (LLH-2419 V6): „fehlt“ rutscht nicht in eine zweite Zeile.
            zellenbreite={96}
            isRandlos
          >
            <Kennzahl
              titel="Bedarf"
              wert={zf.bedarf.gesamt}
              einheit="EP"
              groesse="klein"
              notiz={bedarfNotiz}
            />
            <Kennzahl
              titel="Ausgegeben"
              wert={zf.ausgegeben.gesamt}
              einheit="EP"
              groesse="klein"
              notiz={ausgegebenNotiz}
            />
            <Kennzahl
              titel="Fehlt"
              wert={zf.fehlmenge.gesamt}
              einheit="EP"
              groesse="klein"
              ton={FEHLT_TON[stufe]}
              notiz={fehltNotiz}
            />
          </Kennzahlenband>

          {(zf.ausgaben.length > 0 || ausstehend.length > 0) && (
            <Collapse
              ghost
              data-lfh="verpflegung-ausgaben-klappe"
              style={{ borderBlockStart: `1px solid ${rollen.flaeche2}` }}
              items={[
                {
                  key: 'ausgaben',
                  label: <KopfKette>{ausgabenKopf}</KopfKette>,
                  children: (
                    <ul
                      aria-label={`Ausgaben zu ${kennung}`}
                      data-lfh="verpflegung-ausgaben"
                      style={{ listStyle: 'none', margin: 0, padding: 0 }}
                    >
                      {zf.ausgaben.map((a) => {
                        const zurueck = a.zurueckgenommen_at != null;
                        const uhr = uhrzeit(a.zeitpunkt_at, konventionen);
                        const sk = sonderkostText(a.sonderkost);
                        const nfId = a.nachforderung_id;
                        const nfName =
                          nfId != null && nachforderungenFrei
                            ? nachforderungName?.(nfId)
                            : undefined;
                        const verweis =
                          nfId == null
                            ? null
                            : nfName
                              ? `Nachforderung: ${nfName}`
                              : `Nachforderung #${nfId}`;
                        return (
                          <Zeitachseneintrag
                            key={a.id}
                            als="li"
                            data-lfh="verpflegung-ausgabe"
                            data-zurueckgenommen={zurueck ? 'true' : undefined}
                            zeit={uhr}
                            typwort={zurueck ? 'zurückgenommen' : 'Ausgabe'}
                            hinweis={a.bemerkung ?? undefined}
                            aktionen={
                              darfSchreiben && !zurueck && onZuruecknehmen ? (
                                // Leise (LLH-2419 V6): Textknopf, dieselbe Zielgröße; die
                                // Rückfrage sichert ab.
                                <Button
                                  type="text"
                                  aria-label={`Zurücknehmen: Ausgabe ${a.menge} EP um ${uhr} zu ${kennung}`}
                                  onClick={() => onZuruecknehmen(a, zf)}
                                >
                                  Zurücknehmen
                                </Button>
                              ) : undefined
                            }
                          >
                            <span style={{ textDecoration: zurueck ? 'line-through' : undefined }}>
                              <Kette>
                                <span style={monoStil('mono', 500)}>{a.menge} EP</span>
                                <Wortlaut>
                                  {anText(a)}
                                  {woText(a.verpflegungsstelle_id, a.ort)}
                                </Wortlaut>
                                {sk ? ` · ${sk}` : ''}
                                {verweis != null && (
                                  <>
                                    {' · '}
                                    <span data-lfh="ausgabe-nachforderung">
                                      <Wortlaut>{verweis}</Wortlaut>
                                    </span>
                                  </>
                                )}
                              </Kette>
                            </span>
                          </Zeitachseneintrag>
                        );
                      })}
                      {ausstehend.map((v) => {
                        const d = v.aktion.daten;
                        const sk = sonderkostText(sonderkostVoll(d.sonderkost));
                        return (
                          <Zeitachseneintrag
                            key={
                              v.antrag
                                ? `antrag-${v.antrag.id}`
                                : `ausstehend-${v.id ?? d.client_id}`
                            }
                            als="li"
                            data-lfh="verpflegung-ausgabe-ausstehend"
                            zeit={d.zeitpunkt_at ? uhrzeit(d.zeitpunkt_at, konventionen) : ''}
                            typwort="ausstehend"
                            // Ein Antrag am Spiegel (LLH-1492) steht wie Vorgemerktes.
                            hinweis={v.antrag ? 'Beantragt' : 'Offline vorgemerkt'}
                          >
                            <span style={{ color: rollen.text2 }}>
                              <Kette>
                                <span style={monoStil('mono', 500)}>{d.menge} EP</span>
                                <Wortlaut>
                                  {anText(d)}
                                  {woText(d.verpflegungsstelle_id, d.ort)}
                                </Wortlaut>
                                {sk ? ` · ${sk}` : ''}
                              </Kette>
                            </span>
                          </Zeitachseneintrag>
                        );
                      })}
                    </ul>
                  ),
                },
              ]}
            />
          )}

          {hatEinheiten && (
            <Collapse
              ghost
              data-lfh="verpflegung-einheiten"
              style={{ borderBlockStart: `1px solid ${rollen.flaeche2}` }}
              items={[
                {
                  key: 'einheiten',
                  label: <KopfKette>{einheitenKopf}</KopfKette>,
                  children: (
                    <EmpfaengerStand
                      zeitfenster={zf}
                      empfaenger={empfaenger}
                      ausstehend={vorgemerkt}
                      ueberschrift="h2"
                    />
                  ),
                },
              ]}
            />
          )}

          {(sprung || aktionen.length > 0) && (
            // `marginSM` = 8 / 12 / 16 px: im Handschuh-Betrieb ≥ 16 px zwischen zwei Zielen.
            <Flex
              justify="flex-end"
              wrap
              gap={token.marginSM}
              data-lfh="verpflegung-aktionen"
              ref={aktionenRef}
              style={{ paddingBlock: token.paddingSM, paddingInline: token.padding }}
            >
              {bearbeitenGesperrt && aktionen.some((a) => a.key === 'bearbeiten') && (
                // Der Grund steht sichtbar am Element, nie nur im Tooltip (Touch, LFH-1078).
                <span
                  id={sperrGrundId}
                  data-lfh="verpflegung-sperrgrund"
                  style={{ alignSelf: 'center', color: rollen.gedaempft, marginInlineEnd: 'auto' }}
                >
                  {bearbeitenGesperrt}
                </span>
              )}
              {sprung && (
                // Kein `type="primary"`: die EINE Primäraktion der Seite steht im Kopf.
                <SprungKnopf
                  to={pfade.verpflegungAusgabe(zf.einsatz_id, zf.id)}
                  zugaenglicherName={`Ausgabe öffnen zu ${kennung}`}
                >
                  Ausgabe öffnen
                </SprungKnopf>
              )}
              {gebuendelt ? (
                <MenueAusloeser
                  eintraege={aktionen.map((a) => ({
                    key: a.key,
                    label: a.label,
                    ...(a.danger ? { gefahr: true as const } : {}),
                    ...(a.gesperrt ? { gesperrt: true as const } : {}),
                  }))}
                  zugaenglicherName={`Aktionen zu Zeitfenster ${kennung}`}
                  onWahl={fuehreAus}
                />
              ) : (
                aktionen.map((a) => (
                  <Button
                    key={a.key}
                    danger={a.danger}
                    data-aktion={a.key}
                    disabled={a.gesperrt != null}
                    aria-describedby={a.gesperrt != null ? sperrGrundId : undefined}
                    aria-label={`${a.label} zu ${kennung}`}
                    onClick={() => fuehreAus(a.key)}
                  >
                    {a.label}
                  </Button>
                ))
              )}
            </Flex>
          )}
        </>
      )}
      {kontextMenue}
    </article>
  );
}
