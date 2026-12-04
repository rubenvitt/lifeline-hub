import { Alert, Button, Form, Input, Spin } from 'antd';
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App } from 'antd';
import { Feld, Stapel, useRollen } from '../components/instrument';
import { ErfassungsModal } from '../components/Erfassung';
import { SpeicherFehler } from '../components/SpeicherHinweis';
import OtpEingabe from '../components/OtpEingabe';
import { pflicht } from '../components/pflichtRegel';
import { zeichenGrenze, zeichenRegel } from '../components/zeichenGrenze';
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
import { PASSKEY_LABEL_MAX } from '../api/eingabegrenzen';
import {
  GRUND_BESTAETIGUNG_NOETIG,
  webauthnRegistrierungAbschliessen,
  webauthnRegistrierungStarten,
} from '../api/webauthn';
import { kalenderdatumLang } from '../anzeige/zeitDarstellung';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { serverJetzt, serverJetztMs } from '../offline/serveruhr';

/** Zurück auf diese Adresse leitet der SSO-Weg (mit `bestaetigt=1` bzw. `bestaetigung=…`). */
export const PASSKEY_NEU_PFAD = '/profil?passkey=neu';

export type PasskeySchritt = 'bestaetigen' | 'anlegen';

interface Werte {
  passwort?: string;
  code?: string;
  label?: string;
}

/**
 * `confirmed_until` (UTC, mit oder ohne Zonenangabe) → liegt es noch in der Zukunft? Nach der
 * Serveruhr (LLH-2417): der Server setzt und prüft die Frist.
 */
function istBestaetigt(bis: string | null | undefined): boolean {
  if (!bis) return false;
  const text = bis.trim().replace(' ', 'T');
  const mitZone = /(?:[zZ]|[+-]\d\d:?\d\d)$/.test(text);
  return Date.parse(mitZone ? text : `${text}Z`) > serverJetztMs();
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
 *
 * Der Schritt wird beim ersten frischen Stand nach dem Öffnen festgehalten: ein späteres Neuladen
 * (etwa nach `code_noetig`) ändert die Wege, blendet aber Felder und Fehler nicht aus.
 */
export default function PasskeyHinzufuegenDialog({
  offen,
  onSchliessen,
  startSchritt,
  startFehler,
  ssoAnbieter,
}: {
  offen: boolean;
  onSchliessen: () => void;
  /** Erster Schritt, wenn schon feststeht, etwa nach der Rückkehr vom SSO-Weg. */
  startSchritt?: PasskeySchritt;
  /** Fehler, mit dem der Dialog öffnet (SSO-Bestätigung gescheitert). */
  startFehler?: string;
  /** Anzeigename des Anmeldediensts der Organisation aus der Provider-Liste, für den SSO-Knopf. */
  ssoAnbieter?: string;
}) {
  const [form] = Form.useForm<Werte>();
  const qc = useQueryClient();
  const { message } = App.useApp();
  const { token } = useRollen();
  const { konventionenOhneGeraet } = useAnzeigeKonventionen();
  const [wahl, setWahl] = useState<PasskeySchritt | null>(startSchritt ?? null);
  const [hinweis, setHinweis] = useState<string | null>(startFehler ?? null);
  // Die eigene Bezeichnung über den Rücksprung auf Schritt 1: sie lässt sich später nicht ändern.
  const gemerkteBezeichnung = useRef<string | null>(null);

  // Vorgabe „Passkey vom TT.MM.JJJJ“ in der Anzeigezone nach der Serveruhr (ADR-0012). Sie wird
  // gespeichert und folgt deshalb nicht der Gerätewahl. Der Server rechnet nicht selbst, damit er
  // nicht in der Rechnerzone landet.
  const vorgabe = useMemo(
    () => `Passkey vom ${kalenderdatumLang(serverJetzt(), konventionenOhneGeraet)}`,
    // Beim Öffnen neu: ein Dialog über Mitternacht soll nicht das gestrige Datum tragen.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [konventionenOhneGeraet, offen],
  );

  const status = useQuery({
    queryKey: globalKeys.bestaetigung(),
    queryFn: ladeBestaetigung,
    enabled: offen,
    // Immer frisch: ein alter Stand riefe „bestätigt“ für ein Fenster, das längst zu ist.
    staleTime: 0,
    // Wer zum Code in die Authenticator-App wechselt, kommt zurück und tippt weiter; ein Neuladen
    // dabei brächte nichts Neues.
    refetchOnWindowFocus: false,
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

  // Den ermittelten Schritt festhalten, sobald der erste frische Stand da ist.
  const ermittelt = schritt !== null && wahl === null && offen;
  useEffect(() => {
    if (ermittelt) setWahl(schritt);
  }, [ermittelt, schritt]);

  function weiterZu(naechster: PasskeySchritt) {
    setHinweis(null);
    passwort.reset();
    mitPasskey.reset();
    anlegen.reset();
    setWahl(naechster);
    if (naechster === 'anlegen' && gemerkteBezeichnung.current !== null) {
      // Die Hülle hat nach dem Bestätigen geleert; die eigene Bezeichnung kommt zurück.
      form.setFieldsValue({ label: gemerkteBezeichnung.current });
      gemerkteBezeichnung.current = null;
    }
  }

  const passwort = useMutation({
    mutationFn: (w: Werte) => bestaetigeMitPasswort(w.passwort ?? '', w.code),
    // Ein Weg zur Zeit: der Fehler des anderen gilt nicht mehr.
    onMutate: (): void => mitPasskey.reset(),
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
    onMutate: (): void => passwort.reset(),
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
    onError: (e, w) => {
      if (e instanceof ApiError && e.grund === GRUND_BESTAETIGUNG_NOETIG) {
        // Das Fenster ist zwischen Schritt 1 und 2 abgelaufen.
        const eigene = (w.label ?? '').trim();
        gemerkteBezeichnung.current = eigene && eigene !== vorgabe ? (w.label ?? null) : null;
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
    gemerkteBezeichnung.current = null;
    onSchliessen();
  }

  function zurOrganisation() {
    window.location.assign(ssoBestaetigungUrl(PASSKEY_NEU_PFAD));
  }

  // Laden oder Ladefehler des Stands, mit „Erneut laden“ (Prüfliste, Klasse 2).
  const standLaden = (
    <div style={{ textAlign: 'center', padding: token.paddingLG }}>
      {status.isError ? (
        <Stapel abstand="sm">
          <SpeicherFehler fehler={status.error} titel="Bestätigung nicht lesbar" />
          <div>
            <Button loading={status.isFetching} onClick={() => void status.refetch()}>
              Erneut laden
            </Button>
          </div>
        </Stapel>
      ) : (
        <Spin />
      )}
    </div>
  );

  return (
    <ErfassungsModal<Werte>
      offen={offen}
      titel="Passkey hinzufügen"
      form={form}
      initialValues={{ label: vorgabe }}
      erfassenText={schritt === 'anlegen' ? 'Passkey anlegen' : 'Bestätigen'}
      laeuft={laeuft}
      // Ohne Passwortweg gibt es im ersten Schritt nichts abzusenden; die anderen Wege sind Knöpfe
      // im Inhalt. Dann steht kein Primärknopf da statt eines gesperrten ohne Grund (LFH-370).
      ohneErfassenKnopf={schritt === 'bestaetigen' && !mitPasswort}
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
      {schritt === null && standLaden}

      {schritt === 'bestaetigen' && (
        <Stapel abstand="md">
          {hinweis && <Alert type="error" showIcon title={hinweis} />}
          <p style={{ margin: 0 }}>Vor dem Anlegen eines Passkeys die Anmeldung bestätigen.</p>
          {/* Ohne Stand (vorgegebener Schritt nach dem SSO-Weg) behauptet der Dialog keinen Weg. */}
          {status.data === undefined && standLaden}
          <SpeicherFehler
            fehler={passwort.error ?? mitPasskey.error}
            titel="Nicht bestätigt"
            fallback="Bestätigung fehlgeschlagen"
          />
          {status.data !== undefined && methoden.length === 0 && (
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
              {ssoAnbieter
                ? `Bei ${ssoAnbieter} neu anmelden`
                : 'Bei der Organisation neu anmelden'}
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
            rules={[zeichenRegel(PASSKEY_LABEL_MAX, 'Bezeichnung')]}
          >
            <Input count={zeichenGrenze(PASSKEY_LABEL_MAX)} autoComplete="off" />
          </Feld>
        </Stapel>
      )}
    </ErfassungsModal>
  );
}
