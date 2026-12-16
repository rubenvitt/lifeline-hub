import { Button, Checkbox, Collapse, Flex, Form, Input } from 'antd';
import { INFOTELEFON_KURZ_MAX, INFOTELEFON_NOTIZ_MAX } from '../api/eingabegrenzen';
import { zeichenGrenze, zeichenRegel } from '../components/zeichenGrenze';
import { ZeitpunktEingabe } from '../anzeige/ZeitpunktEingabe';
import type { RefSelectProps } from 'antd';
import type { Dayjs } from 'dayjs';
import { useEffect, useId, useRef, useState } from 'react';
import type { InfotelefonAnliegen } from '../api/types';
import type { AnrufEingabe } from '../api/infotelefon';
import { Feld, Schnellerfassungszeile, useRollen } from '../components/instrument';
import type { Feldbreite } from '../theme/tokens';
import { Select } from '../components/Select';
import { SpeicherFehler } from '../components/SpeicherHinweis';
import Tastenkuerzel from '../components/Tastenkuerzel';
import { useViewport } from '../components/useViewport';
import { alsBackendZeit } from '../anzeige/zeitEingabe';
import { ANLIEGEN_LABEL, ANLIEGEN_REIHENFOLGE } from './labels';
import { pflicht } from '../components/pflichtRegel';
import {
  UngewoehnlichZeile,
  ereignisZukunft,
  trotzdemText,
  useUngewoehnlich,
} from '../components/ungewoehnlich';

/**
 * Schnellerfassung des Informationstelefons (LFH-554, Spec `stab-infotelefon`): am Fuß der Seite,
 * für Serienbetrieb am Bürgertelefon.
 *
 * - Sichtbar: Anliegen, Notiz, „Rückruf nötig“. Name, Rückrufnummer und Uhrzeit liegen
 *   eingeklappt — außer die Rückrufnummer wird Pflicht: dann steht sie offen da, denn ein
 *   Pflichtfeld gehört nie hinter die Einklappung (Erfassungs-Norm).
 * - Absende-Knopf im `<form>`, deshalb sendet Enter. Nach dem Speichern sind die Felder leer und
 *   der Fokus steht wieder im Anliegen (`requestAnimationFrame`). „Werte behalten“ gibt es nicht:
 *   jeder Anruf ist ein neuer.
 * - Die Taste steht am Knopf, nicht als Satz darunter (LFH-1078): `aria-keyshortcuts` immer, die
 *   ↵-Kappe nur ab `lg` mit feinem Zeiger (Muster `etb/Schnellerfassung.tsx`).
 * - Leere Uhrzeit: der Server setzt jetzt (`routes/infotelefon.rs`), daher der Platzhalter.
 * - Scheitert das Speichern, bleiben die Felder stehen und der Grund steht darüber.
 * - `einklappbar` (unter `md`, solange der Fokus nicht in der Leiste liegt, LFH-1067): bei leerem
 *   Formular und ohne Fehler stehen nur Anliegen und „Erfassen“ da — dasselbe Muster wie die
 *   ETB-Leiste (`etb/AGENTS.md`, Erfassung), sonst verdeckte die Leiste beim Öffnen alle Anrufe.
 *   Eingeklappt wird nur ein leeres Formular, also geht nichts verloren.
 * - Uhrzeit in der Zukunft (LLH-2468, `frontend/AGENTS.md`, „Knapp voraus bleibt heute“): der erste
 *   Druck sendet nicht, klappt „Anrufer und Uhrzeit“ auf, legt den Fokus in die Uhrzeit und nennt
 *   den Grund; der Knopf heißt dann „Trotzdem erfassen“. Von Hand gebaut, denn die Leiste ist ein
 *   eigenes `Form` ohne `ErfassungsFormular`. Eine gehaltene Enter-Taste bestätigt nicht.
 * - `focusRequest` (LLH-1127): jeder neue Wert legt den Fokus ins Anliegen — die Seite zählt ihn
 *   hoch, wenn die Schnellaktion „Anruf erfassen“ (`?neu=1`) ankommt. Der Wert beim Einhängen
 *   zählt nicht: ein Neu-Einhängen (Freigabe kurz entzogen) holt den Fokus nicht ungefragt.
 */
interface Werte {
  anliegen?: InfotelefonAnliegen;
  notiz?: string;
  rueckruf_noetig?: boolean;
  anrufer_name?: string;
  rueckruf?: string;
  eingang?: Dayjs;
}

/** Steht nichts im Formular? Leerzeichen zählen nicht als Inhalt. */
export function formularLeer(w: Werte | undefined): boolean {
  if (w == null) return true;
  return (
    w.anliegen == null &&
    !w.notiz?.trim() &&
    w.rueckruf_noetig !== true &&
    !w.anrufer_name?.trim() &&
    !w.rueckruf?.trim() &&
    w.eingang == null
  );
}

/** Zwei Zeitpunkte gleich? Für die Bestätigung genau eines Werts (`useUngewoehnlich`). */
function gleicherZeitpunkt(a: Dayjs | null | undefined, b: Dayjs | null | undefined): boolean {
  if (a == null || b == null) return a == null && b == null;
  return a.valueOf() === b.valueOf();
}

/**
 * Zähler an der Leiste: „n erfasst · m nicht gesendet · k beantragt“, leer ohne alle. „erfasst“
 * und „beantragt“ zählen die Serie; „nicht gesendet“ ist der Stand der Warteschlange und fällt,
 * sobald der Abgleich nachsendet (LLH-2494).
 */
function serienHinweis(
  erfasst: number,
  nichtGesendet: number,
  beantragt: number,
): string | undefined {
  const teile = [
    erfasst > 0 ? `${erfasst} erfasst` : null,
    nichtGesendet > 0 ? `${nichtGesendet} nicht gesendet` : null,
    beantragt > 0 ? `${beantragt} beantragt` : null,
  ].filter(Boolean);
  return teile.length > 0 ? teile.join(' · ') : undefined;
}

export default function AnrufErfassung({
  onErfassen,
  laeuft,
  fehler,
  einklappbar = false,
  focusRequest = 0,
  nichtGesendet = 0,
}: {
  /** `'vorgemerkt'`: ohne Netz auf dem Gerät gesichert (LLH-2494), zählt nicht als „erfasst“
   *  (die Warteschlange meldet `nichtGesendet`); `'beantragt'`: am Spiegel ein Antrag, zählt als
   *  „beantragt“. Sonst „erfasst“. */
  onErfassen: (eingabe: AnrufEingabe) => Promise<unknown>;
  laeuft: boolean;
  fehler: unknown;
  /** Darf die Leiste einklappen (Handschirm, Fokus außerhalb)? Siehe Kopfkommentar. */
  einklappbar?: boolean;
  /** Zähler: jeder neue Wert fokussiert das Anliegen (Schnellaktion, Kopfkommentar). */
  focusRequest?: number;
  /** Anrufe dieses Einsatzes, die auf dem Gerät auf das Netz warten (LLH-2494). */
  nichtGesendet?: number;
}) {
  const [form] = Form.useForm<Werte>();
  const { token } = useRollen();
  const { istSchmal, istBeruehrung, abBreite } = useViewport();
  const anliegenRef = useRef<RefSelectProps>(null);
  const sendetRef = useRef(false);
  const [gespeichert, setGespeichert] = useState(0);
  // Nur für den Fokus: auch ein vorgemerkter Anruf leert die Felder (Effekt unten).
  const [vorgemerkt, setVorgemerkt] = useState(0);
  const [beantragt, setBeantragt] = useState(0);
  const rueckrufNoetig = Form.useWatch('rueckruf_noetig', form) === true;
  const leer = Form.useWatch(formularLeer, form) !== false;
  const eingeklappt = einklappbar && leer && fehler == null;
  const eingang = Form.useWatch('eingang', form);
  const ungew = useUngewoehnlich<Dayjs | null | undefined>(
    eingang,
    ereignisZukunft,
    gleicherZeitpunkt,
  );
  const hinweisId = useId();
  const [weitereOffen, setWeitereOffen] = useState(false);
  const [rueckfrageTick, setRueckfrageTick] = useState(0);

  /**
   * Nach dem Speichern steht der Fokus wieder im Anliegen. Als Effekt auf den Zähler, nicht per
   * `requestAnimationFrame`: `resetFields` hängt jedes Feld neu ein (rc-field-form wechselt den
   * Schlüssel), und unter Last lief der Frame vor diesem Commit. Der Fokus landete dann im alten,
   * gleich entfernten Select und fiel auf `body`. Der Effekt läuft im selben Commit wie das Neu-
   * Einhängen, der Ref zeigt dort schon auf das neue Feld.
   */
  useEffect(() => {
    if (gespeichert + vorgemerkt + beantragt > 0) anliegenRef.current?.focus();
  }, [gespeichert, vorgemerkt, beantragt]);
  // Die Rückfrage legt den Fokus erst NACH dem Commit in die Uhrzeit: der Klappteil, den sie im
  // selben Zug öffnet, steht erst dann im Fluss (wie `Erfassung.tsx`, LLH-1759).
  useEffect(() => {
    if (rueckfrageTick > 0) form.scrollToField('eingang', { block: 'center', focus: true });
  }, [rueckfrageTick, form]);
  const handledFocusRequest = useRef(focusRequest);
  useEffect(() => {
    if (focusRequest === handledFocusRequest.current) return;
    handledFocusRequest.current = focusRequest;
    anliegenRef.current?.focus();
  }, [focusRequest]);

  const absenden = async (w: Werte) => {
    if (sendetRef.current || !w.anliegen) return;
    if (!ungew.vorAbsenden(w.eingang)) {
      setWeitereOffen(true);
      setRueckfrageTick((n) => n + 1);
      return;
    }
    sendetRef.current = true;
    try {
      const ergebnis = await onErfassen({
        anliegen: w.anliegen,
        notiz: w.notiz,
        anrufer_name: w.anrufer_name,
        rueckruf: w.rueckruf,
        rueckruf_noetig: w.rueckruf_noetig === true,
        ...(w.eingang ? { eingang_at: alsBackendZeit(w.eingang) } : {}),
      });
      form.resetFields();
      ungew.zuruecksetzen();
      if (ergebnis === 'vorgemerkt') setVorgemerkt((n) => n + 1);
      else if (ergebnis === 'beantragt') setBeantragt((n) => n + 1);
      else setGespeichert((n) => n + 1);
    } catch {
      // Der Grund steht als `fehler` über der Zeile; die Felder bleiben stehen.
    } finally {
      sendetRef.current = false;
    }
  };

  // In der Zeile „Anrufer und Uhrzeit“ mit Anteil, darunter allein ohne: in der senkrechten Reihe
  // wäre die Flex-Basis eine Höhe.
  const rueckrufFeld = (zeile?: Feldbreite) => (
    <Feld
      label="Rückrufnummer"
      name="rueckruf"
      rules={[{ required: rueckrufNoetig, whitespace: true, message: 'Rückrufnummer fehlt' }]}
      abstand="ohne"
      zeile={zeile}
    >
      <Input placeholder="Telefon" maxLength={INFOTELEFON_KURZ_MAX} />
    </Feld>
  );

  return (
    <Form<Werte>
      form={form}
      // Eigener Name: „Anruf bearbeiten“ hat dieselben Felder, ohne Präfix trügen beide dieselben
      // ids und das Label im Dialog zeigte auf die Erfassung (LLH-2311).
      name="anruf-erfassung"
      layout="vertical"
      onFinish={(w) => void absenden(w)}
      onKeyDown={(e) => {
        // Eine gehaltene Enter-Taste bestätigt die Rückfrage nicht (LLH-2423).
        if (ungew.grund !== null && e.key === 'Enter' && e.repeat) e.preventDefault();
      }}
    >
      <Flex vertical gap={token.marginXS}>
        {fehler != null && <SpeicherFehler fehler={fehler} titel="Anruf nicht erfasst" />}
        <Schnellerfassungszeile
          gestapelt={istSchmal}
          // Vier Bedienelemente in einer Zelle: jedes Feld mit eigenem Rahmen, sonst stand die
          // Notiz rahmenlos neben dem umrandeten Anliegen (LFH-978).
          felderUmrandet
          hinweis={eingeklappt ? undefined : serienHinweis(gespeichert, nichtGesendet, beantragt)}
        >
          <Flex wrap gap={token.marginXS} style={{ width: '100%', padding: token.paddingXS }}>
            <Feld
              name="anliegen"
              rules={[pflicht('Anliegen')]}
              abstand="ohne"
              zeile={eingeklappt ? 'voll' : 'schmal'}
            >
              <Select
                ref={anliegenRef}
                aria-label="Anliegen"
                placeholder="Anliegen"
                options={ANLIEGEN_REIHENFOLGE.map((a) => ({ value: a, label: ANLIEGEN_LABEL[a] }))}
              />
            </Feld>
            {!eingeklappt && (
              <>
                <Feld
                  name="notiz"
                  rules={[zeichenRegel(INFOTELEFON_NOTIZ_MAX, 'Notiz')]}
                  abstand="ohne"
                  zeile="mittel"
                >
                  <Input
                    aria-label="Notiz"
                    placeholder="Notiz zum Anruf"
                    // Einzeilig in der Zeile: Enter sendet, auch auf Touch (Enter-Vertrag, LLH-1766).
                    enterKeyHint="send"
                    // Zähler ab 80 % im Feld selbst (Suffix), keine weitere Zeile (LFH-937).
                    count={zeichenGrenze(INFOTELEFON_NOTIZ_MAX)}
                  />
                </Feld>
                <Feld name="rueckruf_noetig" valuePropName="checked" abstand="ohne">
                  <Checkbox>Rückruf nötig</Checkbox>
                </Feld>
              </>
            )}
            <Button
              type="primary"
              htmlType="submit"
              loading={laeuft}
              aria-keyshortcuts="Enter"
              aria-describedby={ungew.grund !== null && !eingeklappt ? hinweisId : undefined}
            >
              {trotzdemText(ungew, 'Erfassen', 'erfassen')}
              {!istBeruehrung && abBreite('lg') && (
                <Tastenkuerzel aria-hidden style={{ marginInlineStart: token.marginXS }}>
                  ↵
                </Tastenkuerzel>
              )}
            </Button>
          </Flex>
        </Schnellerfassungszeile>
        {rueckrufNoetig && rueckrufFeld()}
        {!eingeklappt && (
          <Collapse
            ghost
            activeKey={weitereOffen ? ['weitere'] : []}
            onChange={(keys) => setWeitereOffen(keys.includes('weitere'))}
            items={[
              {
                key: 'weitere',
                label: 'Anrufer und Uhrzeit',
                forceRender: true,
                children: (
                  <Flex wrap gap={token.marginSM}>
                    <Feld label="Name" name="anrufer_name" abstand="ohne" zeile="schmal">
                      <Input maxLength={INFOTELEFON_KURZ_MAX} />
                    </Feld>
                    {!rueckrufNoetig && rueckrufFeld('schmal')}
                    <Feld
                      label="Uhrzeit"
                      name="eingang"
                      abstand="ohne"
                      zeile="schmal"
                      extra={<UngewoehnlichZeile id={hinweisId} grund={ungew.grund} />}
                    >
                      <ZeitpunktEingabe
                        art="ereignis"
                        ohneZukunftHinweis
                        placeholder="jetzt"
                        style={{ width: '100%' }}
                      />
                    </Feld>
                  </Flex>
                ),
              },
            ]}
          />
        )}
      </Flex>
    </Form>
  );
}
