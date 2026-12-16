import { Col, Input, InputNumber, Form, Row, theme } from 'antd';
import { ZeitpunktEingabe } from '../anzeige/ZeitpunktEingabe';
import { alsBackendZeit } from '../anzeige/zeitEingabe';
import { serverJetzt } from '../offline/serveruhr';
import { VORGABE_FRIST_MINUTEN } from '../anzeige/zeitSchnellwahl';
import { zahlRegel } from '../components/zahlRegel';
import { Feld, Paneel } from '../components/instrument';
import type { Dayjs } from 'dayjs';
import { ErfassungsFormular, type Speicherung } from '../components/Erfassung';
import type { NeueErinnerung } from '../api/types';
import { EinWertAuswahl, letzterWert } from '../fuehrung/EinWertAuswahl';
import { dekodiere } from '../fuehrung/funktionsOptionenKern';
import { useFunktionsVorschlaege } from '../fuehrung/useFunktionsVorschlaege';
import { pflicht } from '../components/pflichtRegel';

const { TextArea } = Input;

/** Werte des Formulars; Zeiten sind Zeitpunkte, das Feld zeigt die Anzeigezone (LFH-692). */
export interface ErinnerungFormWerte {
  titel: string;
  beschreibung: string;
  faellig: Dayjs | null;
  intervall: number | null;
  /**
   * Höchstens EIN Wert: `funktion:<code>[:<Bezeichnung>]` aus dem Katalog (LFH-549) oder Freitext
   * (`EinWertAuswahl`, die jüngste Wahl ersetzt die alte). Kein Rückschluss von „S2“ auf den Code.
   */
  empfaenger: string[];
}

/**
 * Obergrenze des Intervalls: 7 Tage, wie der Server (`INTERVALL_MAX_MINUTEN`, LFH-924). Ein
 * zwölfstelliges Intervall legte vorher den Erinnerungs-Planer still. Eine Regel statt `max` am
 * Feld (`frontend/AGENTS.md`, „Zahlenfelder prüfen statt kappen“).
 */
const INTERVALL_MAX_MINUTEN = 7 * 24 * 60;

/** Wiederholfelder einer Serie: meist dieselbe Funktion im selben Takt; der Anlass wechselt. */
const UEBERNAHME: (keyof ErinnerungFormWerte & string)[] = ['empfaenger', 'intervall'];

interface Props {
  senden: boolean;
  /**
   * Anlegen. **Muss bei Ablehnung ablehnen** (`mutateAsync`) — nur dann lässt die
   * Erfassungshülle die Eingabe stehen.
   */
  onAnlegen: (daten: NeueErinnerung) => Promise<unknown>;
  /** Umschließendes Paneel mit Titel rendern. `false`, wo der Container den Titel schon liefert. */
  card?: boolean;
  /** Einsatz für die Katalogauswahl samt lesbarer Besetzung (LFH-549); ohne nur Freitext. */
  einsatzId?: number;
  /**
   * Die Anlege-Mutation, an die Erfassungshülle durchgereicht (LFH-1077): sie zeigt den Grund einer
   * Ablehnung im Formular und räumt ihn beim Einhängen und Abbrechen.
   */
  speicherung?: Speicherung;
}

/**
 * Rechnet die Formularwerte in die Anlage um (geteilt mit dem Dialog „Neue Erinnerung“, LLH-2312).
 * Lehnt ohne Fälligkeit ab, statt zurückzukehren: sonst räumte die Hülle ein Formular, das nichts
 * gespeichert hat (die Pflicht-Regel deckt den Fall ab, das hier ist der Typ-Guard).
 */
export function erinnerungAusWerten(
  w: ErinnerungFormWerte,
  katalog: Parameters<typeof dekodiere>[1],
): NeueErinnerung {
  if (!w.faellig) throw new Error('Keine Fälligkeit');
  const empfaenger = dekodiere(w.empfaenger?.[0] ?? '', katalog);
  return {
    titel: w.titel.trim(),
    beschreibung: w.beschreibung?.trim() || undefined,
    faellig_at: alsBackendZeit(w.faellig),
    intervall_minuten: w.intervall ?? undefined,
    empfaenger_funktion: empfaenger.text,
    empfaenger_funktion_code: empfaenger.funktion,
  };
}

/** Startwerte einer neuen Erinnerung: Fälligkeit jetzt plus Vorgabefrist nach der Serveruhr. */
export function erinnerungStartwerte(titel = ''): ErinnerungFormWerte {
  return {
    titel,
    beschreibung: '',
    faellig: serverJetzt().add(VORGABE_FRIST_MINUTEN, 'minute'),
    intervall: null,
    empfaenger: [],
  };
}

/**
 * Die Felder einer neuen Erinnerung, ohne Hülle: das Modul setzt sie in sein Formular in der Seite,
 * der Dialog „Neue Erinnerung“ (LLH-2312) in die Dialoghülle. Eine Quelle für beide.
 */
export function ErinnerungFelder({
  funktionen,
}: {
  funktionen: ReturnType<typeof useFunktionsVorschlaege>;
}) {
  const { token } = theme.useToken();
  return (
    <>
      <Feld name="titel" label="Titel / Anlass" rules={[pflicht('Titel')]}>
        <Input aria-label="Titel" placeholder="z. B. Lagemeldung aller EA" />
      </Feld>
      <Feld name="beschreibung" label="Beschreibung (optional)">
        <TextArea aria-label="Beschreibung" rows={2} />
      </Feld>
      <Row gutter={token.marginLG}>
        <Col xs={24} sm={12}>
          <Feld name="faellig" label="Fällig" rules={[pflicht('Fälligkeit')]}>
            <ZeitpunktEingabe art="frist" style={{ width: '100%' }} />
          </Feld>
        </Col>
        <Col xs={24} sm={12}>
          <Feld
            name="intervall"
            label="Intervall (Min, optional)"
            rules={[zahlRegel({ min: 1, max: INTERVALL_MAX_MINUTEN, ganz: true, einheit: 'Min' })]}
          >
            <InputNumber aria-label="Intervall" placeholder="30" />
          </Feld>
        </Col>
      </Row>
      <Feld
        name="empfaenger"
        label="Empfänger/Funktion (optional)"
        // EIN Wert: eine neue Wahl ersetzt die alte, statt sich daneben zu stellen.
        getValueFromEvent={letzterWert}
      >
        <EinWertAuswahl
          vorschlaege={funktionen}
          aria-label="Empfänger"
          placeholder="Funktion (z. B. S2) oder Freitext"
        />
      </Feld>
    </>
  );
}

export default function ErinnerungFormular({
  senden,
  onAnlegen,
  card = true,
  einsatzId,
  speicherung,
}: Props) {
  const [form] = Form.useForm<ErinnerungFormWerte>();
  const funktionen = useFunktionsVorschlaege(einsatzId);

  // Das `return` ist tragend: die Hülle lässt die Felder stehen, wenn die Zusage bricht.
  const absenden = (w: ErinnerungFormWerte) =>
    Promise.resolve().then(() => onAnlegen(erinnerungAusWerten(w, funktionen.katalog)));

  const formular = (
    <ErfassungsFormular<ErinnerungFormWerte>
      form={form}
      initialValues={erinnerungStartwerte()}
      onErfassen={absenden}
      // Das Inline-Formular schließt nach dem Anlegen NICHT — Zuklappen ist ausdrückliche Nutzeraktion.
      onFertig={() => {}}
      laeuft={senden}
      speicherung={speicherung}
      speicherFehlerTitel="Erinnerung nicht angelegt"
      speicherFehlerFallback="Anlegen fehlgeschlagen"
      erfassenText="Erfassen"
      serie
      uebernahme={UEBERNAHME}
    >
      <ErinnerungFelder funktionen={funktionen} />
    </ErfassungsFormular>
  );

  if (!card) return formular;
  return (
    <Paneel titel="Neue Erinnerung" koerperPolster>
      {formular}
    </Paneel>
  );
}
