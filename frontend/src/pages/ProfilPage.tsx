import { Alert, App, Button, Form, Typography } from 'antd';
import AdminPage from '../components/AdminPage';
import {
  Augenbraue,
  Datenfeld,
  Datenraster,
  Feld,
  Knopfreihe,
  Paneel,
  monoStil,
  Stapel,
  useRollen,
} from '../components/instrument';
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { QRCodeSVG } from 'qrcode.react';
import KopierbarerText from '../components/KopierbarerText';
import OtpEingabe from '../components/OtpEingabe';
import { fehlerText } from '../api/client';
import { providerListe } from '../api/auth';
import { ladeOrganisation } from '../api/organisation';
import { globalKeys } from '../api/queryKeys';
import { enrollFinish } from '../api/totp';
import { entferneEigenenPasskey, ladeEigenePasskeys } from '../api/passkeys';
import type { AuthProvider, OrgRolle, SystemRolle, TotpEnrollStart } from '../api/types';
import { kontoRollenNamen } from '../einsatz/rollenVokabular';
import { useAuth } from '../auth/AuthContext';
import PasskeyHinzufuegenDialog, { type PasskeySchritt } from '../auth/PasskeyHinzufuegenDialog';
import PasskeyListe from '../auth/PasskeyListe';
import PasswortAendernDialog from '../auth/PasswortAendernDialog';
import SitzungsListe from '../auth/SitzungsListe';
import {
  beendeAndereEigeneSitzungen,
  beendeEigeneSitzung,
  ladeEigeneSitzungen,
} from '../api/sitzungen';
import TotpPasswortDialog from '../auth/TotpPasswortDialog';
import { huelleAnmeldungImBrowser, huelleSperrtPasskey } from '../huelle/faehigkeiten';
import ZeitdarstellungGeraetWahl from '../anzeige/ZeitdarstellungGeraetWahl';
import AnzeigeLeisten, { ANZEIGE_LEISTEN_BREITE } from '../components/AnzeigeLeisten';
import { pflicht } from '../components/pflichtRegel';

interface TotpCodeWerte {
  code: string;
}

/**
 * Rollen-Beschriftung als Wort statt als Wire-Wert, aus dem Rollen-Vokabular (LLH-1818): dieselben
 * Namen wie Benutzerverwaltung und Benutzermenü, ohne Rolle „Keine Rolle“.
 */
function rollenText(benutzer: { system_rolle: SystemRolle; org_rolle: OrgRolle } | null): string {
  if (!benutzer) return '—';
  return kontoRollenNamen(benutzer).join(', ');
}

/**
 * Laufendes TOTP-Enrollment: das Secret ist serverseitig gespeichert, aber noch nicht aktiv
 * (`totp_aktiviert = 0`) — erst ein bestätigender Code in `enrollFinish` schaltet MFA scharf (s.
 * `enrollStart` in `api/totp.ts`).
 */
interface TotpEnrollment {
  otpauthUrl: string;
  secretBase32: string;
}

export default function ProfilPage() {
  const { benutzer, aktualisiere } = useAuth();
  // Kein weiterer Alert-Zustand neben `totpFehler`: das Kopieren ist eine
  // flüchtige Aktion ohne Folgezustand. `<AntApp>` steht in main.tsx und test/utils.tsx.
  const { message } = App.useApp();
  const { token, rollen } = useRollen();
  const [provider, setProvider] = useState<AuthProvider[]>([]);
  // Der Name der Organisation steht nicht an `BenutzerAnzeige` (nur `org_id`) — eigener Abruf. Nicht-blockierend und ohne
  // Fehlerzweig: schlägt er fehl, zeigt die Kopfsektion „—", die Sicherheits-Abschnitte bleiben
  // bedienbar.
  const { data: organisation } = useQuery({
    queryKey: globalKeys.organisation(),
    queryFn: ladeOrganisation,
  });
  // Rückkehr vom SSO-Weg der Bestätigung (LLH-2174): `?passkey=neu` mit `bestaetigt=1` öffnet den
  // Dialog bei Schritt 2, mit `bestaetigung=fehlgeschlagen` bei Schritt 1 samt Fehler. Der Anlass
  // wird einmal gelesen; die Adresse wird gleich bereinigt, damit ein Neuladen nichts wiederholt.
  const [suchParameter, setSuchParameter] = useSearchParams();
  const [passkeyStart] = useState<{ schritt: PasskeySchritt; fehler?: string } | null>(() => {
    if (suchParameter.get('passkey') !== 'neu') return null;
    if (suchParameter.get('bestaetigt') === '1') return { schritt: 'anlegen' };
    if (suchParameter.get('bestaetigung') === 'fehlgeschlagen') {
      return {
        schritt: 'bestaetigen',
        fehler: 'Die Bestätigung über die Organisation ist fehlgeschlagen.',
      };
    }
    return null;
  });
  const [passkeyDialogOffen, setPasskeyDialogOffen] = useState(passkeyStart !== null);
  useEffect(() => {
    if (!suchParameter.has('passkey')) return;
    setSuchParameter(
      (alt) => {
        const neu = new URLSearchParams(alt);
        for (const name of ['passkey', 'bestaetigt', 'bestaetigung']) neu.delete(name);
        return neu;
      },
      { replace: true },
    );
  }, [suchParameter, setSuchParameter]);

  // TOTP-Enroll.
  const [totpForm] = Form.useForm<TotpCodeWerte>();
  const [totpEnrollment, setTotpEnrollment] = useState<TotpEnrollment | null>(null);
  const [totpFehler, setTotpFehler] = useState<string | null>(null);
  const [totpLaedt, setTotpLaedt] = useState(false);
  const [totpDialogOffen, setTotpDialogOffen] = useState(false);
  /** Riegel gegen zwei gleichzeitige `enrollFinish` — s. `totpBestaetigen`. */
  const sendetRef = useRef(false);
  // Die Recovery-Codes gibt der Server nur einmal zurück (bei `enrollFinish`) — lokaler State,
  // unabhängig von `totp_aktiviert`: dreht `aktualisiere()` den Status auf „aktiv", darf die Box
  // nicht verschwinden (einzige Chance, die Codes zu sichern).
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);

  const [passwortDialogOffen, setPasswortDialogOffen] = useState(false);

  // Aktive Auth-Provider laden (wie LoginPage), um die Passkey- und Passwort-Sektion bedingt zu
  // rendern.
  useEffect(() => {
    providerListe()
      .then(setProvider)
      // Fehler/Netzwerkproblem → Passkey- und Passwort-Sektion bleiben ausgeblendet.
      .catch(() => setProvider([]));
  }, []);

  const webauthnAktiv = provider.some((p) => p.typ === 'webauthn' && p.aktiviert);
  // Der SSO-Weg der Bestätigung nennt den Anmeldedienst wie die Anmeldeseite (LLH-2174).
  const ssoAnbieter = provider.find((p) => p.typ === 'oidc' && p.aktiviert)?.anzeigename;
  // Ohne Passwort-Anmeldung kein Passwortwechsel (LFH-471); der Server lehnt ihn dann ohnehin mit
  // 403 ab. Anders als die LoginPage kein Rückfall auf „aktiv" bei leerer Liste: dort sperrte er
  // sonst jeden aus, hier bliebe nur ein Knopf, der nicht wirken kann.
  const passwortAktiv = provider.some((p) => p.typ === 'passwort' && p.aktiviert);
  // Ein SSO-only-Konto hat kein lokales Passwort und könnte kein „bisheriges“ nennen; der Server
  // antwortete mit 422. Kein toter Knopf (LFH-370): ohne lokales Passwort kein Abschnitt (LFH-828).
  // Dieselbe Bedingung gilt für die TOTP-Einrichtung (LFH-1013): sie verlangt das aktuelle
  // Passwort, und der Zweitfaktor schützt ohnehin nur die Passwort-Anmeldung.
  const lokalesPasswortNutzbar = passwortAktiv && (benutzer?.passwort_gesetzt ?? false);
  // WebAuthn verlangt einen Secure Context (https/localhost); ohne ihn scheiterte
  // `navigator.credentials.create`, bevor eine Ceremony beginnt. Der Knopf erscheint nur, wenn er
  // funktionieren kann.
  const passkeyMoeglich = window.isSecureContext && webauthnAktiv;
  // Die macOS-Hülle kann keinen Passkey ausführen und sagt es selbst (LFH-817): statt der
  // Einrichtung steht dort ein Satz, wo es geht.
  const passkeyGesperrt = passkeyMoeglich && huelleSperrtPasskey();
  const passkeySichtbar = passkeyMoeglich && !passkeyGesperrt;
  // Die Liste steht auch dort, wo kein Passkey angelegt werden kann (Hülle ohne Passkey, Provider
  // aus), solange es welche gibt: Entfernen muss möglich bleiben (LLH-2174). Dieselbe Abfrage wie
  // in der Liste (ein Abruf).
  const passkeysAbfrage = useQuery({
    queryKey: globalKeys.passkeysEigene(),
    queryFn: ladeEigenePasskeys,
  });
  const hatPasskeys = (passkeysAbfrage.data?.length ?? 0) > 0;
  // Dieselbe Frage für die Zwischenablage: `navigator.clipboard` ist ein Secure-Context-Feature und
  // dort sonst gar nicht vorhanden. Die Fähigkeit wird gefragt, nicht geraten; ein Knopf, der
  // nichts tut, ist schlimmer als keiner.
  const kopierenMoeglich = typeof navigator.clipboard?.writeText === 'function';

  // Ein TOTP-Enrollment startet erst nach dem aktuellen Passwort (`TotpPasswortDialog`, LFH-1013).
  // Ein erneuter Start überschreibt serverseitig nur ein noch nicht bestätigtes Secret; bei aktivem
  // TOTP lehnt der Server ab (422, LFH-794), ein Gerätewechsel braucht den Admin-Reset.
  function totpGestartet(start: TotpEnrollStart) {
    setTotpFehler(null);
    setTotpEnrollment({ otpauthUrl: start.otpauth_url, secretBase32: start.secret_base32 });
  }

  // Zurück zur Passwortabfrage (LLH-2175): nach 15 Minuten oder fünf falschen Codes hat der Server
  // die Einrichtung verworfen, und auch sonst soll niemand nur durch Neuladen aus der QR-Ansicht
  // kommen. Der neue Start ersetzt das alte Secret serverseitig.
  function totpNeuBeginnen() {
    setTotpEnrollment(null);
    setTotpFehler(null);
    totpForm.resetFields();
    setTotpDialogOffen(true);
  }

  async function totpBestaetigen(werte: TotpCodeWerte) {
    // Doppelabsende-Riegel wie in `LoginPage`: die sechste Ziffer sendet selbst ab, zwei Wege
    // führen hierher, und ein TOTP-Code ist serverseitig genau einmal gültig — der zweite Aufruf
    // meldete einen Fehler für einen Code, der gerade funktioniert hat.
    if (sendetRef.current) return;
    sendetRef.current = true;
    setTotpFehler(null);
    setTotpLaedt(true);
    try {
      const antwort = await enrollFinish(werte.code);
      setRecoveryCodes(antwort.recovery_codes);
      setTotpEnrollment(null);
      totpForm.resetFields();
      await aktualisiere();
    } catch (e) {
      setTotpFehler(fehlerText(e, 'Code ungültig'));
    } finally {
      // Fällt im finally: nach einer Ablehnung muss der nächste Versuch sofort gehen.
      sendetRef.current = false;
      setTotpLaedt(false);
    }
  }

  function recoveryCodesKopieren() {
    if (!recoveryCodes) return;
    // Beide Ausgänge melden sich — der einzige Ein-Klick-Weg zu Codes, die nur einmal angezeigt
    // werden, darf kein stiller No-Op sein. Zwei Zweige: `writeText` kann vorhanden sein und
    // trotzdem ablehnen (NotAllowedError, fehlende Berechtigung). Kein `?.`, weil der Aufrufer die
    // Fähigkeit über `kopierenMoeglich` geprüft hat.
    navigator.clipboard.writeText(recoveryCodes.join('\n')).then(
      () => message.success('Wiederherstellungscodes kopiert'),
      () =>
        message.error(
          'Kopieren fehlgeschlagen — die Codes oben lassen sich markieren und kopieren',
        ),
    );
  }

  const totpAktiv = benutzer?.totp_aktiviert ?? false;

  return (
    // Reine Formularseite: ausdrücklich schmal.
    <AdminPage titel="Profil" breite="schmal">
      <Stapel abstand="md">
        <Paneel titel="Konto">
          {/* Die Organisation kommt aus einem eigenen Abruf; fällt der aus, bleibt „—".
              Benutzername in Mono: er ist eine Kennung, kein Name. */}
          <Datenraster spalten={2} beschriftung="Kontodaten" style={{ border: 0 }}>
            <Datenfeld label="Anzeigename">{benutzer?.anzeigename ?? '—'}</Datenfeld>
            <Datenfeld label="Benutzername" mono>
              {benutzer?.benutzername ?? '—'}
            </Datenfeld>
            <Datenfeld label="Rollen">{rollenText(benutzer)}</Datenfeld>
            <Datenfeld label="Organisation">{organisation?.name ?? '—'}</Datenfeld>
          </Datenraster>
        </Paneel>

        {/* Licht, Hand und Helligkeit (LLH-1730, Wörter LLH-2688): dieselben Leisten wie im
            Benutzermenü, hier auch außerhalb eines Einsatzes zu finden. Darunter die Gerätewahl der
            Zeitdarstellung (LLH-1053, E3), wie das Koordinatensystem am Gerät; deshalb heißt das
            Paneel nicht „Umstände“. */}
        <Paneel titel="Darstellung auf diesem Gerät" koerperPolster>
          <div style={{ maxWidth: ANZEIGE_LEISTEN_BREITE }}>
            <Stapel abstand="lg">
              <AnzeigeLeisten hasTitel={false} />
              <ZeitdarstellungGeraetWahl />
            </Stapel>
          </div>
        </Paneel>

        <Paneel titel="Sicherheit" koerperPolster>
          <Stapel abstand="lg">
            {lokalesPasswortNutzbar && (
              <section style={{ maxWidth: 480 }}>
                <Augenbraue als="h3" style={{ marginBottom: token.marginXS }}>
                  Passwort
                </Augenbraue>
                <Typography.Paragraph type="secondary">
                  Beendet alle anderen Anmeldungen dieses Kontos.
                </Typography.Paragraph>
                <Button onClick={() => setPasswortDialogOffen(true)}>Passwort ändern</Button>
                <PasswortAendernDialog
                  offen={passwortDialogOffen}
                  onSchliessen={() => setPasswortDialogOffen(false)}
                />
              </section>
            )}

            {(passkeyMoeglich || hatPasskeys) && (
              <section style={{ maxWidth: 480 }}>
                <Augenbraue als="h3" style={{ marginBottom: token.marginXS }}>
                  Passkey
                </Augenbraue>
                {/* Den Weg in die Lageline-App nur nennen, wenn die Hülle „Im Browser anmelden“
                    anbietet (LFH-818); sonst nichts versprechen (LFH-817). */}
                {passkeyGesperrt && (
                  <Typography.Paragraph type="secondary">
                    {huelleAnmeldungImBrowser()
                      ? 'Nur im Browser einrichtbar; Anmeldung über „Im Browser anmelden“.'
                      : 'Nur im Browser verfügbar.'}
                  </Typography.Paragraph>
                )}
                {(passkeySichtbar || hatPasskeys) && (
                  <div style={{ marginBottom: token.margin }}>
                    <PasskeyListe
                      titel="Passkeys"
                      queryKey={globalKeys.passkeysEigene()}
                      laden={ladeEigenePasskeys}
                      entferne={entferneEigenenPasskey}
                    />
                  </div>
                )}
                {passkeySichtbar && (
                  <>
                    <Button onClick={() => setPasskeyDialogOffen(true)}>Passkey hinzufügen</Button>
                    <PasskeyHinzufuegenDialog
                      offen={passkeyDialogOffen}
                      onSchliessen={() => setPasskeyDialogOffen(false)}
                      startSchritt={passkeyStart?.schritt}
                      startFehler={passkeyStart?.fehler}
                      ssoAnbieter={ssoAnbieter}
                    />
                  </>
                )}
              </section>
            )}

            {/* Ohne nutzbares lokales Passwort keine Einrichtung (LFH-1013); ein schon aktiver
                Zweitfaktor und frisch ausgegebene Codes bleiben sichtbar. */}
            {(totpAktiv || recoveryCodes != null || lokalesPasswortNutzbar) && (
              <section style={{ maxWidth: 480 }}>
                <Augenbraue als="h3" style={{ marginBottom: token.marginXS }}>
                  Zweiter Faktor (Code aus App)
                </Augenbraue>

                {recoveryCodes && (
                  <Alert
                    type="warning"
                    showIcon
                    style={{ marginBottom: token.marginLG }}
                    // `title` statt des in antd 6 abgelösten `message`.
                    title="Wiederherstellungscodes jetzt sichern"
                    description={
                      <div>
                        <Typography.Paragraph style={{ marginBottom: token.marginSM }}>
                          Nur jetzt sichtbar. Einziger Zugang bei Geräteverlust; jeder Code gilt
                          einmal.
                        </Typography.Paragraph>
                        <pre
                          style={{
                            background: rollen.flaeche2,
                            padding: token.padding,
                            borderRadius: 0,
                            ...monoStil('mono'),
                            marginBottom: token.marginSM,
                            whiteSpace: 'pre-wrap',
                          }}
                        >
                          {recoveryCodes.join('\n')}
                        </pre>
                        {/* `block` statt Klein-Angabe: der einzige Ein-Klick-Weg zu Codes, die
                          nur einmal angezeigt werden. Ohne Zwischenablage kein toter Knopf,
                          sondern der Zustand; das `<pre>` darüber bleibt markierbar (LFH-1078). */}
                        {kopierenMoeglich ? (
                          <Button block onClick={recoveryCodesKopieren}>
                            Codes kopieren
                          </Button>
                        ) : (
                          <Typography.Text type="secondary">
                            Keine Zwischenablage auf dieser Verbindung
                          </Typography.Text>
                        )}
                      </div>
                    }
                  />
                )}

                {totpFehler && (
                  <Alert
                    type="error"
                    title={totpFehler}
                    showIcon
                    style={{ marginBottom: token.margin }}
                  />
                )}

                {totpAktiv ? (
                  <>
                    <Alert
                      type="success"
                      title="Zweiter Faktor aktiv"
                      showIcon
                      style={{ marginBottom: token.marginSM }}
                    />
                    <Typography.Paragraph type="secondary">
                      Abschalten kann nur ein Administrator.
                    </Typography.Paragraph>
                  </>
                ) : totpEnrollment ? (
                  <div>
                    <Typography.Paragraph strong>QR-Code scannen</Typography.Paragraph>
                    <div
                      style={{
                        // Ein QR-Code braucht hellen Grund, auch im Nachtbetrieb — Scanner lesen
                        // dunkle Module auf hellem Feld. Grund und Ruhezone (4 Module, `marginSize`)
                        // trägt das SVG selbst (`bgColor`-Vorgabe der Bibliothek); die Hülle nimmt
                        // nur die Modus-Rolle.
                        background: rollen.flaeche,
                        width: 'fit-content',
                        marginBottom: token.marginSM,
                      }}
                    >
                      <QRCodeSVG value={totpEnrollment.otpauthUrl} size={200} marginSize={4} />
                    </div>
                    {/* Kopieren über einen Knopf der Dichte-Staffel statt `copyable` (LFH-763). */}
                    <div style={{ marginBottom: token.marginSM }}>
                      <KopierbarerText text={totpEnrollment.secretBase32} bezeichnung="Schlüssel">
                        Schlüssel zur manuellen Eingabe: <code>{totpEnrollment.secretBase32}</code>
                      </KopierbarerText>
                    </div>
                    <Form
                      layout="vertical"
                      form={totpForm}
                      onFinish={totpBestaetigen}
                      disabled={totpLaedt}
                      requiredMark={false}
                    >
                      <Feld
                        label="Code aus der Authenticator-App"
                        name="code"
                        rules={[pflicht('Code')]}
                      >
                        {/* Dasselbe Primitiv wie auf der Anmeldeseite (Ziffern-Tastatur,
                          Längengrenze, Ziffern-Optik). */}
                        <OtpEingabe autoFocus onVoll={() => totpForm.submit()} />
                      </Feld>
                      <Knopfreihe>
                        <Button type="primary" htmlType="submit" loading={totpLaedt}>
                          Bestätigen
                        </Button>
                        <Button onClick={totpNeuBeginnen}>Neu beginnen</Button>
                      </Knopfreihe>
                    </Form>
                  </div>
                ) : (
                  lokalesPasswortNutzbar && (
                    <>
                      <Button onClick={() => setTotpDialogOffen(true)}>
                        Zweiten Faktor einrichten
                      </Button>
                      <TotpPasswortDialog
                        offen={totpDialogOffen}
                        onGestartet={totpGestartet}
                        onSchliessen={() => setTotpDialogOffen(false)}
                      />
                    </>
                  )
                )}
              </section>
            )}
          </Stapel>
        </Paneel>

        {/* Laufende Sitzungen des eigenen Kontos (LFH-1092): ein verlorenes Gerät abmelden, ohne
            das Passwort zu wechseln. */}
        <Paneel titel="Anmeldungen" koerperPolster>
          <SitzungsListe
            titel="Anmeldungen"
            queryKey={globalKeys.sitzungenEigene()}
            laden={ladeEigeneSitzungen}
            beendeEine={beendeEigeneSitzung}
            beendeAlle={beendeAndereEigeneSitzungen}
            alleText="Alle anderen beenden"
          />
        </Paneel>
      </Stapel>
    </AdminPage>
  );
}
