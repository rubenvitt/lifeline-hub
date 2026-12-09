import { dauer } from '../anzeige/dauer';
import { Checkbox, Collapse, Form, Input, Typography, theme, type FormInstance } from 'antd';
import { Feld, SegmentFeld, Stapel } from '../components/instrument';
import type { Dayjs } from 'dayjs';
import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { ZeitpunktEingabe } from '../anzeige/ZeitpunktEingabe';
import type {
  Abloesung,
  AbloesungArt,
  AbloesungPlanVorlage,
  BesatzungZielEingabe,
  VollzugBody,
} from '../api/types';
import { ErfassungsModal } from '../components/Erfassung';
import { Select } from '../components/Select';
import { SpeicherFehler } from '../components/SpeicherHinweis';
import { abschnittVorgabe, einsatzVorgabe } from '../components/vorgabeText';
import { alsBackendZeit } from '../anzeige/zeitEingabe';
import {
  ABLOESUNG_ABLOESER_MAX,
  ABLOESUNG_BESATZUNG_MAX,
  ABLOESUNG_RHYTHMUS_MAX_MINUTEN,
} from '../api/eingabegrenzen';
import { abloeserIds } from './abloeser';
import {
  besatzungZiele,
  gleicheIds,
  gleicherPlan,
  gleicheZiele,
  planVorbelegung,
  verteilungKopf,
  type BesatzungOption,
  type Verteilung,
  type VerteilungZiele,
} from './besatzung';
import { verbleibBody, verbleibOptionen, type VerbleibRaum, type VerbleibWert } from './verbleib';
import { dauerFeldText, dauerMinuten, dauerRegel } from './dauer';
import { zeitKurz } from '../anzeige/zeitDarstellung';
import {
  folgtPlan,
  planUebernimmt,
  planVollzugBody,
  postenEndet,
  vorlageWechselt,
  vorlageZeilen,
} from './lautPlan';
import { ausdruecklichGeplant } from './taktgeber';
import { pflicht } from '../components/pflichtRegel';
import { ereignisZukunft } from '../components/ungewoehnlich';

/**
 * Die Erfassungsmasken der Ablösung, alle auf `ErfassungsModal`; höchstens drei Felder je Dialog
 * (der Vollzug: Art, Ablöser bzw. neue Besatzung, Zeitpunkt; „Abschnitt übergeben“ als Option zu
 * den Ablösern; bei der ganzen Einheit dazu „Danach“ mit Vorgabe, LLH-1308 design.md D1).
 * Der Rhythmus wird als DAUER erfasst und angezeigt („8 h“, „7 h 30 min“, nie „8.0“, LLH-1122,
 * `abloesung/dauer.ts`) und als Minuten gesendet — die Lage spricht in „6-Stunden-Rhythmus",
 * nicht in 360 Minuten. Zeiten stehen in der Anzeigezone (`ZeitpunktEingabe`, LFH-692).
 *
 * Kein „Leer: …“ unter den Feldern (LFH-1078, `frontend/AGENTS.md`, „Texte: zeigen statt
 * erklären“): was ein leeres Feld bewirkt, steht als Platzhalter im Feld — der Wert, den der
 * Server dann nimmt, und nur, wenn er bekannt ist.
 */

/**
 * Ein Eintrag der Einheit-Auswahl in den Ablösungsmasken: `value` ist die Einheit-ID, `label` der
 * angezeigte Name. Nicht zu verwechseln mit `EinheitOption` aus `kraefte/kraeftebaumKern` (Pfad und
 * Abschnitt für die gemeinsame Einheit-Angabe).
 */
export interface EinheitAuswahl {
  value: number;
  label: string;
}

/** Kleinster Rhythmus, den die Masken annehmen: eine halbe Stunde. */
const RHYTHMUS_MIN_MINUTEN = 30;

/**
 * Das Rhythmusfeld als Dauer. `required` setzt nur die Pflichtmarke (und `aria-required`); die
 * Prüfung selbst trägt `dauerRegel`, auch für ein leeres Pflichtfeld.
 */
const rhythmusField = (platzhalter: string | undefined, isPflicht: boolean) => (
  <Feld
    name="rhythmus"
    label="Schichtlänge"
    required={isPflicht}
    rules={[
      dauerRegel({
        pflicht: isPflicht,
        min: RHYTHMUS_MIN_MINUTEN,
        max: ABLOESUNG_RHYTHMUS_MAX_MINUTEN,
        pflichtText: 'Schichtlänge fehlt',
      }),
    ]}
  >
    <Input placeholder={platzhalter} autoComplete="off" />
  </Feld>
);

// ── Schicht beginnen ──────────────────────────────────────────────────────────

interface BeginnWerte {
  einheit_id: number;
  beginn?: Dayjs | null;
  rhythmus?: string;
}

interface SchichtBeginnenProps {
  offen: boolean;
  /** Einheiten OHNE laufende Schicht. */
  einheiten: EinheitAuswahl[];
  /** Vorbelegte Einheit — aus einer Zeile „Ohne Schicht“ (LLH-1128); wählbar bleibt jede. */
  vorbelegt?: number;
  /** Einheit → Vorgabe ihres Abschnitts in Minuten (fehlt = keine Vorgabe). */
  vorgabeJeEinheit: Map<number, number>;
  /**
   * Die Vorgabe des Einsatzes als Kurztext („12 h“, „Wechsel 0600/1800“, LLH-1122); fehlt, wenn
   * der Einsatz keine hat. Sie gilt für jede Einheit, deren Abschnitt keine Vorgabe hat.
   */
  einsatzVorgabe?: string;
  /**
   * Einheit → Eintreffen ihrer offenen Einsatzperiode (fehlt = keins, der Server nimmt „jetzt“);
   * `null`, solange die Perioden nicht bekannt sind — dann verspricht der Platzhalter nichts.
   */
  eintreffenJeEinheit?: Map<number, string> | null;
  laeuft: boolean;
  fehler: unknown;
  onErfassen: (body: {
    einheit_id: number;
    beginn_at?: string;
    rhythmus_minuten?: number;
  }) => Promise<unknown>;
  onSchliessen: () => void;
}

export function SchichtBeginnenDialog({
  offen,
  einheiten,
  vorbelegt,
  vorgabeJeEinheit,
  einsatzVorgabe: einsatzVorgabeText,
  eintreffenJeEinheit = null,
  laeuft,
  fehler,
  onErfassen,
  onSchliessen,
}: SchichtBeginnenProps) {
  const [form] = Form.useForm<BeginnWerte>();
  const { konventionen } = useAnzeigeKonventionen();
  const einheitId = Form.useWatch('einheit_id', form);
  const vorgabe = einheitId != null ? vorgabeJeEinheit.get(einheitId) : undefined;
  // Wie der Server (`abloesung/repo.rs`, `offenes_eintreffen_tx`): das Eintreffen der offenen
  // Periode, ohne eins „jetzt“.
  const eintreffen = einheitId != null ? eintreffenJeEinheit?.get(einheitId) : undefined;
  const beginnPlatzhalter =
    einheitId == null || eintreffenJeEinheit == null
      ? undefined
      : eintreffen != null
        ? `Eintreffen ${zeitKurz(eintreffen, konventionen)}`
        : 'jetzt';
  return (
    <ErfassungsModal<BeginnWerte>
      offen={offen}
      titel="Schicht beginnen"
      form={form}
      initialValues={vorbelegt != null ? { einheit_id: vorbelegt } : undefined}
      erfassenText="Schicht beginnen"
      laeuft={laeuft}
      // Ein Beginn in der Zukunft ist ungewöhnlich, nicht verboten (LLH-2468).
      ungewoehnlich={{ felder: { beginn: ereignisZukunft }, verb: 'beginnen' }}
      onErfassen={(w) =>
        onErfassen({
          einheit_id: w.einheit_id,
          beginn_at: w.beginn ? alsBackendZeit(w.beginn) : undefined,
          rhythmus_minuten: dauerMinuten(w.rhythmus) ?? undefined,
        })
      }
      onFertig={onSchliessen}
      onAbbrechen={onSchliessen}
    >
      <Feld<BeginnWerte> name="einheit_id" label="Einheit" rules={[pflicht('Einheit')]}>
        <Select
          placeholder="Einheit auswählen…"
          options={einheiten}
          notFoundContent="Alle Einheiten haben bereits eine laufende Schicht"
        />
      </Feld>
      <Feld<BeginnWerte> name="beginn" label="Im Einsatz seit">
        {/* Den Abstand nennt die Hülle unter dem Feld (`ungewoehnlich`, LLH-2468). */}
        <ZeitpunktEingabe
          art="ereignis"
          ohneZukunftHinweis
          placeholder={beginnPlatzhalter}
          style={{ width: '100%' }}
        />
      </Feld>
      {/* Vor der Wahl der Einheit gibt es keinen Abschnitt, dessen Vorgabe gälte, und keine
          Pflicht (LFH-948). Rangfolge wie im Server: Abschnitt vor Einsatz (LLH-1122). Ohne
          beide zeigt die Pflichtmarke, dass ein Wert fehlt. */}
      {einheitId == null
        ? rhythmusField(undefined, false)
        : rhythmusField(
            vorgabe != null
              ? abschnittVorgabe(dauer(vorgabe))
              : einsatzVorgabeText != null
                ? einsatzVorgabe(einsatzVorgabeText)
                : undefined,
            vorgabe == null && einsatzVorgabeText == null,
          )}
      <SpeicherFehler fehler={fehler} titel="Schicht konnte nicht begonnen werden" />
    </ErfassungsModal>
  );
}

// ── Vollzug ───────────────────────────────────────────────────────────────────

/** Die Art im Vollzug; `plan` ist der Besatzungswechsel aus der Vorlage des Schichtplans (LLH-1555). */
type VollzugArt = AbloesungArt | 'plan';

interface VollzugWerte {
  art?: VollzugArt;
  zeitpunkt?: Dayjs | null;
  abloeser_ids?: number[];
  abschnitt_uebergeben?: boolean;
  besatzung_ids?: number[];
  verteilung?: Verteilung;
  verbleib?: VerbleibWert;
}

const ART_OPTIONEN: { value: AbloesungArt; label: string }[] = [
  { value: 'einheit', label: 'Ganze Einheit' },
  { value: 'besatzung', label: 'Besatzungswechsel' },
];

const PLAN_OPTION: { value: VollzugArt; label: string } = { value: 'plan', label: 'Laut Plan' };

/**
 * Belegt den Vollzug aus der Vorlage des Schichtplans vor (LLH-1555, design.md D5), sobald sie da
 * ist: sie lädt mit dem offenen Dialog. Einmal je Dialog und nur, solange niemand Art oder Ablöser
 * angefasst hat. Mit Wechsel laut Plan steht die Art auf „Laut Plan“; endet der Posten, auf der
 * ganzen Einheit ohne Ablöser („Abziehen“). Ist für die Schicht ausdrücklich eine Ablösung
 * geplant (ablösende Einheiten oder Besatzungswechsel), führt diese Planung (LLH-2418, A1): die
 * Vorlage belegt dann nichts vor, „Laut Plan“ bleibt wählbar.
 */
function useVorlageVorbelegung(
  form: FormInstance<VollzugWerte>,
  vorlage: AbloesungPlanVorlage | null | undefined,
  geplant: boolean,
  planGesperrt: boolean,
) {
  const erledigt = useRef(false);
  useEffect(() => {
    if (erledigt.current || vorlage == null) return;
    erledigt.current = true;
    if (geplant) return;
    if (form.isFieldTouched('art') || form.isFieldTouched('abloeser_ids')) return;
    // Gesperrt (LLH-2525) bleibt die Art, wie sie ist: „Laut Plan“ wäre nicht wählbar.
    if (vorlageWechselt(vorlage)) {
      if (!planGesperrt) form.setFieldsValue({ art: 'plan' });
    } else if (postenEndet(vorlage)) form.setFieldsValue({ art: 'einheit', abloeser_ids: [] });
  }, [form, vorlage, geplant, planGesperrt]);
}

/** Die Vorlage als Zeilen „Kommt: …“, „Bleibt: …“, „Geht: …“ (dazu „Fehlt: …“), einzeilig. */
function VorlageZeilen({ vorlage }: { vorlage: AbloesungPlanVorlage }) {
  const { konventionen } = useAnzeigeKonventionen();
  const { token } = theme.useToken();
  return (
    <div data-lfh="vollzug-plan-vorlage">
      <Typography.Paragraph type="secondary" data-lfh="vollzug-plan-wechsel">
        Wechsel laut Plan {zeitKurz(vorlage.wechsel_at, konventionen)}
      </Typography.Paragraph>
      {vorlageZeilen(vorlage).map((z) => (
        <Typography.Paragraph
          key={z.wort}
          data-lfh={`vollzug-plan-${z.wort.toLowerCase()}`}
          ellipsis={{ rows: 1, tooltip: false }}
          title={`${z.wort}: ${z.text}`}
          style={{ marginBottom: token.marginXS }}
        >
          {z.wort}: {z.text}
        </Typography.Paragraph>
      ))}
    </div>
  );
}

/** Die Felder des Besatzungswechsels, die Vollzug und Planung teilen. */
interface BesatzungWerte {
  besatzung_ids?: number[];
  verteilung?: Verteilung;
}

/**
 * Belegt die Besatzung aus dem geplanten Besatzungswechsel vor (LLH-1319, design.md D6), sobald
 * Personal und Einheiten da sind: die Listen laden oft erst mit dem offenen Dialog, und
 * `initialValues` greift nur beim Öffnen. Einmal je Dialog und nur, solange niemand die Besatzung
 * angefasst hat; ein Wechsel der Art sperrt sie nicht (bei „Ganze Einheit“ zählt die Besatzung nicht).
 * Gibt die Vorbelegung als Ziele zurück (`null` ohne): sie lässt inzwischen Entlassene und nicht
 * mehr wählbare Ziele weg, ist für das Planen aber kein eigener Änderungswunsch.
 */
function usePlanVorbelegung(
  form: FormInstance<BesatzungWerte>,
  schicht: Abloesung | null,
  personen: BesatzungOption[] | null,
  verteilung: VerteilungZiele | null | undefined,
  gesperrt: boolean,
): RefObject<BesatzungZielEingabe[] | null> {
  const erledigt = useRef(false);
  const vorbelegt = useRef<BesatzungZielEingabe[] | null>(null);
  // Eine eigene Auswahl merken: `isFieldTouched` vergisst sie, sobald das Feld beim Wechsel zu
  // „Ganze Einheit“ verschwindet, der Wert bleibt aber stehen (`preserve`).
  const ids = Form.useWatch('besatzung_ids', { form, preserve: true }) as number[] | undefined;
  const gewaehlt = useRef(false);
  useEffect(() => {
    if (!erledigt.current && (ids ?? []).length > 0) gewaehlt.current = true;
  }, [ids]);
  useEffect(() => {
    if (erledigt.current || schicht == null || gesperrt) return;
    if ((schicht.besatzung_plan ?? []).length === 0) return;
    if (personen == null || verteilung === undefined) return;
    erledigt.current = true;
    if (gewaehlt.current || form.isFieldTouched('besatzung_ids')) return;
    const v = planVorbelegung(schicht, personen, verteilung);
    form.setFieldsValue({ besatzung_ids: v.ids, verteilung: v.verteilung });
    vorbelegt.current = besatzungZiele(v.ids, v.verteilung, schicht);
  }, [form, schicht, personen, verteilung, gesperrt]);
  return vorbelegt;
}

/**
 * Planen: Kommt die Sperre des Besatzungswechsels erst nach dem Öffnen (die Freigaben laden noch,
 * LLH-1542), stand die Art schon auf dem geplanten Wechsel: dann zurück auf „Ganze Einheit“. Sonst
 * ließen sich Personen wählen, die das Speichern still verwürfe (die Planung bleibt unberührt). Nur
 * für die Planung: im Vollzug wechselte die Art damit die Handlung.
 */
function useArtBeiSperre(form: FormInstance<{ art?: AbloesungArt }>, gesperrt: boolean) {
  useEffect(() => {
    if (gesperrt && form.getFieldValue('art') === 'besatzung') form.setFieldValue('art', 'einheit');
  }, [form, gesperrt]);
}

/** Die Art, mit der ein Dialog öffnet: ein geplanter Besatzungswechsel gibt sie vor. */
function artVorgabe(schicht: Abloesung | null, gesperrt: boolean): AbloesungArt {
  return !gesperrt && (schicht?.besatzung_plan ?? []).length > 0 ? 'besatzung' : 'einheit';
}

interface BesatzungFelderProps {
  form: FormInstance<BesatzungWerte>;
  schicht: Abloesung | null;
  bisherigeBesatzung: string[] | null;
  personen: BesatzungOption[];
  verteilung: VerteilungZiele | null | undefined;
  /** Vollzug: die neue Besatzung ist Pflicht; Planung: leer hebt die Planung auf. */
  pflicht: boolean;
}

/**
 * Bisherige Besatzung, neue Besatzung und das Klappteil „Verteilen“ (LLH-1319): je gewählter
 * Person Einheit (die Einheit der Schicht oder ein Erbe) und Fahrzeug. Es bietet nur gültige Ziele
 * an und kann deshalb keine Ablehnung auslösen; sein Kopf nennt die Abweichung von der Vorgabe
 * (`frontend/AGENTS.md`, „Ein Pflichtfeld gehört nie hinter den Collapse“). Ohne Erben und
 * Fahrzeuge fehlt es. `forceRender` ist tragend, sonst fehlen die Werte beim Senden.
 */
function BesatzungFelder({
  form,
  schicht,
  bisherigeBesatzung,
  personen,
  verteilung,
  pflicht: isPflicht,
}: BesatzungFelderProps) {
  const ids = (Form.useWatch('besatzung_ids', form) as number[] | undefined) ?? [];
  const werte = Form.useWatch('verteilung', form) as Verteilung | undefined;
  const name = new Map(personen.map((p) => [p.value, p.name]));
  return (
    <>
      {/* Die bisherige Besatzung ist kein Feld: sie geht mit dem Vollzug, sichtbar vorbelegt.
          Einzeilig, der ganze Text steht im Titel. */}
      <Typography.Paragraph
        type="secondary"
        data-lfh="vollzug-bisherige-besatzung"
        ellipsis={{ rows: 1, tooltip: false }}
        title={bisherigeBesatzung?.join(', ')}
      >
        Bisherige Besatzung:{' '}
        {bisherigeBesatzung == null
          ? '…'
          : bisherigeBesatzung.length > 0
            ? bisherigeBesatzung.join(', ')
            : 'keine'}
      </Typography.Paragraph>
      <Feld<BesatzungWerte>
        name="besatzung_ids"
        label="Neue Besatzung"
        rules={isPflicht ? [pflicht('Neue Besatzung')] : []}
      >
        <Select
          mode="multiple"
          allowClear
          maxCount={ABLOESUNG_BESATZUNG_MAX}
          placeholder={isPflicht ? 'Personen auswählen…' : 'keine geplant'}
          options={personen}
        />
      </Feld>
      {schicht && verteilung && ids.length > 0 && (
        <Collapse
          ghost
          data-lfh="besatzung-verteilen"
          items={[
            {
              key: 'verteilen',
              label: verteilungKopf(ids, werte, schicht),
              forceRender: true,
              children: ids.map((id) => {
                const person = name.get(id) ?? String(id);
                return (
                  <Feld key={id} label={person}>
                    {/* Je Auswahl eine wachsende Spalte: beide teilen sich die Zeile. */}
                    <Stapel richtung="zeile" abstand="sm">
                      {verteilung.einheiten.length > 1 && (
                        <Stapel wachsen>
                          <Feld name={['verteilung', String(id), 'einheit_id']} noStyle>
                            <Select
                              aria-label={`Einheit für ${person}`}
                              placeholder={schicht.einheit_name}
                              options={verteilung.einheiten}
                            />
                          </Feld>
                        </Stapel>
                      )}
                      {verteilung.fahrzeuge.length > 0 && (
                        <Stapel wachsen>
                          <Feld name={['verteilung', String(id), 'fahrzeug_id']} noStyle>
                            <Select
                              aria-label={`Fahrzeug für ${person}`}
                              allowClear
                              placeholder="Fahrzeug wie bisher"
                              options={verteilung.fahrzeuge}
                            />
                          </Feld>
                        </Stapel>
                      )}
                    </Stapel>
                  </Feld>
                );
              }),
            },
          ]}
        />
      )}
    </>
  );
}

interface VollzugProps {
  schicht: Abloesung | null;
  /** Mögliche Ablöser (`abloesung/abloeser.ts:abloeserOptionen`). */
  einheiten: EinheitAuswahl[];
  /**
   * Abschnitt der abgelösten Einheit, den „Abschnitt übergeben“ an die Ablöser gäbe (LLH-1132);
   * fehlt, wenn sie keinen hat — dann gibt es nichts zu übergeben und keine Option.
   */
  abschnittName?: string | null;
  /** Grund in wenigen Wörtern, warum die Übergabe gesperrt ist (Modul Einheiten). */
  uebergabeGesperrt?: string;
  /**
   * Grund in wenigen Wörtern, warum `einheiten` nur die geplanten Ablöser bietet (Modul Einheiten,
   * LLH-1542); steht unter der Auswahl, statt sie leer und ohne Grund zu zeigen.
   */
  einheitenGesperrt?: string;
  /**
   * Besatzungswechsel (LLH-1150): die bisherige Besatzung als Namen
   * (`abloesung/besatzung.ts:bisherigeBesatzung`), `null`, solange sie nicht bekannt ist.
   */
  bisherigeBesatzung?: string[] | null;
  /**
   * Wählbare Personen der neuen Besatzung (`abloesung/besatzung.ts:besatzungOptionen`); `null`,
   * solange das Personal lädt.
   */
  personen?: BesatzungOption[] | null;
  /**
   * Ziele der Verteilung (`abloesung/besatzung.ts:verteilungZiele`, LLH-1319): `null` = nichts zu
   * wählen (kein Klappteil), `undefined`, solange die Einheiten fehlen (laden oder Fehler).
   */
  verteilung?: VerteilungZiele | null;
  /** Grund in wenigen Wörtern, warum der Besatzungswechsel gesperrt ist (Module Einheiten, Personal). */
  besatzungGesperrt?: string;
  /**
   * Grund in wenigen Wörtern, warum keine Personen aus dem Plan übernommen werden können (ohne
   * Schreibrecht in Personal, LLH-2525): „Laut Plan“ ist dann gesperrt, sobald die Vorlage
   * Personen übernimmt (`uebernahme`).
   */
  uebernahmeGesperrt?: string;
  /** Aktive Bereitstellungsräume für „Danach“ (LLH-1308, `abloesung/verbleib.ts:verbleibRaeume`). */
  raeume?: VerbleibRaum[];
  /** Grund in wenigen Wörtern, warum kein Raum wählbar ist (Modul Bereitstellungsräume). */
  raumGesperrt?: string;
  /**
   * Vorlage des Wechsels aus dem Schichtplan (LLH-1555, `GET …/plan-vorlage`): `undefined` ohne
   * (die Schicht folgt keinem Plan, Freigaben fehlen, Fehler), `null`, solange sie lädt.
   */
  planVorlage?: AbloesungPlanVorlage | null;
  /** Die Vorlage wird gerade (neu) abgerufen, etwa nach einer Änderung am Plan. */
  planVorlageLaedt?: boolean;
  laeuft: boolean;
  fehler: unknown;
  onErfassen: (body: VollzugBody) => Promise<unknown>;
  onSchliessen: () => void;
}

/**
 * Vollzug (LLH-1132, LLH-1150). Zuerst die Art: „Ganze Einheit“ (Vorgabe) oder
 * „Besatzungswechsel“. Die ganze Einheit nimmt die Ablöser als Liste (höchstens
 * `ABLOESUNG_ABLOESER_MAX`, vorbelegt mit der Planung) und „Abschnitt übergeben“ — vorbelegt,
 * sobald die abgelöste Einheit einen Abschnitt hat; ohne Freigabe des Moduls Einheiten steht die
 * Option gesperrt mit Grund daneben (der Server lehnte sie mit 403 ab). Der Besatzungswechsel
 * zeigt statt der Ablöser die bisherige Besatzung und nimmt die neue als Liste von Personen
 * (Pflicht, höchstens `ABLOESUNG_BESATZUNG_MAX`); ohne Freigabe der Module Einheiten und Personal
 * ist er gesperrt mit Grund. Dazu der Zeitpunkt. Feldbudget eines Modals: Art, Kräfte, Zeitpunkt;
 * „Abschnitt übergeben“ gehört als Option zu den Ablösern. Die ganze Einheit fragt zuletzt
 * „Danach“ (LLH-1308): „In Ruhe“ (Vorgabe), je aktivem Raum, „Entlassen“; ohne Freigabe des Moduls
 * Bereitstellungsräume fehlen die Räume und der Grund steht unter dem Feld.
 *
 * LLH-1542: Ohne Freigabe des Moduls Einheiten bieten die Ablöser nur die geplanten, der Grund
 * steht unter der Auswahl; er gilt dann auch für den Besatzungswechsel und steht nur einmal.
 *
 * LLH-1319: Der Besatzungswechsel verteilt die neue Besatzung im Klappteil „Verteilen“ auf die
 * Einheit, ihre Erben und deren Fahrzeuge. Ein geplanter Besatzungswechsel belegt Art, Personen
 * (die noch wählbaren) und Verteilung vor.
 *
 * LLH-1555: Folgt die Schicht dem Schichtplan, bietet die Art zuerst „Laut Plan“: die Vorlage des
 * Servers (kommt, bleibt, geht) statt der Kräfte, abgeschickt als Besatzungswechsel mit Übernahme
 * und Bleibenden. Die anderen Arten bleiben wählbar. Endet der Posten, steht die Art auf der
 * ganzen Einheit ohne Ablöser, und der Knopf heißt „Abziehen“.
 *
 * LLH-2418 (A1): Eine ausdrücklich geplante Ablösung führt vor dem Plan. Die Art steht dann auf
 * der geplanten (ganze Einheit mit den Ablösern bzw. Besatzungswechsel), „Laut Plan“ bleibt
 * wählbar.
 */
export function VollzugDialog({
  schicht,
  einheiten,
  abschnittName,
  uebergabeGesperrt,
  einheitenGesperrt,
  bisherigeBesatzung = null,
  personen = null,
  verteilung,
  besatzungGesperrt,
  uebernahmeGesperrt,
  raeume = [],
  raumGesperrt,
  planVorlage,
  planVorlageLaedt = false,
  laeuft,
  fehler,
  onErfassen,
  onSchliessen,
}: VollzugProps) {
  const [form] = Form.useForm<VollzugWerte>();
  const grundId = useId();
  const artGrundId = useId();
  const raumGrundId = useId();
  const abloeserGrundId = useId();
  const art = Form.useWatch('art', form) ?? 'einheit';
  const uebergabeMoeglich = abschnittName != null && uebergabeGesperrt == null;
  const gesperrt = besatzungGesperrt != null;
  // Sperrt dasselbe Modul Art und Ablöser, steht der Grund einmal, unter den Ablösern. Steht die
  // Art schon auf dem Besatzungswechsel (Freigaben kamen erst nach dem Öffnen), fehlen die
  // Ablöser, und der Grund bleibt an der Art.
  // „Laut Plan“ übernimmt Personen aus dem Plan in Personal (LLH-2525): ohne Schreibrecht dort
  // gesperrt mit Grund. Die Vorlage gibt es nur ohne `besatzungGesperrt` (Seite), beide Gründe
  // stehen also nie zugleich.
  const planGrund =
    planVorlage != null && planUebernimmt(planVorlage) ? uebernahmeGesperrt : undefined;
  const artGrund =
    (besatzungGesperrt !== einheitenGesperrt || art === 'besatzung'
      ? besatzungGesperrt
      : undefined) ?? planGrund;
  // Kein `useArtBeiSperre` hier: ein still umgestellter Vollzug beendete die ganze Einheit statt
  // die Besatzung zu wechseln. Die Art bleibt, der Grund steht an ihr, der Server lehnt ab (403).
  usePlanVorbelegung(form, schicht, personen, verteilung, gesperrt);
  const geplant = schicht != null && ausdruecklichGeplant(schicht);
  useVorlageVorbelegung(form, planVorlage, geplant, planGrund != null);
  const mitPlan = planVorlage != null && vorlageWechselt(planVorlage);
  // Endet der Posten laut Plan? Die Vorlage weiß es genauer; ohne sie (Freigabe Personal fehlt,
  // lädt noch) sagt es die Schicht selbst (kein Folgeblock).
  const endet =
    planVorlage != null
      ? postenEndet(planVorlage)
      : schicht != null && folgtPlan(schicht) && schicht.plan_folgeblock == null;
  const abloeser = (Form.useWatch('abloeser_ids', form) as number[] | undefined) ?? [];
  const abziehen = endet && art === 'einheit' && abloeser.length === 0;
  // Solange die Vorlage aussteht, steht die Vorbelegung noch nicht: Vollziehen erst mit ihr, außer
  // die Art ist selbst gewählt. „Laut Plan“ wartet auch auf einen neuen Abruf (Plan geändert).
  const [artGewaehlt, setArtGewaehlt] = useState(false);
  const vorlageSteht = planVorlage === null && !artGewaehlt;
  const sperre = vorlageSteht || (art === 'plan' && planVorlageLaedt);
  return (
    <ErfassungsModal<VollzugWerte>
      offen={schicht != null}
      titel={schicht ? `Ablösung ${schicht.einheit_name} vollziehen` : 'Ablösung vollziehen'}
      form={form}
      erfassenText={abziehen ? 'Abziehen' : 'Vollziehen'}
      laeuft={laeuft}
      // Ein Zeitpunkt in der Zukunft ist ungewöhnlich, nicht verboten (LLH-2468).
      ungewoehnlich={{
        felder: { zeitpunkt: ereignisZukunft },
        verb: abziehen ? 'abziehen' : 'vollziehen',
      }}
      gesperrt={sperre}
      initialValues={{
        art: mitPlan && !geplant && planGrund == null ? 'plan' : artVorgabe(schicht, gesperrt),
        abloeser_ids: schicht && (!endet || geplant) ? abloeserIds(schicht) : [],
        abschnitt_uebergeben: uebergabeMoeglich,
        besatzung_ids: [],
        verbleib: 'ruhe',
      }}
      onErfassen={(w) => {
        const vollzogen_at = w.zeitpunkt ? alsBackendZeit(w.zeitpunkt) : undefined;
        if (w.art === 'plan' && schicht && planVorlage && mitPlan) {
          return onErfassen(planVollzugBody(schicht, planVorlage, w.zeitpunkt));
        }
        if ((w.art === 'besatzung' || w.art === 'plan') && schicht) {
          return onErfassen({
            vollzogen_at,
            art: 'besatzung',
            besatzung: besatzungZiele(w.besatzung_ids ?? [], w.verteilung, schicht),
          });
        }
        const ids = w.abloeser_ids ?? [];
        return onErfassen({
          vollzogen_at,
          abloeser_ids: ids,
          // Ohne Ablöser gibt es niemanden, dem der Abschnitt ginge; der Server übergäbe nichts.
          abschnitt_uebergeben: uebergabeMoeglich && ids.length > 0 && w.abschnitt_uebergeben,
          ...verbleibBody(w.verbleib),
        });
      }}
      onFertig={onSchliessen}
      onAbbrechen={onSchliessen}
    >
      <Feld<VollzugWerte> name="art" label="Art">
        <SegmentFeld<VollzugArt>
          beschriftung="Art"
          onWahl={() => setArtGewaehlt(true)}
          beschreibungId={artGrund != null ? artGrundId : gesperrt ? abloeserGrundId : undefined}
          optionen={[...(mitPlan ? [PLAN_OPTION] : []), ...ART_OPTIONEN].map((o) => ({
            wert: o.value,
            label: o.label,
            gesperrt:
              o.value === 'besatzung'
                ? besatzungGesperrt
                : o.value === 'plan'
                  ? planGrund
                  : undefined,
          }))}
        />
      </Feld>
      {artGrund != null && (
        <Typography.Text type="secondary" id={artGrundId} data-lfh="vollzug-besatzung-gesperrt">
          {artGrund}
        </Typography.Text>
      )}
      {planVorlage === null && (
        <Typography.Text type="secondary" data-lfh="vollzug-plan-laedt">
          Schichtplan lädt …
        </Typography.Text>
      )}
      {art === 'plan' && planVorlage && mitPlan ? (
        <VorlageZeilen vorlage={planVorlage} />
      ) : art === 'besatzung' || art === 'plan' ? (
        <BesatzungFelder
          form={form}
          schicht={schicht}
          bisherigeBesatzung={bisherigeBesatzung}
          personen={personen ?? []}
          verteilung={verteilung}
          pflicht
        />
      ) : (
        <>
          <Feld<VollzugWerte> name="abloeser_ids" label="Ablösende Einheiten">
            <Select
              mode="multiple"
              allowClear
              maxCount={ABLOESUNG_ABLOESER_MAX}
              placeholder="ohne ablösende Einheit"
              aria-describedby={einheitenGesperrt != null ? abloeserGrundId : undefined}
              options={einheiten}
            />
          </Feld>
          {einheitenGesperrt != null && (
            <Typography.Text
              type="secondary"
              id={abloeserGrundId}
              data-lfh="vollzug-abloeser-gesperrt"
            >
              {einheitenGesperrt}
            </Typography.Text>
          )}
        </>
      )}
      <Feld<VollzugWerte> name="zeitpunkt" label="Zeitpunkt">
        {/* Den Abstand nennt die Hülle unter dem Feld (`ungewoehnlich`, LLH-2468). */}
        <ZeitpunktEingabe
          art="ereignis"
          ohneZukunftHinweis
          placeholder="jetzt"
          style={{ width: '100%' }}
        />
      </Feld>
      {art === 'einheit' && (
        <>
          {abschnittName != null && (
            <Feld<VollzugWerte> name="abschnitt_uebergeben" valuePropName="checked">
              <Checkbox
                disabled={uebergabeGesperrt != null}
                aria-describedby={uebergabeGesperrt != null ? grundId : undefined}
              >
                Abschnitt übergeben ({abschnittName})
              </Checkbox>
            </Feld>
          )}
          {abschnittName != null && uebergabeGesperrt != null && (
            <Typography.Text type="secondary" id={grundId} data-lfh="vollzug-uebergabe-gesperrt">
              {uebergabeGesperrt}
            </Typography.Text>
          )}
          <Feld<VollzugWerte> name="verbleib" label="Danach">
            <Select
              aria-describedby={raumGesperrt != null ? raumGrundId : undefined}
              options={verbleibOptionen(raeume, raumGesperrt != null)}
            />
          </Feld>
          {raumGesperrt != null && (
            <Typography.Text type="secondary" id={raumGrundId} data-lfh="vollzug-raum-gesperrt">
              {raumGesperrt}
            </Typography.Text>
          )}
        </>
      )}
      <SpeicherFehler fehler={fehler} titel="Ablösung konnte nicht vollzogen werden" />
    </ErfassungsModal>
  );
}

// ── Ablösung planen ───────────────────────────────────────────────────────────

interface AbloeserWerte {
  art?: AbloesungArt;
  abloeser_ids?: number[];
  besatzung_ids?: number[];
  verteilung?: Verteilung;
}

/**
 * Was der Dialog „Ablösung planen“ sendet (PATCH, beide Listen dreiwertig): nur, was sich gegenüber
 * der Schicht geändert hat. Eine fehlende Liste bleibt unberührt.
 */
export interface PlanungEingabe {
  abloeser_ids?: number[];
  besatzung_plan?: BesatzungZielEingabe[];
}

interface AbloeserProps {
  schicht: Abloesung | null;
  einheiten: EinheitAuswahl[];
  /** Wie im Vollzug (LLH-1319): bisherige Besatzung, Personen, Ziele der Verteilung, Sperrgrund. */
  bisherigeBesatzung?: string[] | null;
  personen?: BesatzungOption[] | null;
  verteilung?: VerteilungZiele | null;
  besatzungGesperrt?: string;
  /** Wie im Vollzug (LLH-1542): Grund, warum `einheiten` nur die geplanten Ablöser bietet. */
  einheitenGesperrt?: string;
  laeuft: boolean;
  fehler: unknown;
  /** Die Planung; eine leere Liste der gewählten Art hebt sie auf. */
  onErfassen: (eingabe: PlanungEingabe) => Promise<unknown>;
  onSchliessen: () => void;
}

/**
 * Ablösung planen (LLH-1132, LLH-1319): dieselbe Art-Wahl wie im Vollzug. „Ganze Einheit“ nimmt
 * die Ablöser als Liste, „Besatzungswechsel“ die neue Besatzung samt Verteilung (ohne Zeitpunkt).
 * Eine Schicht plant entweder Ablöser oder einen Besatzungswechsel; der Dialog sendet deshalb
 * beide Listen, die der anderen Art leer (der Server lehnte beides mit 422 ab). Ohne Freigabe der
 * Module Einheiten und Personal ist der Besatzungswechsel gesperrt mit Grund, und seine Planung
 * bleibt beim Speichern unberührt; ebenso, solange das Personal nicht geladen ist. Ohne Freigabe
 * des Moduls Einheiten bieten die Ablöser nur die geplanten, mit Grund darunter (LLH-1542).
 */
export function AbloeserDialog({
  schicht,
  einheiten,
  bisherigeBesatzung = null,
  personen = null,
  verteilung,
  besatzungGesperrt,
  einheitenGesperrt,
  laeuft,
  fehler,
  onErfassen,
  onSchliessen,
}: AbloeserProps) {
  const [form] = Form.useForm<AbloeserWerte>();
  const artGrundId = useId();
  const abloeserGrundId = useId();
  const gesperrt = besatzungGesperrt != null;
  const art = Form.useWatch('art', form) ?? artVorgabe(schicht, gesperrt);
  // Wie im Vollzug: sperrt dasselbe Modul Art und Ablöser, steht der Grund einmal, außer die Art
  // steht schon auf dem Besatzungswechsel.
  const artGrund =
    besatzungGesperrt !== einheitenGesperrt || art === 'besatzung' ? besatzungGesperrt : undefined;
  const vorbelegt = usePlanVorbelegung(form, schicht, personen, verteilung, gesperrt);
  useArtBeiSperre(form, gesperrt);
  return (
    <ErfassungsModal<AbloeserWerte>
      offen={schicht != null}
      titel={schicht ? `Ablösung ${schicht.einheit_name} planen` : 'Ablösung planen'}
      form={form}
      erfassenText="Speichern"
      laeuft={laeuft}
      initialValues={{
        art: artVorgabe(schicht, gesperrt),
        abloeser_ids: schicht ? abloeserIds(schicht) : [],
        besatzung_ids: [],
      }}
      onErfassen={(w) => {
        if (!schicht) return Promise.resolve();
        // Solange Personal oder Einheiten fehlen, ist ein geplanter Wechsel nicht vorbelegt: er
        // bleibt unberührt, statt geleert oder ohne seine Ziele gespeichert zu werden.
        const planUnbekannt =
          w.art === 'besatzung' &&
          (schicht.besatzung_plan ?? []).length > 0 &&
          (personen == null || verteilung === undefined);
        const nurAbloeser = gesperrt || planUnbekannt;
        const abloeser = nurAbloeser || w.art !== 'besatzung' ? (w.abloeser_ids ?? []) : [];
        // Nur Geändertes senden, ohne Änderung kein Aufruf: ein unverändertes Speichern einer
        // inzwischen überholten Ansicht schriebe sonst die alte Planung zurück. Ein Art-Wechsel
        // ändert beide Listen und sendet sie deshalb gemeinsam. Unverändert ist auch die
        // Vorbelegung selbst: sie räumt Entlassene nicht still aus der Planung.
        const eingabe: PlanungEingabe = {};
        if (!gleicheIds(abloeser, abloeserIds(schicht))) eingabe.abloeser_ids = abloeser;
        if (!nurAbloeser) {
          const plan =
            w.art === 'besatzung'
              ? besatzungZiele(w.besatzung_ids ?? [], w.verteilung, schicht)
              : [];
          // Der Vergleich mit der Vorbelegung gilt nur für den Besatzungswechsel: Ist keine
          // geplante Person mehr wählbar, ist die Vorbelegung leer wie der Plan der ganzen
          // Einheit, und deren Wechsel muss den alten Plan trotzdem aufheben.
          const unveraendert =
            gleicherPlan(plan, schicht) ||
            (w.art === 'besatzung' &&
              vorbelegt.current != null &&
              gleicheZiele(plan, vorbelegt.current));
          if (!unveraendert) eingabe.besatzung_plan = plan;
        }
        return Object.keys(eingabe).length > 0 ? onErfassen(eingabe) : Promise.resolve();
      }}
      onFertig={onSchliessen}
      onAbbrechen={onSchliessen}
    >
      <Feld<AbloeserWerte> name="art" label="Art">
        <SegmentFeld<AbloesungArt>
          beschriftung="Art"
          beschreibungId={artGrund != null ? artGrundId : gesperrt ? abloeserGrundId : undefined}
          optionen={ART_OPTIONEN.map((o) => ({
            wert: o.value,
            label: o.label,
            gesperrt: o.value === 'besatzung' ? besatzungGesperrt : undefined,
          }))}
        />
      </Feld>
      {artGrund != null && (
        <Typography.Text type="secondary" id={artGrundId} data-lfh="planung-besatzung-gesperrt">
          {artGrund}
        </Typography.Text>
      )}
      {art === 'besatzung' ? (
        <BesatzungFelder
          form={form}
          schicht={schicht}
          bisherigeBesatzung={bisherigeBesatzung}
          personen={personen ?? []}
          verteilung={verteilung}
          pflicht={false}
        />
      ) : (
        <>
          <Feld<AbloeserWerte> name="abloeser_ids" label="Ablösende Einheiten">
            <Select
              mode="multiple"
              allowClear
              maxCount={ABLOESUNG_ABLOESER_MAX}
              placeholder="keine geplant"
              aria-describedby={einheitenGesperrt != null ? abloeserGrundId : undefined}
              options={einheiten}
            />
          </Feld>
          {einheitenGesperrt != null && (
            <Typography.Text
              type="secondary"
              id={abloeserGrundId}
              data-lfh="planung-abloeser-gesperrt"
            >
              {einheitenGesperrt}
            </Typography.Text>
          )}
        </>
      )}
      <SpeicherFehler fehler={fehler} titel="Planung konnte nicht gespeichert werden" />
    </ErfassungsModal>
  );
}

// ── Rhythmus (Schicht oder Abschnitt) ─────────────────────────────────────────

interface RhythmusWerte {
  rhythmus?: string;
}

interface RhythmusProps {
  offen: boolean;
  titel: string;
  /** Vorbelegung in Minuten. */
  minuten: number | null;
  /**
   * Was bei leerem Feld gilt, als Platzhalter: „6 h (Vorgabe Abschnitt)“, „12 h (Vorgabe Einsatz)“
   * bzw. „keine Vorgabe“; fehlt er, zeigt die Pflichtmarke, dass ein Wert nötig ist.
   */
  platzhalter?: string;
  /** Darf das Feld leer bleiben? */
  leerErlaubt: boolean;
  laeuft: boolean;
  fehler: unknown;
  onErfassen: (minuten: number | null) => Promise<unknown>;
  onSchliessen: () => void;
}

/** Ein Feld: Rhythmus als Dauer. Für die Schicht („eigener Wert") und die Abschnittsvorgabe. */
export function RhythmusDialog({
  offen,
  titel,
  minuten,
  platzhalter,
  leerErlaubt,
  laeuft,
  fehler,
  onErfassen,
  onSchliessen,
}: RhythmusProps) {
  const [form] = Form.useForm<RhythmusWerte>();
  return (
    <ErfassungsModal<RhythmusWerte>
      offen={offen}
      titel={titel}
      form={form}
      erfassenText="Speichern"
      laeuft={laeuft}
      initialValues={{ rhythmus: dauerFeldText(minuten) }}
      onErfassen={(w) => onErfassen(dauerMinuten(w.rhythmus))}
      onFertig={onSchliessen}
      onAbbrechen={onSchliessen}
    >
      {rhythmusField(platzhalter, !leerErlaubt)}
      <SpeicherFehler fehler={fehler} titel="Schichtlänge konnte nicht gespeichert werden" />
    </ErfassungsModal>
  );
}
