import {
  AutoComplete,
  Button,
  Col,
  Collapse,
  Form,
  Input,
  Row,
  Space,
  Typography,
  theme,
} from 'antd';
import { useQuery } from '@tanstack/react-query';
import type dayjs from 'dayjs';
import {
  ETB_PARTEI_MAX,
  NACHFORDERUNG_ART_MAX,
  NACHFORDERUNG_BEZEICHNUNG_MAX,
} from '../api/eingabegrenzen';
import { zeichenGrenze, zeichenRegel } from '../components/zeichenGrenze';
import { useEffect, useMemo, useRef, useState } from 'react';
import { IconPlus } from '../icons';
import { listeEinheitTypen } from '../api/einheitTypen';
import { globalKeys } from '../api/queryKeys';
import { MengenFeld } from '../components/MengenFeld';
import { ZeitpunktEingabe } from '../anzeige/ZeitpunktEingabe';
import { alsBackendZeit } from '../anzeige/zeitEingabe';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { Feld, Paneel } from '../components/instrument';
import { Select } from '../components/Select';
import { ErfassungsFormular, type Speicherung } from '../components/Erfassung';
import type { AdressatKategorie, NachforderungPrioritaet, NeueNachforderung } from '../api/types';
import type { NachforderungVorbelegung } from '../routing/deeplinks';
import {
  externeStellenOptions,
  useExterneStellen,
  zustaendigeLeitstelle,
} from '../stammdaten/externeStellenVorschlaege';
import { teilwortSuche } from '../components/teilwortSuche';
import { neueClientId } from '../offline/clientId';
import { KennungsLink } from '../components/kennungsLink';
import { registrierAnzeige } from '../api/einsatzPerson';
import { artOptionen, schnellwahlArten } from './artVorschlaege';
import WohinFeld from './WohinFeld';
import {
  zielAusText,
  zielRaumName,
  zielVorgabe,
  type ZielAbschnitt,
  type ZielRaum,
} from './zielVorschlaege';
import { pflicht } from '../components/pflichtRegel';

const { TextArea } = Input;

export const ADRESSAT_OPTIONEN: { value: AdressatKategorie; label: string }[] = [
  { value: 'leitstelle', label: 'Leitstelle' },
  { value: 'nachbar_ea', label: 'Nachbar-Einsatzabschnitt' },
  { value: 'uebergeordnet', label: 'Übergeordnete Führung' },
  { value: 'andere_bos', label: 'Andere BOS' },
];

/** Werte des Formulars (entsprechen den Eingabefeldern). */
interface FormWerte {
  art: string;
  anzahl: number | null;
  /** Ziel/Meldeort als Name; beim Absenden Raum, Abschnitt oder Freitext ({@link zielAusText}). */
  wohin: string;
  bezeichnung: string;
  adressatKategorie: AdressatKategorie;
  adressatBezeichnung: string;
  prioritaet: NachforderungPrioritaet;
  benoetigtBis: dayjs.Dayjs | null;
  begruendung: string;
}

export const PRIORITAET_OPTIONEN: { value: NachforderungPrioritaet; label: string }[] = [
  { value: 'sofort', label: 'Sofort' },
  { value: 'dringend', label: 'Dringend' },
  { value: 'normal', label: 'Normal' },
];

/**
 * Felder hinter „Weitere Angaben“ (LLH-1089, design.md D1). Scheitert die Prüfung an einem davon,
 * klappt der Teil auf.
 */
const EINGEKLAPPT = new Set<string>([
  'bezeichnung',
  'adressatKategorie',
  'adressatBezeichnung',
  'prioritaet',
  'benoetigtBis',
  'begruendung',
]);

/**
 * Stellenbezug einer neuen Nachforderung (LLH-1082, design.md D7): die Betreuungsstelle, für die
 * angefordert wird. `name` und `pfad` liest die Seite aus der Betreuungsübersicht; ohne sie steht
 * „Für eine Betreuungsstelle“, gesendet wird die Kennung trotzdem (der Server prüft sie).
 */
export interface NachforderungBezug {
  betreuungsstelleId: number;
  name?: string;
  /** Sprung auf die Seite der Stelle (der Weg zurück). */
  pfad?: string;
}

/** Vorbelegte Begründung eines Stellenbezugs; leer, solange der Name fehlt. */
export function bezugBegruendung(bezug: NachforderungBezug | null | undefined): string {
  return bezug?.name ? `Für Betreuungsstelle ${bezug.name}` : '';
}

/**
 * Personenbezug einer neuen Nachforderung (LLH-1573, design.md D3): ein Rettungsmittel für diesen
 * Patienten. Registriernummer, UHS und Transportpriorität liest die Seite aus der Person (nur mit
 * Freigabe Personen); ohne sie steht „Für eine Person“, gesendet wird die Kennung trotzdem.
 * Keine medizinischen Angaben: nichts davon landet im Text.
 */
export interface NachforderungPersonBezug {
  personId: number;
  registrierNr?: number;
  /** Sprung auf die Person (der Weg zurück). */
  pfad?: string;
  /** Name der UHS, in der die Person liegt: Vorgabe für „Wohin“. */
  uhs?: string;
  /** Vorgabe für die Priorität, aus der Transportpriorität der Person. */
  prioritaet?: NachforderungPrioritaet;
  /** Das Detail der Person kam nicht: Nummer, UHS und Priorität fehlen, darum sichtbar. */
  ladefehler?: boolean;
  erneutLaden?: () => void;
}

/** Was ein Personenbezug vorbelegt: ein Rettungsmittel, in der Regel ein RTW. */
export const PERSON_BEZUG_ART = 'RTW';

/** Vorbelegte Begründung eines Personenbezugs („Für R-12“); leer, solange die Nummer fehlt. */
export function personBegruendung(bezug: NachforderungPersonBezug | null | undefined): string {
  return bezug?.registrierNr != null ? `Für ${registrierAnzeige(bezug.registrierNr)}` : '';
}

/**
 * Wiederholfelder einer Serie: meist mehreres bei DERSELBEN Stelle an DENSELBEN Meldeort; Art,
 * Anzahl, Details und Bedarfszeit wechseln und werden geleert.
 */
const UEBERNAHME: (keyof FormWerte & string)[] = [
  'wohin',
  'adressatKategorie',
  'adressatBezeichnung',
  'prioritaet',
];

const KEINE_ARTEN: readonly string[] = [];
const KEINE_RAEUME: readonly ZielRaum[] = [];
const KEINE_ABSCHNITTE: readonly ZielAbschnitt[] = [];

export default function NachforderungFormular({
  senden,
  onAnlegen,
  card = true,
  vorbelegung,
  bezug,
  personBezug,
  speicherung,
  fruehereArten = KEINE_ARTEN,
  orgArten = KEINE_ARTEN,
  raeume = KEINE_RAEUME,
  abschnitte = KEINE_ABSCHNITTE,
  zielBrId,
  onRaumAnlegen,
}: {
  senden: boolean;
  /**
   * Absetzen. **Muss bei Ablehnung ablehnen** (`mutateAsync`) — nur dann lässt die
   * Erfassungshülle die Eingabe stehen.
   */
  onAnlegen: (d: NeueNachforderung) => Promise<unknown>;
  /** Umschließendes Paneel mit Titel rendern. `false`, wo der Container den Titel schon liefert. */
  card?: boolean;
  /**
   * Vorbelegung aus einem Deeplink („Nachfordern" aus der Verpflegung).
   * Bewusst NICHT über `initialValues`: die Hülle setzt nach jedem Absetzen darauf zurück und
   * das Formular bleibt offen — dieselbe Nachforderung stünde sofort wieder vorbelegt da, einen
   * Druck vor der Dublette. `setFieldsValue` beim Öffnen ist Vorbelegen, kein Reset.
   */
  vorbelegung?: NachforderungVorbelegung | null;
  /**
   * Stellenbezug (LLH-1082): steht über den Feldern, geht als `betreuungsstelle_id` mit und belegt
   * die Begründung „Für Betreuungsstelle …“ vor. Über die Startwerte, anders als die
   * `vorbelegung`: in einer Serie für dieselbe Stelle (Feldbetten, Decken, …) steht sie nach jedem
   * Absetzen wieder da; Art und Bezeichnung bleiben leer, eine Dublette entsteht so nicht.
   */
  bezug?: NachforderungBezug | null;
  /**
   * Personenbezug (LLH-1573): steht über den Feldern, geht als `person_id` mit, die Anzahl steht
   * fest auf 1, und Was, Wohin, Priorität und Begründung sind vorbelegt. Die Seite schließt die
   * Erfassung nach dem Absetzen (ein Rettungsmittel je Anforderung).
   */
  personBezug?: NachforderungPersonBezug | null;
  /**
   * Die Anlege-Mutation: ihr Fehler steht im Formular bis zum nächsten Absetzen; Einhängen und
   * Abbrechen räumen ihn (LFH-1077, `frontend/AGENTS.md`, „Rückwege und Fehler“).
   */
  speicherung?: Speicherung;
  /**
   * Arten der Nachforderungen dieses Einsatzes, häufigste zuerst (`fruehereArten`): Schnellwahl und
   * erste Vorschlagsgruppe für „Was“.
   */
  fruehereArten?: readonly string[];
  /**
   * Übliche Arten der Organisation aus Einsätzen, die der Benutzer lesen darf (LLH-1379): füllen
   * die Schnellwahl nach den Arten des Einsatzes und bilden die zweite Vorschlagsgruppe.
   */
  orgArten?: readonly string[];
  /** Bereitstellungsräume des Einsatzes für „Wohin“; leer ohne Freigabe des Moduls. */
  raeume?: readonly ZielRaum[];
  /** Einsatzabschnitte für „Wohin“; leer ohne Freigabe des Moduls. */
  abschnitte?: readonly ZielAbschnitt[];
  /**
   * Zielraum aus „Nachforderung für diesen BR“ (LLH-2412, `?ziel_br=`): sein Name ist die Vorgabe
   * für „Wohin“, auch nach jedem Absetzen einer Serie. Ein Raum, den `raeume` nicht offen führt
   * (aufgelöst, ohne Freigabe), ändert nichts.
   */
  zielBrId?: number | null;
  /**
   * Legt einen Bereitstellungsraum mit dem in „Wohin“ getippten Namen an (LLH-2412); kehrt erst
   * zurück, wenn `raeume` ihn führt. Ohne (kein Recht) bietet „Wohin“ das Anlegen nicht an.
   */
  onRaumAnlegen?: ((name: string) => Promise<unknown>) | null;
}) {
  const { token } = theme.useToken();
  const [form] = Form.useForm<FormWerte>();
  const { zeitKurz } = useAnzeigeKonventionen();
  const [weitereOffen, setWeitereOffen] = useState(false);
  const anzahlRef = useRef<HTMLDivElement>(null);
  // Einheitstypen der Organisation (aktive, Folge `sortier`) als dritte Vorschlagsgruppe.
  const typen = useQuery({ queryKey: globalKeys.einheitTypen(), queryFn: listeEinheitTypen }).data;
  const schnellwahl = useMemo(
    () => schnellwahlArten(fruehereArten, orgArten),
    [fruehereArten, orgArten],
  );
  const artVorschlaege = useMemo(
    () => artOptionen(fruehereArten, typen ?? [], orgArten),
    [fruehereArten, typen, orgArten],
  );
  const wohinVorgabe = personBezug?.uhs ?? zielRaumName(raeume, zielBrId) ?? zielVorgabe(raeume);
  // Katalog „Externe Stellen“ (LFH-1194, design.md D8): Vorschläge für die Adressat-Bezeichnung,
  // die zuständige Leitstelle als Vorgabe bei der Kategorie „Leitstelle“.
  const stellen = useExterneStellen().data;
  const stellenOptionen = externeStellenOptions(stellen ?? []);
  const vorgabeLeitstelle = zustaendigeLeitstelle(stellen ?? []) ?? '';
  const kategorie = Form.useWatch('adressatKategorie', form);
  const adressatBezeichnung = Form.useWatch('adressatBezeichnung', form);
  const prioritaet = Form.useWatch('prioritaet', form);
  const benoetigtBis = Form.useWatch('benoetigtBis', form);
  const details = Form.useWatch('bezeichnung', form);
  const begruendung = Form.useWatch('begruendung', form);

  // Vorbelegen, nie überschreiben: nur bei Kategorie „Leitstelle“, leerem und unberührtem Feld.
  // Läuft, sobald die Liste da ist (sie kommt nach dem Einhängen) und bei jedem Wechsel auf
  // „Leitstelle“. Den Reset nach dem Absetzen deckt `initialValues` ab.
  useEffect(() => {
    if (!vorgabeLeitstelle || kategorie !== 'leitstelle') return;
    if (form.getFieldValue('adressatBezeichnung') || form.isFieldTouched('adressatBezeichnung')) {
      return;
    }
    form.setFieldValue('adressatBezeichnung', vorgabeLeitstelle);
  }, [form, kategorie, vorgabeLeitstelle]);

  // Wohin: der einzige aktive Bereitstellungsraum als Vorgabe, wie die Leitstelle oben: nur in ein
  // leeres, unberührtes Feld, sobald die Liste da ist. Den Reset decken die Startwerte ab.
  useEffect(() => {
    if (!wohinVorgabe) return;
    if (form.getFieldValue('wohin') || form.isFieldTouched('wohin')) return;
    form.setFieldValue('wohin', wohinVorgabe);
  }, [form, wohinVorgabe]);

  // Läuft nach dem Einhängen des `<Form>` und nur bei einer NEUEN Vorbelegung (die Seite hält
  // sie identitätsstabil).
  useEffect(() => {
    if (!vorbelegung) return;
    form.setFieldsValue({
      art: vorbelegung.art,
      // Eine Teil-Vorbelegung (LLH-1133) lässt beide leer: die Person trägt sie ein; die Vorgabe 1
      // gilt nur für die leere Maske.
      bezeichnung: vorbelegung.bezeichnung ?? '',
      anzahl: vorbelegung.anzahl ?? null,
      begruendung: vorbelegung.begruendung ?? '',
    });
  }, [form, vorbelegung]);

  // Der Name der Stelle kommt mit der Betreuungsübersicht, oft nach dem Einhängen: dann vorbelegen,
  // solange die Begründung leer und unberührt ist. Den Reset nach dem Absetzen decken die
  // Startwerte ab.
  const begruendungVorgabe = bezugBegruendung(bezug) || personBegruendung(personBezug);
  useEffect(() => {
    if (!begruendungVorgabe) return;
    if (form.getFieldValue('begruendung') || form.isFieldTouched('begruendung')) return;
    form.setFieldValue('begruendung', begruendungVorgabe);
  }, [form, begruendungVorgabe]);

  // Die Transportpriorität der Person kommt mit ihr, oft nach dem Einhängen: vorbelegen, solange
  // das Feld unberührt ist.
  const prioritaetVorgabe = personBezug?.prioritaet;
  useEffect(() => {
    if (!prioritaetVorgabe || form.isFieldTouched('prioritaet')) return;
    form.setFieldValue('prioritaet', prioritaetVorgabe);
  }, [form, prioritaetVorgabe]);

  /** Schnellwahl: setzt „Was“ und markiert die Anzahl, sodass eine Ziffer die Vorgabe ersetzt. */
  const waehle = (art: string) => {
    form.setFieldValue('art', art);
    const feld = anzahlRef.current?.querySelector('input');
    feld?.focus();
    feld?.select();
  };

  /*
   * Idempotenzschlüssel der Anlage (LLH-1526): bleibt über jeden Versuch derselben Nachforderung
   * stehen, damit ein Wiederholen nach einem Netzfehler nicht doppelt anlegt, und wechselt erst,
   * wenn sie angekommen ist.
   */
  const clientId = useRef(neueClientId());

  // Das `return` ist tragend: die Hülle wartet auf diese Zusage.
  const absenden = async (w: FormWerte) => {
    const ergebnis = await onAnlegen({
      art: w.art.trim(),
      bezeichnung: w.bezeichnung?.trim() || undefined,
      // Ein Rettungsmittel für einen Patienten (LLH-1573 D1).
      anzahl: personBezug ? 1 : (w.anzahl ?? undefined),
      ...zielAusText(w.wohin, raeume, abschnitte),
      benoetigt_bis: w.benoetigtBis ? alsBackendZeit(w.benoetigtBis) : undefined,
      adressat_kategorie: w.adressatKategorie,
      adressat_bezeichnung: w.adressatBezeichnung?.trim() || undefined,
      begruendung: w.begruendung?.trim() || undefined,
      prioritaet: w.prioritaet,
      betreuungsstelle_id: bezug?.betreuungsstelleId,
      person_id: personBezug?.personId,
      client_id: clientId.current,
    });
    clientId.current = neueClientId();
    return ergebnis;
  };

  /** Jeder Wert, der von der Vorgabe abweicht, steht im Kopf — eingeklappt bleibt nichts verborgen. */
  const abweichungen = [
    kategorie && kategorie !== 'leitstelle'
      ? ADRESSAT_OPTIONEN.find((o) => o.value === kategorie)?.label
      : undefined,
    adressatBezeichnung?.trim() && adressatBezeichnung.trim() !== vorgabeLeitstelle
      ? adressatBezeichnung.trim()
      : undefined,
    // `useWatch` liefert im ersten Render `undefined`: ohne den Riegel stünde kurz „Priorität “ da.
    prioritaet && prioritaet !== (prioritaetVorgabe ?? 'normal')
      ? `Priorität ${PRIORITAET_OPTIONEN.find((o) => o.value === prioritaet)?.label ?? ''}`
      : undefined,
    benoetigtBis ? `bis ${zeitKurz(alsBackendZeit(benoetigtBis))}` : undefined,
    details?.trim() ? 'Details' : undefined,
    begruendung?.trim() && begruendung.trim() !== begruendungVorgabe ? 'Begründung' : undefined,
  ].filter((t): t is string => !!t);

  const formular = (
    <ErfassungsFormular<FormWerte>
      form={form}
      initialValues={{
        art: personBezug ? PERSON_BEZUG_ART : '',
        anzahl: 1,
        wohin: wohinVorgabe,
        bezeichnung: '',
        adressatKategorie: 'leitstelle',
        adressatBezeichnung: vorgabeLeitstelle,
        prioritaet: prioritaetVorgabe ?? 'normal',
        benoetigtBis: null,
        begruendung: begruendungVorgabe,
      }}
      onErfassen={absenden}
      // Das Inline-Formular schließt nach dem Absetzen NICHT — Zuklappen ist ausdrückliche Nutzeraktion.
      onFertig={() => {}}
      laeuft={senden}
      speicherung={speicherung}
      speicherFehlerTitel="Nachforderung nicht abgesetzt"
      speicherFehlerFallback="Absetzen fehlgeschlagen"
      erfassenText="Erfassen"
      serie
      uebernahme={UEBERNAHME}
      onPruefungGescheitert={(felder) => {
        if (felder.some((f) => EINGEKLAPPT.has(f))) setWeitereOffen(true);
      }}
    >
      {bezug && (
        // Der Bezug ist keine Eingabe: er steht fest, solange die Erfassung offen ist. Der Name ist
        // der Weg zurück auf die Stelle.
        <Typography.Paragraph data-lfh="nachforderung-bezug" style={{ marginBottom: token.margin }}>
          {bezug.name ? (
            <>
              Für Betreuungsstelle{' '}
              {bezug.pfad ? (
                <KennungsLink to={bezug.pfad}>
                  {bezug.name}{' '}
                  <span aria-hidden="true" className="lfh-sprung-zeichen">
                    ›
                  </span>
                </KennungsLink>
              ) : (
                <strong>{bezug.name}</strong>
              )}
            </>
          ) : (
            'Für eine Betreuungsstelle'
          )}
        </Typography.Paragraph>
      )}
      {personBezug && (
        // Wie der Stellenbezug: keine Eingabe, und die Nummer ist der Weg zurück zur Person.
        <Typography.Paragraph data-lfh="nachforderung-bezug" style={{ marginBottom: token.margin }}>
          {personBezug.registrierNr != null ? (
            <>
              Für{' '}
              {personBezug.pfad ? (
                <KennungsLink to={personBezug.pfad}>
                  {registrierAnzeige(personBezug.registrierNr)}{' '}
                  <span aria-hidden="true" className="lfh-sprung-zeichen">
                    ›
                  </span>
                </KennungsLink>
              ) : (
                <strong>{registrierAnzeige(personBezug.registrierNr)}</strong>
              )}
            </>
          ) : (
            'Für eine Person'
          )}
          {personBezug.ladefehler && (
            <>
              {' · '}
              <Typography.Text type="warning">nicht geladen</Typography.Text>{' '}
              <Button type="link" onClick={personBezug.erneutLaden}>
                Erneut laden
              </Button>
            </>
          )}
        </Typography.Paragraph>
      )}
      <Space role="group" aria-label="Schnellwahl" wrap style={{ marginBottom: token.marginLG }}>
        {schnellwahl.map((art) => (
          <Button key={art} icon={<IconPlus />} onClick={() => waehle(art)}>
            {art}
          </Button>
        ))}
      </Space>
      <Row gutter={token.marginLG}>
        <Col xs={24} sm={10}>
          <Feld name="art" label="Was" rules={[pflicht('Bedarf', { whitespace: true })]}>
            <AutoComplete
              aria-label="Was"
              options={artVorschlaege}
              showSearch={teilwortSuche}
              placeholder="z. B. RTW, SEG, Sandsäcke"
              maxLength={NACHFORDERUNG_ART_MAX}
            />
          </Feld>
        </Col>
        <Col xs={24} sm={4} ref={anzahlRef}>
          <Feld name="anzahl" label="Anzahl">
            <MengenFeld beschriftung="Anzahl" disabled={personBezug != null} />
          </Feld>
        </Col>
        <Col xs={24} sm={10}>
          <Feld name="wohin" label="Wohin">
            <WohinFeld
              raeume={raeume}
              abschnitte={abschnitte}
              onRaumAnlegen={onRaumAnlegen}
              placeholder="z. B. BR Nord"
            />
          </Feld>
        </Col>
      </Row>
      {/* Feldbudget (LFH-974): sichtbar drei Felder. `forceRender`, damit Vorbelegung, Übernahme und
          Prüfung die Felder auch zugeklappt erreichen. */}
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
                <Feld name="bezeichnung" label="Details / Zweck">
                  <Input aria-label="Details / Zweck" maxLength={NACHFORDERUNG_BEZEICHNUNG_MAX} />
                </Feld>
                <Row gutter={token.marginLG}>
                  <Col xs={24} sm={12}>
                    <Feld name="adressatKategorie" label="Adressat">
                      <Select<AdressatKategorie>
                        aria-label="Adressat"
                        options={ADRESSAT_OPTIONEN}
                      />
                    </Feld>
                  </Col>
                  <Col xs={24} sm={12}>
                    <Feld name="adressatBezeichnung" label="Adressat-Bezeichnung">
                      <AutoComplete
                        aria-label="Adressat-Bezeichnung"
                        options={stellenOptionen}
                        showSearch={teilwortSuche}
                        allowClear
                        placeholder="z. B. Leitstelle Nord"
                        maxLength={ETB_PARTEI_MAX}
                      />
                    </Feld>
                  </Col>
                </Row>
                <Row gutter={token.marginLG}>
                  <Col xs={24} sm={12}>
                    <Feld name="prioritaet" label="Priorität">
                      <Select<NachforderungPrioritaet>
                        aria-label="Priorität"
                        options={PRIORITAET_OPTIONEN}
                      />
                    </Feld>
                  </Col>
                  <Col xs={24} sm={12}>
                    <Feld name="benoetigtBis" label="Benötigt bis">
                      <ZeitpunktEingabe
                        art="frist"
                        aria-label="Benötigt bis"
                        placeholder="sofort"
                        style={{ width: '100%' }}
                      />
                    </Feld>
                  </Col>
                </Row>
                <Feld
                  name="begruendung"
                  label="Begründung / Lagebezug"
                  // Eine Vorbelegung aus der Verpflegung kann länger sein: sie bleibt stehen und
                  // sperrt.
                  rules={[zeichenRegel(ETB_PARTEI_MAX, 'Begründung')]}
                >
                  {/* Wächst bis vier Zeilen: eine Vorbelegung aus der Verpflegung ist mehrzeilig. */}
                  <TextArea
                    aria-label="Begründung / Lagebezug"
                    autoSize={{ minRows: 1, maxRows: 4 }}
                    count={zeichenGrenze(ETB_PARTEI_MAX)}
                  />
                </Feld>
              </>
            ),
          },
        ]}
      />
    </ErfassungsFormular>
  );

  if (!card) return formular;
  return (
    <Paneel titel="Nachforderung absetzen" koerperPolster>
      {formular}
    </Paneel>
  );
}
