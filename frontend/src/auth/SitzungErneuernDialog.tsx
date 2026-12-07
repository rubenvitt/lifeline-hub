import { Alert, Button, Flex, Modal } from 'antd';
import { useState, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { tagUndUhrzeit } from '../anzeige/zeitDarstellung';
import { Stapel } from '../components/instrument';
import { useMinutenTakt } from '../components/useMinutenTakt';
import { geraetTabRaeumen } from '../offline/geraetRaeumung';
import { useOnline } from '../offline/useOnline';
import AnmeldeFormular from './AnmeldeFormular';
import { useAuth } from './AuthContext';
import {
  abonniereErneuern,
  anmeldungEndetStufe,
  erneuernSchliessen,
  leseErneuernOffen,
  oeffneErneuern,
} from './anmeldungEndet';

/**
 * Erneuern vor der Höchstdauer (LLH-2322, D7/D8). Eine Stunde vorher fragt ein Hinweis einmal je
 * Tab und Höchstdauer, mit „Erneuern“ und „Später“. „Erneuern“ (hier oder aus dem Kopfhinweis
 * `AnmeldungEndetHinweis`) zeigt die Anmeldung in einem schließbaren Dialog über der sichtbaren
 * Seite; die Seite bleibt montiert, ihre Eingaben auch. Was nach der Anmeldung geschieht,
 * entscheidet der `AuthProvider`, solange das Erneuern offen ist: dieselbe Person arbeitet weiter,
 * eine andere lädt die Seite neu.
 *
 * Nichts bei einem gekoppelten Gerät und während einer Unterbrechung: dann führt
 * `SitzungBeendetDialog`. Gehört ins Sitzungs-Layout neben ihn (`App.tsx`).
 */
export default function SitzungErneuernDialog() {
  const { benutzer, unterbrechung } = useAuth();
  const offen = useSyncExternalStore(abonniereErneuern, leseErneuernOffen, leseErneuernOffen);
  const jetzt = useMinutenTakt();
  const online = useOnline();
  const { konventionen } = useAnzeigeKonventionen();
  const { pathname, search, hash } = useLocation();
  /** Die Höchstdauer, zu der der Hinweis schon beantwortet ist: je Tab einmal. */
  const [beantwortet, setBeantwortet] = useState<string | null>(null);

  const endet = benutzer?.geraet == null ? benutzer?.sitzung_endet_spaetestens : null;
  if (!benutzer || !endet || unterbrechung) return null;
  const stufe = anmeldungEndetStufe(endet, jetzt);
  const zeit = tagUndUhrzeit(endet, konventionen);
  // Die App-Anmeldung bietet bei kurzer Restzeit selbst die neue Anmeldung an
  // (`AppAnmeldungPage`); ein zweites Angebot darüber verdeckte sie.
  const hinweis =
    stufe === 'gleich' && beantwortet !== endet && !offen && pathname !== '/app-anmeldung';

  const erneuern = () => {
    setBeantwortet(endet);
    oeffneErneuern();
  };

  return (
    <>
      {hinweis && (
        <Modal
          open
          title="Anmeldung endet bald"
          onCancel={() => setBeantwortet(endet)}
          footer={
            <Flex justify="end" gap="small">
              <Button onClick={() => setBeantwortet(endet)}>Später</Button>
              <Button type="primary" onClick={erneuern}>
                Erneuern
              </Button>
            </Flex>
          }
        >
          {`Die Anmeldung endet ${zeit}. Jetzt erneuern, dann geht die Arbeit ohne Unterbrechung weiter. Eingaben auf dieser Seite bleiben erhalten.`}
        </Modal>
      )}
      <Modal
        open={offen}
        title="Anmeldung erneuern"
        onCancel={erneuernSchliessen}
        footer={null}
        destroyOnHidden
      >
        <Stapel abstand="sm">
          <span>{`Die Anmeldung endet ${zeit}. Eingaben auf dieser Seite bleiben erhalten.`}</span>
          {online ? (
            <AnmeldeFormular
              zielPfad={`${pathname}${search}${hash}`}
              onAngemeldet={erneuernSchliessen}
              benutzernameVorgabe={benutzer.benutzername}
              ssoHinweis="Verlässt die Seite, Eingaben auf dieser Seite gehen verloren"
              // Wer über SSO zurückkommt, kann eine andere Person sein: der Speicher des Tabs geht
              // vorher.
              vorUmleitung={geraetTabRaeumen}
            />
          ) : (
            <Alert
              type="warning"
              showIcon
              title="Erneuern braucht eine Verbindung zum Server. Die Seite bleibt bis dahin nutzbar."
            />
          )}
        </Stapel>
      </Modal>
    </>
  );
}
