import { Alert, Button, Form, Input, Spin } from 'antd';
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { App } from 'antd';
import { Feld, Stapel } from '../components/instrument';
import { ErfassungsModal } from '../components/Erfassung';
import { SpeicherFehler } from '../components/SpeicherHinweis';
import OtpEingabe from '../components/OtpEingabe';
import { pflicht } from '../components/pflichtRegel';
import { ApiError } from '../api/client';
import {
  GRUND_CODE_NOETIG,
  bestaetigeMitPasswort,
  bestaetigePasskeyAbschluss,
  bestaetigePasskeyStart,
  ladeBestaetigung,
  ssoBestaetigungUrl,
} from '../api/bestaetigung';
import { globalKeys } from '../api/queryKeys';
import {
  GRUND_BESTAETIGUNG_NOETIG,
  webauthnRegistrierungAbschliessen,
  webauthnRegistrierungStarten,
} from '../api/webauthn';
import { inZone } from '../anzeige/zeitDarstellung';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';

/** Längste Bezeichnung, die der Server annimmt. */
const LABEL_MAX = 80;

/** Zurück auf diese Adresse leitet der SSO-Weg (mit `bestaetigt=1` bzw. `bestaetigung=…`). */
export const PASSKEY_NEU_PFAD = '/profil?passkey=neu';

export type PasskeySchritt = 'bestaetigen' | 'anlegen';

interface Werte {
  passwort?: string;
  code?: string;
  label?: string;
}

/** `confirmed_until` (UTC, mit oder ohne Zonenangabe) → liegt es noch in der Zukunft? */
function istBestaetigt(bis: string | null | undefined): boolean {
  if (!bis) return false;
  const text = bis.trim().replace(' ', 'T');
  const mitZone = /(?:[zZ]|[+-]\d\d:?\d\d)$/.test(text);
  return Date.parse(mitZone ? text : `${text}Z`) > Date.now();
}

/**
 * Passkey hinzufügen in zwei Schritten (LLH-2174). Schritt 1 bestätigt die Sitzung (Passwort mit
 * Code, vorhandener Passkey oder neue Anmeldung bei der Organisation, je nach `methods` des
 * Kontos), Schritt 2 legt den Passkey an. Steht die Sitzung schon im Bestätigungsfenster, beginnt
 * der Dialog bei Schritt 2; antwortet `register/start` trotzdem `bestaetigung_noetig` (das Fenster
 * lief ab), springt er zurück auf Schritt 1.
 *
 * Hülle wie `PasswortAendernDialog`: `ErfassungsModal`, die Ablehnung steht im Dialog, die Felder
 * bleiben. Der SSO-Weg verlässt die Seite; der Server leitet auf {@link PASSKEY_NEU_PFAD} zurück,
 * die Seite öffnet den Dialog dann mit `startSchritt` und `startFehler`.
 */
export default function PasskeyHinzufuegenDialog({
  offen,
  onSchliessen,
  startSchritt,
  startFehler,
}: {
  offen: boolean;
  onSchliessen: () => void;
  /** Erster Schritt, wenn schon feststeht, etwa nach der Rückkehr vom SSO-Weg. */
  startSchritt?: PasskeySchritt;
  /** Fehler, mit dem der Dialog öffnet (SSO-Bestätigung gescheitert). */
  startFehler?: string;
}) {
  const [form] = Form.useForm<Werte>();
  const qc = useQueryClient();
  const { message } = App.useApp();
  const { konventionen } = useAnzeigeKonventionen();
  const [wahl, setWahl] = useState<PasskeySchritt | null>(startSchritt ?? null);
  const [hinweis, setHinweis] = useState<string | null>(startFehler ?? null);

  // Vorgabe „Passkey vom TT.MM.JJJJ“ in der Anzeigezone, nie in der des Browsers (ADR-0012). Der
  // Server rechnet nicht selbst, damit er nicht in der Rechnerzone landet.
  const vorgabe = useMemo(
    () =>
      `Passkey vom ${inZone(dayjs.utc().format('YYYY-MM-DD HH:mm:ss'), konventionen).format('DD.MM.YYYY')}`,
    // Beim Öffnen neu: ein Dialog über Mitternacht soll nicht das gestrige Datum tragen.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [konventionen, offen],
  );

  const status = useQuery({
    queryKey: globalKeys.bestaetigung(),
    queryFn: ladeBestaetigung,
    enabled: offen,
    // Immer frisch: ein alter Stand riefe „bestätigt“ für ein Fenster, das längst zu ist.
    staleTime: 0,
  });

  const bestaetigt = istBestaetigt(status.data?.confirmed_until);
  const schritt: PasskeySchritt | null =
    wahl ??
    (status.isFetching || status.data === undefined
      ? null
      : bestaetigt
        ? 'anlegen'
        : 'bestaetigen');
  const methoden = status.data?.methods ?? [];
  const mitPasswort = methoden.includes('password');
  const mitCode = mitPasswort && (status.data?.code_required ?? false);

  function weiterZu(naechster: PasskeySchritt) {
    setHinweis(null);
    anlegen.reset();
    setWahl(naechster);
  }

  const passwort = useMutation({
    mutationFn: (w: Werte) => bestaetigeMitPasswort(w.passwort ?? '', w.code),
    onError: (e) => {
      // Der Stand kannte den Code noch nicht (zweiter Faktor frisch eingerichtet): neu lesen.
      if (e instanceof ApiError && e.grund === GRUND_CODE_NOETIG) void status.refetch();
    },
  });

  const mitPasskey = useMutation({
    mutationFn: async () => {
      const herausforderung = await bestaetigePasskeyStart();
      const cred = await startAuthentication({ optionsJSON: herausforderung.publicKey });
      await bestaetigePasskeyAbschluss(cred);
    },
    onSuccess: () => {
      form.resetFields();
      weiterZu('anlegen');
    },
  });

  const anlegen = useMutation({
    mutationFn: async (w: Werte) => {
      const label = (w.label ?? '').trim() || vorgabe;
      const ccr = await webauthnRegistrierungStarten(label);
      const cred = await startRegistration({ optionsJSON: ccr.publicKey });
      await webauthnRegistrierungAbschliessen(cred);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: globalKeys.passkeys() });
    },
    onError: (e) => {
      if (e instanceof ApiError && e.grund === GRUND_BESTAETIGUNG_NOETIG) {
        // Das Fenster ist zwischen Schritt 1 und 2 abgelaufen.
        void status.refetch();
        setHinweis('Die Bestätigung ist abgelaufen. Erneut bestätigen.');
        setWahl('bestaetigen');
      }
    },
  });

  const laeuft = passwort.isPending || mitPasskey.isPending || anlegen.isPending;

  function schliessen() {
    passwort.reset();
    mitPasskey.reset();
    anlegen.reset();
    setWahl(null);
    setHinweis(null);
    onSchliessen();
  }

  function zurOrganisation() {
    window.location.assign(ssoBestaetigungUrl(PASSKEY_NEU_PFAD));
  }

  return (
    <ErfassungsModal<Werte>
      offen={offen}
      titel="Passkey hinzufügen"
      form={form}
      initialValues={{ label: vorgabe }}
      erfassenText={schritt === 'anlegen' ? 'Passkey anlegen' : 'Bestätigen'}
      laeuft={laeuft}
      // Ohne Passwortweg gibt es im ersten Schritt nichts abzusenden; die anderen Wege sind Knöpfe.
      gesperrt={schritt === null || (schritt === 'bestaetigen' && !mitPasswort)}
      speicherung={{ error: null, isPending: laeuft, reset: () => undefined }}
      // `mutateAsync`: bei Ablehnung muss die Zusage brechen (LFH-332), sonst leert die Hülle.
      onErfassen={(w) => (schritt === 'anlegen' ? anlegen.mutateAsync(w) : passwort.mutateAsync(w))}
      onFertig={() => {
        if (schritt === 'anlegen') {
          message.success('Passkey angelegt');
          schliessen();
        } else {
          weiterZu('anlegen');
        }
      }}
      onAbbrechen={schliessen}
    >
      {schritt === null && (
        <div style={{ textAlign: 'center', padding: 24 }}>
          {status.isError ? (
            <SpeicherFehler fehler={status.error} titel="Bestätigung nicht lesbar" />
          ) : (
            <Spin />
          )}
        </div>
      )}

      {schritt === 'bestaetigen' && (
        <Stapel abstand="md">
          {hinweis && <Alert type="error" showIcon title={hinweis} />}
          <p style={{ margin: 0 }}>Vor dem Anlegen eines Passkeys die Anmeldung bestätigen.</p>
          <SpeicherFehler
            fehler={passwort.error ?? mitPasskey.error}
            titel="Nicht bestätigt"
            fallback="Bestätigung fehlgeschlagen"
          />
          {methoden.length === 0 && (
            <Alert
              type="warning"
              showIcon
              title="Für dieses Konto gibt es keinen Weg zur Bestätigung."
            />
          )}
          {mitPasswort && (
            <>
              <Feld label="Aktuelles Passwort" name="passwort" rules={[pflicht('Passwort')]}>
                <Input.Password autoComplete="current-password" />
              </Feld>
              {mitCode && (
                <Feld label="Code aus der Authenticator-App" name="code" rules={[pflicht('Code')]}>
                  <OtpEingabe />
                </Feld>
              )}
            </>
          )}
          {methoden.includes('passkey') && (
            <Button
              block
              loading={mitPasskey.isPending}
              disabled={laeuft && !mitPasskey.isPending}
              onClick={() => mitPasskey.mutate()}
            >
              Mit vorhandenem Passkey bestätigen
            </Button>
          )}
          {methoden.includes('sso') && (
            <Button block disabled={laeuft} onClick={zurOrganisation}>
              Bei der Organisation neu anmelden
            </Button>
          )}
        </Stapel>
      )}

      {schritt === 'anlegen' && (
        <Stapel abstand="md">
          <SpeicherFehler
            fehler={anlegen.error}
            titel="Passkey nicht angelegt"
            fallback="Passkey-Registrierung fehlgeschlagen"
          />
          <Feld
            label="Bezeichnung"
            name="label"
            rules={[{ max: LABEL_MAX, message: `Höchstens ${LABEL_MAX} Zeichen` }]}
          >
            <Input maxLength={LABEL_MAX} autoComplete="off" />
          </Feld>
        </Stapel>
      )}
    </ErfassungsModal>
  );
}
