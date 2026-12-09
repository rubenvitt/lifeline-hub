import { Alert, App, Form, Input, Spin } from 'antd';
import type { FormInstance } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { ETB_INHALT_MAX } from '../api/eingabegrenzen';
import { useAuth } from '../auth/AuthContext';
import { listeMeldungen } from '../api/meldungen';
import { angehaltenOhneStand } from '../api/abrufZustand';
import { einsatzKeys } from '../api/queryKeys';
import type { Meldung, MeldungPrioritaet, NeueMeldung } from '../api/types';
import { alsBackendZeit } from '../anzeige/zeitEingabe';
import { ErfassungsFormular } from '../components/Erfassung';
import { Feld, Paneel, Segmentleiste, Stapel } from '../components/instrument';
import MeldungKarte from '../meldungen/MeldungKarte';
import { erfasseMeldungOfflineFaehig } from '../offline/schreiben';
import { serverJetzt } from '../offline/serveruhr';
import type { Eigenposition } from '../pages/lagekarte/useEigenposition';
import StandortFeld from './StandortFeld';
import { pflicht } from '../components/pflichtRegel';
import { vorgemerktDauer, vorgemerktText } from '../offline/vorgemerktText';

const PRIORITAETEN: readonly { wert: MeldungPrioritaet; label: string }[] = [
  { wert: 'normal', label: 'normal' },
  { wert: 'dringend', label: 'dringend' },
  { wert: 'sofort', label: 'sofort' },
];

/** Art einer Gerätemeldung (LLH-1031): eine Lagemeldung steht ab dem Senden in der Lage. */
type GeraetArt = 'meldung' | 'lagemeldung';

const ARTEN: readonly { wert: GeraetArt; label: string }[] = [
  { wert: 'meldung', label: 'Meldung' },
  { wert: 'lagemeldung', label: 'Lagemeldung' },
];

/** Werte des Meldungsformulars; eine Seite mit eigener Vorbelegung hält die Instanz selbst. */
export interface GeraetMeldungWerte {
  inhalt: string;
  art: GeraetArt;
  prioritaet: MeldungPrioritaet;
  /** Nur mit `standort` (Einheitengerät, LLH-1579): auf Knopfdruck ermittelt, sonst ohne. */
  standort?: Eigenposition | null;
}

const MELDUNG_START: GeraetMeldungWerte = {
  inhalt: '',
  art: 'meldung',
  prioritaet: 'normal',
  standort: null,
};

/** Segmentleiste der Art als Formularfeld. */
function ArtFeld({
  value = 'meldung',
  onChange,
}: {
  value?: GeraetArt;
  onChange?: (wert: GeraetArt) => void;
}) {
  return (
    <Segmentleiste
      beschriftung="Art"
      wert={value}
      onWechsel={(w) => onChange?.(w)}
      optionen={ARTEN}
    />
  );
}

/** Segmentleiste als Formularfeld (`value`/`onChange` von `Form.Item`). */
function PrioritaetFeld({
  value = 'normal',
  onChange,
}: {
  value?: MeldungPrioritaet;
  onChange?: (wert: MeldungPrioritaet) => void;
}) {
  return (
    <Segmentleiste
      beschriftung="Priorität"
      wert={value}
      onWechsel={(w) => onChange?.(w)}
      optionen={PRIORITAETEN}
    />
  );
}

/**
 * Meldung an die Einsatzleitung und die eigenen Meldungen eines Geräts (Scope-Matrix: anlegen,
 * eigene lesen; UHS-Laptop und Abschnittsgerät). Absender ist die Stelle; Meldeweg und
 * Ereigniszeit setzt das Gerät, denn dort gibt es keinen Funkspruch abzuschreiben. Die Art wählt
 * die Stelle nur zwischen Meldung und Lagemeldung (LLH-1031); eine Lagemeldung bleibt es auch mit
 * Priorität sofort (die Priorität alarmiert ohnehin), eine Meldung mit sofort ist eine
 * Sofortmeldung. Nach dem Senden steht die Art wieder auf „Meldung“. Den
 * strukturierten Absender setzt beim Abschnittsgerät der Server. Ohne Netz merkt die
 * Warteschlange die Meldung vor.
 *
 * `standort` (Einheitengerät, LLH-1579) bietet „Mein Standort“: einmal ermittelt, an jeder Art
 * Meldung (F9), ohne Netz mit vorgemerkt. Keine laufende Ortung (F3).
 *
 * `vorbelegung` füllt den Inhalt (etwa die Fehlmenge aus der Verpflegung, LFH-1044) — bewusst
 * per `setFieldsValue` statt `initialValues`: die Hülle setzt nach dem Senden darauf zurück, die
 * Meldung stünde sonst sofort wieder da (Muster `NachforderungFormular`).
 *
 * „Nachschub melden“ und „Ausfall melden“ (LLH-2538) nehmen das Formular als eigene Seite: sie
 * halten die Instanz (`form`, der Inhalt folgt der Auswahl der Posten), belegen die Priorität vor
 * (`prioritaet`), zeigen die eigenen Meldungen nicht (`ohneListe`) und verlassen die Seite nach
 * dem Senden oder Abbrechen (`onFertig`, `onAbbrechen`).
 */
export default function GeraetMeldungen({
  einsatzId,
  absender,
  schreibgeschuetzt,
  vorbelegung,
  standort = false,
  form: formVonAussen,
  prioritaet = 'normal',
  ohneListe = false,
  onFertig,
  onAbbrechen,
}: {
  einsatzId: number;
  /** Absender als Freitext, z. B. „UHS Nord · Laptop 1“. */
  absender: string;
  schreibgeschuetzt: boolean;
  /** Vorbelegter Inhalt; die Seite hält ihn identitätsstabil. */
  vorbelegung?: string | null;
  /** „Mein Standort“ anbieten (Einheitengerät). */
  standort?: boolean;
  /** Formularinstanz der Seite, wenn sie den Inhalt selbst nachzieht. */
  form?: FormInstance<GeraetMeldungWerte>;
  /** Vorbelegte Priorität; nach dem Senden steht sie wieder da. */
  prioritaet?: MeldungPrioritaet;
  /** Ohne die Liste „Eigene Meldungen“ (eigene Seite für einen Anlass). */
  ohneListe?: boolean;
  /** Nach dem Senden (auch vorgemerkt); ohne Angabe bleibt das Formular leer stehen. */
  onFertig?: () => void;
  /** Bietet „Abbrechen“ an. */
  onAbbrechen?: () => void;
}) {
  const { benutzer } = useAuth();
  const qc = useQueryClient();
  const { message } = App.useApp();
  const [eigeneForm] = Form.useForm<GeraetMeldungWerte>();
  const form = formVonAussen ?? eigeneForm;

  // Erst mit eingehängtem Formular: ohne Schreibrecht (oder solange es unbekannt ist) fehlt es.
  useEffect(() => {
    if (!vorbelegung || schreibgeschuetzt) return;
    form.setFieldsValue({ inhalt: vorbelegung });
  }, [form, vorbelegung, schreibgeschuetzt]);

  const meldungenQuery = useQuery({
    queryKey: einsatzKeys.meldungen(einsatzId),
    queryFn: () => listeMeldungen(einsatzId),
    enabled: !ohneListe,
  });

  const senden = useMutation({
    // Wie `MeldungenPage`: die Funktion merkt ohne Netz selbst vor (LFH-705).
    networkMode: 'always',
    mutationFn: (d: NeueMeldung) => {
      if (!benutzer) throw new Error('Nicht angemeldet');
      return erfasseMeldungOfflineFaehig(benutzer.id, einsatzId, d);
    },
    // Leeren übernimmt `ErfassungsFormular`, und nur nach Erfolg; abgelehnt bleibt der Wortlaut,
    // und der Grund steht über „Erfassen“ (`speicherung`, LFH-1077). Kein `onError`-Toast:
    // Netz- und Leitungsfehler merkt die Funktion vor, nur eine fachliche Ablehnung kommt an.
    onSuccess: (ergebnis) => {
      if (ergebnis.zustand === 'vorgemerkt') {
        message.warning(vorgemerktText(ergebnis.grund, ''), vorgemerktDauer(ergebnis.grund));
        return;
      }
      // Am Spiegel (LLH-1492): ein Antrag an die führende Instanz, noch ohne Nummer.
      if (ergebnis.zustand === 'beantragt') {
        message.info('Beantragt');
        return;
      }
      qc.invalidateQueries({ queryKey: einsatzKeys.meldungen(einsatzId) });
      message.success(`Meldung #${ergebnis.daten.lfd_nr} gesendet`);
    },
  });

  const absenden = (w: GeraetMeldungWerte) =>
    senden.mutateAsync({
      absender,
      empfaenger: 'Einsatzleitung',
      meldeweg: 'sonstige',
      meldungsart:
        w.art === 'lagemeldung'
          ? 'lagemeldung'
          : w.prioritaet === 'sofort'
            ? 'sofortmeldung'
            : 'sonstige',
      prioritaet: w.prioritaet,
      inhalt: w.inhalt.trim(),
      ereigniszeit: alsBackendZeit(serverJetzt()),
      ...(standort && w.standort ? { lat: w.standort.lat, lon: w.standort.lon } : {}),
    });

  const meldungen: Meldung[] = [...(meldungenQuery.data ?? [])].sort((a, b) =>
    (b.ereigniszeit ?? '').localeCompare(a.ereigniszeit ?? ''),
  );

  return (
    <Stapel abstand="md">
      {!schreibgeschuetzt && (
        <Paneel titel="Meldung an die Einsatzleitung" koerperPolster>
          <ErfassungsFormular<GeraetMeldungWerte>
            form={form}
            initialValues={{ ...MELDUNG_START, prioritaet }}
            onErfassen={absenden}
            // Inline: nach dem Senden bleibt das Formular stehen, leer, für die nächste Meldung.
            onFertig={onFertig ?? (() => {})}
            onAbbrechen={onAbbrechen}
            // Nur in der Gerätehülle: „Meldung senden“ klebt über der Navigation (LLH-1760); den
            // Grund des Paneels liest der Fuß selbst.
            fussKlebt="seite"
            laeuft={senden.isPending}
            erfassenText="Erfassen"
            speicherung={senden}
            speicherFehlerTitel="Meldung nicht gesendet"
            speicherFehlerFallback="Senden fehlgeschlagen"
          >
            <Feld<GeraetMeldungWerte>
              name="inhalt"
              label="Inhalt"
              rules={[pflicht('Inhalt', { whitespace: true })]}
            >
              <Input.TextArea autoSize={{ minRows: 3, maxRows: 8 }} maxLength={ETB_INHALT_MAX} />
            </Feld>
            <Feld<GeraetMeldungWerte> name="art" label="Art">
              <ArtFeld />
            </Feld>
            <Feld<GeraetMeldungWerte> name="prioritaet" label="Priorität">
              <PrioritaetFeld />
            </Feld>
            {standort && (
              <Feld<GeraetMeldungWerte> name="standort" label="Standort">
                <StandortFeld />
              </Feld>
            )}
          </ErfassungsFormular>
        </Paneel>
      )}
      {!ohneListe && (
        <Paneel titel="Eigene Meldungen" koerperPolster>
          {/* Ohne Netz angehalten ist die Liste nicht geladen, nicht leer (LLH-2376). */}
          {meldungenQuery.isError || angehaltenOhneStand(meldungenQuery) ? (
            <Alert type="error" showIcon title="Meldungen konnten nicht geladen werden" />
          ) : meldungenQuery.isLoading ? (
            <Spin />
          ) : meldungen.length === 0 ? (
            <span>Noch keine Meldungen von dieser Stelle</span>
          ) : (
            <Stapel abstand="xs">
              {meldungen.map((m) => (
                <MeldungKarte key={m.id} meldung={m} einsatzId={einsatzId} />
              ))}
            </Stapel>
          )}
        </Paneel>
      )}
    </Stapel>
  );
}
