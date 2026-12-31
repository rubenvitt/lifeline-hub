import { IconBlitz, IconPapierflieger } from '../icons';
import { Button, Col, Collapse, Form, Input, Row, Space, Switch, theme } from 'antd';
import type { TextAreaRef } from 'antd/es/input/TextArea';
import { ETB_INHALT_MAX, ETB_PARTEI_MAX, MELDUNG_LAGE_ORT_MAX } from '../api/eingabegrenzen';
import { zeichenGrenze, zeichenRegel } from '../components/zeichenGrenze';
import { ZeitpunktEingabe } from '../anzeige/ZeitpunktEingabe';
import { alsBackendZeit } from '../anzeige/zeitEingabe';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { Feld, FELD_KLASSE, Paneel, Stapel } from '../components/instrument';
import StammdatenFeld, { type Vorschlagsquelle } from '../components/StammdatenFeld';
import { KONTEXT_FUNKRUFNAME, merkeZuletzt } from '../stammdaten/zuletztVerwendet';
import { Select } from '../components/Select';
import { EinsatzOrtsfeld } from '../anzeige/EinsatzOrtsfeld';
import type { OrtsfeldWert } from '../anzeige/Ortsfeld';
import { ortEingabe, ortRegeln } from '../anzeige/ortsfeldFormular';
import { ErfassungsFormular, ErfassungsModal, type Speicherung } from '../components/Erfassung';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type dayjs from 'dayjs';
import { serverJetzt } from '../offline/serveruhr';
import {
  KEINE_VORSCHLAEGE,
  meldungsFunktionsOptionen,
  type FunktionsVorschlaege,
} from '../fuehrung/funktionsOptionenKern';
import type { StandardRufname } from '../etb/standardRufname';
import type {
  Einheit,
  Einsatzabschnitt,
  Fuehrungsfunktion,
  Meldungsart,
  MeldungMeldeweg,
  MeldungPrioritaet,
  NeueMeldung,
  Richtung,
} from '../api/types';
import { ZahlFeld } from '../components/ZahlFeld';
import { pflicht } from '../components/pflichtRegel';
import { ereignisZukunft } from '../components/ungewoehnlich';

const { TextArea } = Input;

const KEINE_QUELLEN: readonly Vorschlagsquelle[] = [];

export interface MeldungFormWerte {
  /** Strukturierter Absender: `einheit:<id>` bzw. `abschnitt:<id>`, leer = frei. */
  von?: string;
  absender: string;
  empfaenger?: string;
  /** Empfängerfunktion aus dem Katalog (LLH-1214): ihre Nutzer bekommen „Neue Meldung“. */
  empfaenger_funktion?: Fuehrungsfunktion;
  meldeweg: MeldungMeldeweg;
  meldungsart: Meldungsart;
  prioritaet: MeldungPrioritaet;
  richtung: Richtung;
  ereigniszeit?: dayjs.Dayjs | null;
  inhalt: string;
  bestaetigung_pflicht: boolean;
  frist_min?: number | null;
  /** Verortung, nur bei der Art Lagemeldung gezeigt und gesendet (LLH-1031). */
  ort?: OrtsfeldWert;
}

const DEFAULTS: MeldungFormWerte = {
  von: undefined,
  absender: '',
  empfaenger: '',
  empfaenger_funktion: undefined,
  meldeweg: 'funk',
  meldungsart: 'sonstige',
  prioritaet: 'normal',
  richtung: 'intern',
  ereigniszeit: null,
  inhalt: '',
  bestaetigung_pflicht: false,
  frist_min: null,
  ort: undefined,
};

/**
 * Wiederholfelder einer Meldungs-Serie: am Funkgerät wechselt der Wortlaut, nicht die
 * Gegenstelle. Absender, Meldeweg und Adressat bleiben; `inhalt` und `ereigniszeit` werden
 * geleert, weil ein stehengebliebener Wortlaut die nächste Meldung verfälschte.
 * `DEFAULTS` ist `initialValues` UND Reset-Ziel; die Übernahme läuft über das Re-Seeding der
 * Hülle, nicht über geänderte Defaults.
 */
const UEBERNAHME: (keyof MeldungFormWerte & string)[] = [
  'von',
  'absender',
  'meldeweg',
  'empfaenger',
  'empfaenger_funktion',
];

const MELDEWEG_OPTIONEN: { value: MeldungMeldeweg; label: string }[] = [
  { value: 'funk', label: 'Funk' },
  { value: 'telefon', label: 'Telefon' },
  { value: 'persoenlich', label: 'Persönlich' },
  { value: 'sonstige', label: 'Sonstige' },
];
/** Die Arten ohne Lagemeldung: so erfasst und korrigiert die Mitarbeit (LLH-1817). */
export function ohneLagemeldung(
  optionen: { value: Meldungsart; label: string }[],
): { value: Meldungsart; label: string }[] {
  return optionen.filter((o) => o.value !== 'lagemeldung');
}

export const MELDUNGSART_OPTIONEN: { value: Meldungsart; label: string }[] = [
  { value: 'lagemeldung', label: 'Lagemeldung' },
  { value: 'sofortmeldung', label: 'Sofortmeldung' },
  { value: 'rueckmeldung', label: 'Rückmeldung' },
  { value: 'vollzugsmeldung', label: 'Vollzugsmeldung' },
  { value: 'anfrage', label: 'Anfrage' },
  { value: 'sonstige', label: 'Sonstige' },
];
export const PRIORITAET_OPTIONEN: { value: MeldungPrioritaet; label: string }[] = [
  { value: 'sofort', label: 'Sofort' },
  { value: 'dringend', label: 'Dringend' },
  { value: 'normal', label: 'Normal' },
];
export const RICHTUNG_OPTIONEN: { value: Richtung; label: string }[] = [
  { value: 'intern', label: 'Intern' },
  { value: 'extern', label: 'Extern' },
];

const etikett = <V extends string>(optionen: { value: V; label: string }[], v: V | undefined) =>
  optionen.find((o) => o.value === v)?.label;

/** Felder hinter „Weitere Angaben". Scheitert die Prüfung an einem davon, klappt der Teil auf. */
const EINGEKLAPPT = new Set<string>([
  'von',
  'meldeweg',
  'meldungsart',
  'prioritaet',
  'richtung',
  'ereigniszeit',
  'bestaetigung_pflicht',
  'frist_min',
  'ort',
]);

/** `einheit:<id>` / `abschnitt:<id>` → Bezugsfelder der Meldung. Unbekanntes → kein Bezug. */
export function vonZuBezug(
  von: string | undefined,
): Pick<NeueMeldung, 'einheit_id' | 'abschnitt_id'> {
  const m = /^(einheit|abschnitt):(\d+)$/.exec(von ?? '');
  if (!m) return {};
  const id = Number(m[2]);
  return m[1] === 'einheit' ? { einheit_id: id } : { abschnitt_id: id };
}

/**
 * Im Dialog untereinander (Review LLH-1921): die Rasterstufen von antd richten sich nach dem
 * Fenster, nicht nach dem 520-px-Dialog; ab `lg` stünden sonst drei Spalten zu je ~150 px.
 */
const EINSPALTIG = { span: 24 } as const;

export default function MeldungFormular({
  senden,
  onAnlegen,
  card = true,
  einheiten = [],
  abschnitte = [],
  funktionsVorschlaege = KEINE_VORSCHLAEGE,
  speicherung,
  artVorgabe,
  serie = true,
  onFertig,
  einsatzId,
  vorschlagsquellen = KEINE_QUELLEN,
  dialog,
  ohneLagemeldungsart = false,
  eigeneStelle = null,
  vorbelegung,
  entwurf,
  hinweis,
}: {
  senden: boolean;
  /**
   * Speichern. **Muss bei Ablehnung ablehnen** (`mutateAsync`) — nur dann lässt die
   * Erfassungshülle den Wortlaut stehen.
   */
  onAnlegen: (d: NeueMeldung) => Promise<unknown>;
  /** Umschließendes Paneel mit Titel rendern. `false`, wo der Container den Titel schon liefert. */
  card?: boolean;
  /** Auswahl für den strukturierten Absender. Leer ⇒ das Feld entfällt. */
  einheiten?: Einheit[];
  abschnitte?: Einsatzabschnitt[];
  /** Katalog der Führungsfunktionen für die Empfängerfunktion. Leer ⇒ das Feld entfällt. */
  funktionsVorschlaege?: FunktionsVorschlaege;
  /**
   * Die Anlege-Mutation, an die Erfassungshülle durchgereicht (LFH-1077): sie zeigt den Grund einer
   * Ablehnung im Formular und räumt ihn beim Einhängen und Abbrechen.
   */
  speicherung?: Speicherung;
  /**
   * Vorbelegte Meldungsart (LLH-1031: „Lagemeldung erfassen“ auf der Lage-Seite). Gilt für die
   * Startwerte UND das Reset-Ziel; die Vorbelegungsknöpfe entfallen, denn sie wechselten die Art.
   */
  artVorgabe?: Meldungsart;
  /** Serienmodus mit „Speichern und nächste“ (Vorgabe). `false`, wo nach dem Erfassen geschlossen wird. */
  serie?: boolean;
  /** Einzel-Erfassen erfolgreich (nur ohne Serie): der Aufrufer schließt. */
  onFertig?: () => void;
  /** Einsatz für die Ort-Zeile der Verortung (Peilung). */
  einsatzId?: number;
  /**
   * Vorschläge für Absender und Empfänger (LLH-1144, `stammdaten/vorschlagsquellen.ts`): dieselben
   * Quellen wie ETB Von/An, mit „In Stammdaten übernehmen“. Leer: reiner Freitext ohne Marke.
   */
  vorschlagsquellen?: readonly Vorschlagsquelle[];
  /**
   * Erfassungsdialog statt Formular im Seitenfluss (LLH-1921: Seite Lagemeldungen). Anlegen ohne
   * Serie geht über den Dialog (Spec `bedien-muster`, „Einen Datensatz anlegen“); `card` gilt dann
   * nicht.
   */
  dialog?: { offen: boolean; titel: string; onAbbrechen: () => void };
  /**
   * Keine Meldungsart „Lagemeldung“ (Mitarbeit, LLH-1817): die Lage bleibt Einsatzleitung und
   * Führungspersonal, der Server lehnt sie sonst mit 403 ab. Auch der Fast-Path dafür entfällt.
   */
  ohneLagemeldungsart?: boolean;
  /**
   * Die eigene Stelle, der Standard-Rufname der Person aus dem ETB (LLH-1759). Belegt nach Art vor
   * wie das ETB: eine Meldung kommt von außen, also Empfänger = eigene Stelle; eine Lagemeldung
   * geht von ihr aus, also Absender. `null`: keine Vorgabe.
   */
  eigeneStelle?: StandardRufname | null;
  /**
   * Startwerte über `DEFAULTS` (LLH-2112: Vorschlag aus dem Maschinen-Eingang übernehmen). Sie
   * gelten wie `artVorgabe` für Start UND Reset-Ziel; `DEFAULTS` selbst bleiben unberührt. Die
   * Hülle liest Startwerte beim Einhängen: wer die Vorbelegung wechselt, hängt das Formular neu
   * ein (`key`).
   */
  vorbelegung?: Partial<MeldungFormWerte>;
  /**
   * Was die Person schon einmal eingegeben hat und der Server ablehnte. Steht beim Einhängen in den
   * Feldern wie selbst getippt; anders als `vorbelegung` ist es kein Reset-Ziel, nach dem Erfassen ist
   * das Formular leer.
   */
  entwurf?: MeldungFormWerte;
  /** Hinweis über den Feldern, etwa die Herkunft eines unverifizierten Vorschlags (LLH-2112). */
  hinweis?: ReactNode;
}) {
  const { token } = theme.useToken();
  const vorgaben = useMemo<MeldungFormWerte>(
    () => ({
      ...DEFAULTS,
      ...(artVorgabe ? { meldungsart: artVorgabe } : {}),
      ...vorbelegung,
    }),
    [artVorgabe, vorbelegung],
  );
  const [form] = Form.useForm<MeldungFormWerte>();
  const meldungsart = Form.useWatch('meldungsart', form);
  const prioritaet = Form.useWatch('prioritaet', form);
  const bestaetigungPflicht = Form.useWatch('bestaetigung_pflicht', form);
  const von = Form.useWatch('von', form);
  const meldeweg = Form.useWatch('meldeweg', form);
  const richtung = Form.useWatch('richtung', form);
  const ereigniszeit = Form.useWatch('ereigniszeit', form);
  const fristMin = Form.useWatch('frist_min', form);
  const ort = Form.useWatch('ort', form);
  const absenderWert = Form.useWatch('absender', form);
  const empfaengerWert = Form.useWatch('empfaenger', form);
  const istLagemeldung = meldungsart === 'lagemeldung';
  const { zeitKurz } = useAnzeigeKonventionen();
  const wortlautRef = useRef<TextAreaRef>(null);
  const [weitereOffen, setWeitereOffen] = useState(false);

  // Sofort (Art oder Priorität) ⇒ Bestätigungspflicht automatisch an; abwählbar.
  // Nur beim Wechsel auf Sofort: Kommt das Formular aus einer verborgenen `Activity` zurück, läuft der
  // Effekt noch einmal und schaltete eine abgewählte Pflicht wieder ein.
  const istSofort = meldungsart === 'sofortmeldung' || prioritaet === 'sofort';
  const warSofortRef = useRef(false);
  useEffect(() => {
    if (istSofort && !warSofortRef.current) form.setFieldValue('bestaetigung_pflicht', true);
    warSofortRef.current = istSofort;
  }, [istSofort, form]);

  // Nur einmal: Der Effekt läuft auch, wenn das Formular aus einer verborgenen `Activity` zurückkommt.
  // Als angefasst, damit keine Vorgabe unten darüberschreibt, was die Person gewählt hat.
  const [start] = useState(entwurf);
  const isEingesetztRef = useRef(false);
  useEffect(() => {
    if (!start || isEingesetztRef.current) return;
    isEingesetztRef.current = true;
    warSofortRef.current = start.meldungsart === 'sofortmeldung' || start.prioritaet === 'sofort';
    form.setFields(
      (Object.keys(start) as (keyof MeldungFormWerte)[]).map((name) => ({
        name,
        value: start[name],
        touched: true,
      })),
    );
  }, [start, form]);

  // Eigene Stelle nach Art vorbelegen (LLH-1759, wie `VORGABE_JE_TYP` im ETB). Ein Feld gehört der
  // Vorgabe, solange es unangefasst ist oder noch genau den Wert trägt, den sie zuletzt schrieb
  // (`StammdatenFeld` meldet auch einen von außen gesetzten Wert als Änderung, `isFieldTouched`
  // allein trüge also nicht). Nur so ein Feld wird gefüllt oder beim Wechsel der Art geleert; die
  // Watches lösen den Effekt nach jedem Zurücksetzen erneut aus.
  const vorgabeGeschriebenRef = useRef<Partial<Record<'absender' | 'empfaenger', string>>>({});
  useEffect(() => {
    if (!eigeneStelle || !meldungsart) return;
    const lage = meldungsart === 'lagemeldung';
    const ziel = lage ? 'absender' : 'empfaenger';
    const gegen = lage ? 'empfaenger' : 'absender';
    const gehoertVorgabe = (feld: 'absender' | 'empfaenger') =>
      !form.isFieldTouched(feld) ||
      (form.getFieldValue(feld) ?? '') === vorgabeGeschriebenRef.current[feld];
    const schreibe = (feld: 'absender' | 'empfaenger', wert: string) => {
      vorgabeGeschriebenRef.current[feld] = wert;
      form.setFieldValue(feld, wert);
    };
    const gegenWert = lage ? eigeneStelle.an : eigeneStelle.von;
    if (form.getFieldValue(gegen) === gegenWert && gehoertVorgabe(gegen)) schreibe(gegen, '');
    if (!form.getFieldValue(ziel)?.trim() && gehoertVorgabe(ziel)) {
      schreibe(ziel, lage ? eigeneStelle.von : eigeneStelle.an);
    }
  }, [eigeneStelle, meldungsart, absenderWert, empfaengerWert, form]);

  /** Fast-Path: Sofortmeldung vorbelegen (Art + Priorität sofort), Fokus auf den Wortlaut. */
  const sofortVorbelegen = () => {
    form.setFieldsValue({
      meldungsart: 'sofortmeldung',
      prioritaet: 'sofort',
      bestaetigung_pflicht: true,
    });
    wortlautRef.current?.focus();
  };

  /** Fast-Path: Lagemeldung an die übergeordnete Stelle (Art Lagemeldung, Richtung extern). */
  const lagemeldungVorbelegen = () => {
    form.setFieldsValue({ meldungsart: 'lagemeldung', richtung: 'extern' });
    wortlautRef.current?.focus();
  };

  // Das `return` ist tragend: die Hülle wartet auf diese Zusage und lässt die Felder bei
  // Ablehnung stehen.
  const absenden = (w: MeldungFormWerte) => {
    // Verortet wird beim Erfassen nur eine Lagemeldung (Server 422 sonst); ein Ort aus einer
    // vorher gewählten Art Lagemeldung geht nicht mit.
    const { text: lage_ort, ...geo } = w.meldungsart === 'lagemeldung' ? ortEingabe(w.ort) : {};
    const absender = w.absender.trim();
    const empfaenger = w.empfaenger?.trim() || undefined;
    const anlegen = onAnlegen({
      ...vonZuBezug(w.von),
      absender,
      empfaenger,
      empfaenger_funktion: w.empfaenger_funktion,
      meldeweg: w.meldeweg,
      inhalt: w.inhalt.trim(),
      meldungsart: w.meldungsart,
      prioritaet: w.prioritaet,
      richtung: w.richtung,
      // Ereigniszeit Pflicht: leer ⇒ jetzt (Funk-Realität: meist „eben empfangen"), nach der
      // Serveruhr, sonst verschöbe eine vorgehende Geräteuhr auch die Rückmeldefrist (LFH-895).
      ereigniszeit: alsBackendZeit(w.ereigniszeit ?? serverJetzt()),
      bestaetigung_pflicht: w.bestaetigung_pflicht,
      bestaetigung_frist_min:
        w.bestaetigung_pflicht && w.frist_min != null ? w.frist_min : undefined,
      ...geo,
      ...(lage_ort ? { lage_ort } : {}),
    });
    // Erst die angekommene Meldung füllt „Zuletzt verwendet“ (design.md D5).
    return anlegen.then((ergebnis) => {
      merkeZuletzt(KONTEXT_FUNKRUFNAME, absender, empfaenger);
      return ergebnis;
    });
  };

  const vonOptionen = [
    {
      label: 'Einheiten',
      options: einheiten.map((e) => ({ value: `einheit:${e.id}`, label: e.name })),
    },
    {
      label: 'Einsatzabschnitte',
      options: abschnitte.map((a) => ({ value: `abschnitt:${a.id}`, label: a.name })),
    },
  ].filter((g) => g.options.length > 0);
  const vonName = new Map(vonOptionen.flatMap((g) => g.options.map((o) => [o.value, o.label])));

  /** Wer eine Einheit wählt, bekommt ihren Namen als Absender vorbelegt — überschreibbar,
   *  denn der Funkrufname am Gerät ist oft genauer als der Einheitenname. */
  const vonGewaehlt = (von: string | undefined) => {
    const name = von ? vonName.get(von) : undefined;
    if (name) form.setFieldValue('absender', name);
  };

  const funktionsOptionen = meldungsFunktionsOptionen(funktionsVorschlaege);

  // Eine Lagemeldung geht vorgabemäßig an S2 (LLH-1062): die Funktion wird vorgeschlagen, solange
  // sie leer ist und niemand sie angefasst hat. Der freie Empfänger bleibt, wie er ist; eine
  // Lagemeldung nach außen hat dort ihren eigentlichen Adressaten.
  const s2Verfuegbar = funktionsOptionen.some((o) => o.value === 's2');
  useEffect(() => {
    if (meldungsart !== 'lagemeldung' || !s2Verfuegbar) return;
    if (form.getFieldValue('empfaenger_funktion') || form.isFieldTouched('empfaenger_funktion')) {
      return;
    }
    form.setFieldValue('empfaenger_funktion', 's2');
  }, [meldungsart, s2Verfuegbar, form]);

  /**
   * Eine gewählte Funktion füllt den freien Empfänger vor, solange er leer ist (design.md D8) oder
   * noch unverändert die vorbelegte eigene Stelle trägt (LLH-1759): die Funktion ist genauer.
   */
  const funktionGewaehlt = (funktion: Fuehrungsfunktion | undefined) => {
    const eintrag = funktionsVorschlaege.katalog.find((e) => e.funktion === funktion);
    const empfaenger = form.getFieldValue('empfaenger')?.trim();
    const nurVorgabe = !!empfaenger && empfaenger === vorgabeGeschriebenRef.current.empfaenger;
    if (!eintrag || (empfaenger && !nurVorgabe)) return;
    form.setFieldValue('empfaenger', eintrag.kuerzel ?? eintrag.label);
  };

  /** Jeder Wert, der von der Vorgabe abweicht, steht im Kopf — eingeklappt bleibt nichts verborgen. */
  const abweichungen = [
    von ? vonName.get(von) : undefined,
    meldeweg !== vorgaben.meldeweg ? etikett(MELDEWEG_OPTIONEN, meldeweg) : undefined,
    meldungsart !== vorgaben.meldungsart ? etikett(MELDUNGSART_OPTIONEN, meldungsart) : undefined,
    // `useWatch` liefert im ersten Render `undefined`: ohne den Riegel stünde kurz „Priorität “ da.
    prioritaet && prioritaet !== vorgaben.prioritaet
      ? `Priorität ${etikett(PRIORITAET_OPTIONEN, prioritaet) ?? ''}`
      : undefined,
    richtung !== vorgaben.richtung ? etikett(RICHTUNG_OPTIONEN, richtung) : undefined,
    istLagemeldung && (ort?.text.trim() || ort?.koordinate) ? 'verortet' : undefined,
    ereigniszeit ? `Ereignis ${zeitKurz(alsBackendZeit(ereigniszeit))}` : undefined,
    bestaetigungPflicht
      ? fristMin != null
        ? `Bestätigung ${fristMin} Min`
        : 'Bestätigung'
      : undefined,
  ].filter((t): t is string => !!t);

  /** Was die Erfassungshülle trägt, ob als Formular im Paneel oder als Dialog. */
  const huelle = {
    form,
    initialValues: vorgaben,
    onErfassen: absenden,
    // Das Inline-Formular schließt nach dem Senden NICHT — Zuklappen ist ausdrückliche
    // Nutzeraktion. Die beiden Knöpfe unterscheiden sich nur in der Übernahme: „Erfassen"
    // (auch Enter) leert alles, „Speichern und nächste" hält Absender/Meldeweg/Adressat. Ohne
    // Serie schließt der Aufrufer über `onFertig`.
    onFertig: onFertig ?? (() => {}),
    laeuft: senden,
    speicherung,
    speicherFehlerTitel: 'Meldung nicht erfasst',
    speicherFehlerFallback: 'Erfassen fehlgeschlagen',
    erfassenText: 'Erfassen',
    serie,
    uebernahme: UEBERNAHME,
    onPruefungGescheitert: (felder: string[]) => {
      if (felder.some((f) => EINGEKLAPPT.has(f))) setWeitereOffen(true);
    },
    // Eine Ereigniszeit in der Zukunft ist ungewöhnlich, nicht verboten (LLH-2468).
    ungewoehnlich: { felder: { ereigniszeit: ereignisZukunft }, verb: 'erfassen' },
  };

  const felder = (
    <>
      {hinweis != null && <div style={{ marginBottom: token.marginLG }}>{hinweis}</div>}
      {/* Fast-Path im Formularkörper statt Card-extra, damit er auch bei `card={false}` erhalten bleibt. */}
      {!artVorgabe && (
        <Space style={{ marginBottom: token.marginLG }} wrap>
          {/* Kein `danger` (LFH-962): der Knopf belegt nur Felder vor, und Rot bedient nichts. Die
            Dringlichkeit trägt das Prio-Etikett „Sofort". */}
          <Button icon={<IconBlitz />} onClick={sofortVorbelegen}>
            Sofortmeldung
          </Button>
          {!ohneLagemeldungsart && (
            <Button icon={<IconPapierflieger />} onClick={lagemeldungVorbelegen}>
              Lagemeldung an übergeordnete Stelle
            </Button>
          )}
        </Space>
      )}
      <Feld
        name="inhalt"
        label="Inhalt / Wortlaut"
        rules={[pflicht('Inhalt', { whitespace: true }), zeichenRegel(ETB_INHALT_MAX, 'Inhalt')]}
      >
        {/* Ausdrückliches Fokusziel der Hülle: beim Öffnen und nach jedem Serien-Speichern. */}
        <TextArea
          ref={wortlautRef}
          data-erfassung-fokus
          aria-label="Inhalt / Wortlaut"
          rows={3}
          count={zeichenGrenze(ETB_INHALT_MAX)}
        />
      </Feld>
      <Row gutter={token.marginLG}>
        <Col
          {...(dialog ? EINSPALTIG : { xs: 24, sm: 12, lg: funktionsOptionen.length > 0 ? 8 : 12 })}
        >
          <Feld
            name="absender"
            label="Absender (Funkrufname/Stelle)"
            rules={[pflicht('Absender', { whitespace: true })]}
          >
            <StammdatenFeld
              nurText
              aria-label="Absender"
              maxLength={ETB_PARTEI_MAX}
              quellen={vorschlagsquellen}
            />
          </Feld>
        </Col>
        {funktionsOptionen.length > 0 && (
          <Col {...(dialog ? EINSPALTIG : { xs: 24, sm: 12, lg: 8 })}>
            <Feld name="empfaenger_funktion" label="Empfängerfunktion">
              <Select<Fuehrungsfunktion>
                aria-label="Empfängerfunktion"
                allowClear
                placeholder="keine"
                options={funktionsOptionen}
                onChange={funktionGewaehlt}
              />
            </Feld>
          </Col>
        )}
        <Col
          {...(dialog ? EINSPALTIG : { xs: 24, sm: 12, lg: funktionsOptionen.length > 0 ? 8 : 12 })}
        >
          <Feld name="empfaenger" label="Empfänger / Adressat">
            <StammdatenFeld
              nurText
              placeholder="z. B. ELW 1, S3"
              maxLength={ETB_PARTEI_MAX}
              quellen={vorschlagsquellen}
            />
          </Feld>
        </Col>
      </Row>
      {/* Feldbudget (LFH-974): eingeklappt drei Felder. `forceRender`, damit Vorbelegung, Übernahme
          und Prüfung die Felder auch zugeklappt erreichen. */}
      <Collapse
        ghost
        style={{ marginInline: -token.paddingSM }}
        activeKey={weitereOffen ? ['weitere'] : []}
        onChange={(k) => setWeitereOffen(k.includes('weitere'))}
        items={[
          {
            key: 'weitere',
            forceRender: true,
            label: ['Weitere Angaben', ...abweichungen].join(' · '),
            children: (
              <>
                <Row gutter={token.marginLG}>
                  {vonOptionen.length > 0 && (
                    <Col xs={24} sm={12}>
                      <Feld name="von" label="Von Einheit / Abschnitt">
                        <Select<string>
                          aria-label="Von Einheit / Abschnitt"
                          allowClear
                          placeholder="nicht zugeordnet"
                          options={vonOptionen}
                          onChange={vonGewaehlt}
                        />
                      </Feld>
                    </Col>
                  )}
                  <Col xs={24} sm={12}>
                    <Feld name="meldeweg" label="Meldeweg">
                      <Select<MeldungMeldeweg> options={MELDEWEG_OPTIONEN} />
                    </Feld>
                  </Col>
                  <Col xs={24} sm={12}>
                    <Feld name="meldungsart" label="Meldungsart">
                      <Select<Meldungsart>
                        options={
                          ohneLagemeldungsart
                            ? ohneLagemeldung(MELDUNGSART_OPTIONEN)
                            : MELDUNGSART_OPTIONEN
                        }
                      />
                    </Feld>
                  </Col>
                  <Col xs={24} sm={12}>
                    <Feld name="prioritaet" label="Priorität">
                      <Select<MeldungPrioritaet> options={PRIORITAET_OPTIONEN} />
                    </Feld>
                  </Col>
                  <Col xs={24} sm={12}>
                    <Feld name="richtung" label="Richtung">
                      <Select<Richtung> aria-label="Richtung" options={RICHTUNG_OPTIONEN} />
                    </Feld>
                  </Col>
                  <Col xs={24} sm={12}>
                    <Feld name="ereigniszeit" label="Zeitpunkt des Ereignisses">
                      <ZeitpunktEingabe
                        art="ereignis"
                        // Den Abstand nennt die Hülle unter dem Feld (`ungewoehnlich`, LLH-2468).
                        ohneZukunftHinweis
                        style={{ width: '100%' }}
                        placeholder="jetzt"
                      />
                    </Feld>
                  </Col>
                </Row>
                {/* Eine Lagemeldung steht mit Ort auf der Lagekarte (LLH-1031); versetzen lässt sie
                    sich danach in der Lage (LLH-1066). */}
                {istLagemeldung && einsatzId != null && (
                  <Feld
                    name="ort"
                    label="Ort (optional)"
                    rules={ortRegeln(MELDUNG_LAGE_ORT_MAX, 'Ort')}
                  >
                    <EinsatzOrtsfeld
                      einsatzId={einsatzId}
                      etikett="Ort der Lagemeldung"
                      count={zeichenGrenze(MELDUNG_LAGE_ORT_MAX)}
                    />
                  </Feld>
                )}
                <Feld label="Bestätigung erforderlich (Sofortmeldung)">
                  {/* Stapel statt `Space`: nur so trägt die Grundbreite des Fristfelds. */}
                  <Stapel richtung="zeile" abstand="sm" ausrichten="mitte">
                    <Feld name="bestaetigung_pflicht" valuePropName="checked" noStyle>
                      <Switch aria-label="Bestätigung erforderlich" />
                    </Feld>
                    {bestaetigungPflicht && (
                      // Antds Vorgabebreite (90 px) schnitt den Platzhalter neben „Min“ zu
                      // „Frist (…“ ab (LFH-1151). Die Hülle trägt bis `schmal`, am schmalen
                      // Schirm schmaler; das Zahlfeld füllt sie.
                      <div
                        className={FELD_KLASSE}
                        style={{
                          flexGrow: 0,
                          flexShrink: 1,
                          flexBasis: 'var(--lfh-feld-schmal)',
                          minWidth: 0,
                        }}
                      >
                        <Feld
                          name="frist_min"
                          noStyle
                          // Der Server nimmt 1 bis 10080 Minuten an, wie bei den Default-Fristen.
                          // Als Regel statt `min`/`max` am Feld: das klemmte still, statt den Wert
                          // stehen zu lassen.
                          rules={[
                            { type: 'integer', min: 1, message: 'Frist mindestens 1 Min' },
                            { type: 'integer', max: 10080, message: 'Frist höchstens 10080 Min' },
                          ]}
                        >
                          <ZahlFeld
                            ganz
                            suffix="Min"
                            placeholder="Frist (Vorgabe)"
                            aria-label="Bestätigungsfrist in Minuten"
                          />
                        </Feld>
                      </div>
                    )}
                  </Stapel>
                </Feld>
              </>
            ),
          },
        ]}
      />
    </>
  );

  // Dialog-Form (LLH-1921, design.md D4): dieselben Felder im Erfassungsdialog; Kreuz, Maske und
  // Escape laufen über dessen Abbruch und leeren das Formular.
  if (dialog) {
    return (
      // Das Formular bleibt bei geschlossenem Dialog eingehängt: jedes Öffnen beginnt zugeklappt.
      <ErfassungsModal<MeldungFormWerte>
        offen={dialog.offen}
        titel={dialog.titel}
        {...huelle}
        onAbbrechen={() => {
          setWeitereOffen(false);
          dialog.onAbbrechen();
        }}
        onFertig={() => {
          setWeitereOffen(false);
          huelle.onFertig();
        }}
      >
        {felder}
      </ErfassungsModal>
    );
  }

  // Im Seitenfluss klebt der Fuß (LLH-1761): am Handy lag „Erfassen“ bei y = 1218 von 844.
  const formular = (
    <ErfassungsFormular<MeldungFormWerte> {...huelle} fussKlebt="seite">
      {felder}
    </ErfassungsFormular>
  );

  if (!card) return formular;
  return (
    <Paneel titel="Neue Meldung erfassen" koerperPolster>
      {formular}
    </Paneel>
  );
}
