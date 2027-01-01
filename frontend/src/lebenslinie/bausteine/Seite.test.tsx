import {
  Activity,
  StrictMode,
  Suspense,
  use,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { useMutation } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { istEingabeOffen } from '../../arbeitsplatz/offeneEingabe';
import { useBlocker, useLocation, useNavigate, useSearchParams } from 'react-router';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { usePlatzAdresse } from '../../routing/platzAdresse';
import { useAdressText } from '../../routing/useAdressWert';
import { renderMitProviders } from '../../test/utils';
import { ThemeModeProvider } from '../../theme/ThemeModeProvider';
import { useOpenAkte } from '../rahmen/PlatzContext';
import { RahmenPlatz } from '../rahmen/RahmenPlatz';
import { SeiteProvider, useAngemeldeteSeite, useIsAlteSeite } from '../rahmen/SeiteContext';
import { Akte } from './Akte';
import { useAkteEntwurf } from './akteEntwurf';
import { Angabe } from './Angabe';
import { Feld } from './Feld';
import { Seite } from './Seite';
import { Taste } from './Taste';
import { Wahl } from './Wahl';

/**
 * Ob der Platz daneben oder statt des Inhalts steht, entscheidet die Container Query; jsdom kennt
 * sie nicht (Breiten: `e2e/lebenslinie-seite.spec.ts`). Dieses CSS stellt ihr Ergebnis „schmal“ nach.
 */
let schmal: HTMLStyleElement;
beforeEach(() => {
  localStorage.clear();
  schmal = document.createElement('style');
  schmal.textContent = '.ll-seite[data-offen] .ll-seite-inhalt { visibility: hidden }';
});
afterEach(() => schmal.remove());

const EINHEITEN = ['San-Zug', 'Logistiktrupp'];

interface EinheitBildenProps {
  save: () => Promise<void>;
  open: (pfad: string) => void;
  /** Die Adresse der leeren Erfassung, wie die Seite sie schreibt. */
  neu: string;
  /** Was sonst in der Akte steht: eine Rückfrage vor dem Verlassen, ein Formular. */
  zusatz?: React.ReactNode;
}

/** Was im Feld „Name“ stand, je Bild. */
const bilder: string[] = [];

/**
 * Eine Erfassung im Platz: Was sie schickt, erledigt `save`. „Speichern“ und „Eintragen …“ hängen am
 * Haken (`onSuccess`), „Sichern“ und „Speichern und …“ warten mit `await`.
 */
function EinheitBilden({ save, open, neu, zusatz }: EinheitBildenProps) {
  const [name, setName] = useState('');
  const [abschnitt, setAbschnitt] = useState<string | null>(null);
  const [zeichnung, setZeichnung] = useState('klein');
  useLayoutEffect(() => void bilder.push(name));
  const { verwerfen } = useAkteEntwurf();
  const speichern = useMutation({ mutationFn: save, onSuccess: () => verwerfen() });
  const eintragen = useMutation({
    mutationFn: save,
    onSuccess: () => verwerfen(() => open(neu)),
  });
  const ohneHaken = useMutation({ mutationFn: save });
  const saveUnd = (weiter?: () => void) => async () => {
    try {
      await ohneHaken.mutateAsync();
    } catch {
      return;
    }
    verwerfen(weiter);
  };
  return (
    <Akte
      titel="Einheit bilden"
      kopf={null}
      fuss={
        <>
          <Taste onClick={() => speichern.mutate()}>Speichern</Taste>
          <Taste onClick={() => void saveUnd()()}>Sichern</Taste>
          <Taste onClick={() => eintragen.mutate()}>Eintragen und noch eine</Taste>
          <Taste onClick={() => void saveUnd(() => open(neu))()}>Speichern und noch eine</Taste>
          <Taste onClick={() => void saveUnd(() => open('/kraefte?einheit=1'))()}>
            Speichern und öffnen
          </Taste>
          <Taste onClick={() => void saveUnd(() => undefined)()}>Speichern und bleiben</Taste>
          <Taste onClick={() => verwerfen()}>Verwerfen</Taste>
        </>
      }
    >
      <Feld name="Name" wert={name} onWert={setName} />
      <Wahl
        name="Abschnitt"
        wert={abschnitt}
        optionen={['Nord', 'Süd'].map((text) => ({ wert: text, text }))}
        onWahl={setAbschnitt}
      />
      <Wahl
        name="Zeichnung"
        ohneEntwurf
        wert={zeichnung}
        optionen={['klein', 'groß'].map((text) => ({ wert: text, text }))}
        onWahl={setZeichnung}
      />
      <Angabe name="Ort" wert={null} onUebernehmen={() => Promise.resolve()} />
      {zusatz}
    </Akte>
  );
}

interface KraefteProps extends Pick<EinheitBildenProps, 'zusatz'> {
  save?: () => Promise<void>;
  setStatus?: () => Promise<void>;
  /** Solange die Einheiten laden, gibt es noch keine Akte. */
  daten?: Promise<void>;
  /**
   * Wie die Seite „Neu“ öffnet: ihre volle Adresse mit Filtern, ohne sie, nur die Angabe, oder eine
   * eigene Adresse ohne Nummer.
   */
  neu?: 'voll' | 'ohne Filter' | 'Angabe' | 'eigene Adresse';
}

function Kraefte({
  save = () => Promise.resolve(),
  setStatus = () => Promise.resolve(),
  daten,
  neu: art = 'voll',
  zusatz,
}: KraefteProps) {
  const [suche] = useSearchParams();
  const { pathname } = useLocation();
  const [frage, setFrage] = useAdressText('frage');
  const platz = usePlatzAdresse(frage ? `/kraefte?frage=${frage}` : '/kraefte');
  const { open } = platz;
  const neu = {
    voll: frage ? `/kraefte?frage=${frage}&neu` : '/kraefte?neu',
    'ohne Filter': '/kraefte?neu',
    Angabe: '?neu',
    'eigene Adresse': frage ? `/kraefte/neu?frage=${frage}` : '/kraefte/neu',
  }[art];
  const [isGeladen, setIsGeladen] = useState(!daten);
  void daten?.then(() => setIsGeladen(true));
  const nummer = isGeladen ? suche.get('einheit') : null;
  const name = nummer === null ? undefined : EINHEITEN[Number(nummer)];
  return (
    <Seite
      titel="Kräfte"
      form="tafel"
      zeile={name && `zeile-${nummer}`}
      inhalt={
        <>
          <input aria-label="Suche" />
          {['offen', 'faellig'].map((f) => (
            <button key={f} type="button" onClick={() => setFrage(f)}>
              Filter {f}
            </button>
          ))}
          <button type="button" onClick={() => setFrage(undefined)}>
            Ohne Filter
          </button>
          <button type="button" onClick={() => open(neu)}>
            Neu
          </button>
          <button type="button" onClick={() => open('/kraefte?einheit=0')}>
            Fällig: San-Zug
          </button>
          {EINHEITEN.map((e, i) => (
            <button
              key={e}
              id={`zeile-${i}`}
              type="button"
              onClick={() => open(`/kraefte?einheit=${i}`)}
            >
              {e}
            </button>
          ))}
        </>
      }
      platz={
        suche.has('neu') || pathname === '/kraefte/neu' ? (
          <EinheitBilden key="neu" save={save} open={open} neu={neu} zusatz={zusatz} />
        ) : (
          name !== undefined && (
            <Akte key={nummer} titel={name} kopf={null} fuss={null}>
              <Angabe name="Aufgabe" wert="Betreuung" onUebernehmen={() => Promise.resolve()} />
              <Angabe
                name="Status"
                wert="frei"
                optionen={['frei', 'gebunden'].map((text) => ({ wert: text, text }))}
                onUebernehmen={setStatus}
              />
            </Akte>
          )
        )
      }
      adresse={platz}
    />
  );
}

/** Was ein Alarm tut: Die Akte derselben Seite öffnet deren Platz, alles andere ist ein Weg. */
function AlarmOeffnen({ pfad }: { pfad: string }) {
  const openAkte = useOpenAkte();
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => void (openAkte(pfad) || navigate(pfad))}>
      Öffnen {pfad}
    </button>
  );
}

/** Der Rahmen mit einem Knopf, der die Alarme in den Platz stellt. */
function Rahmen({ ziel, children }: { ziel?: string; children: React.ReactNode }) {
  const knopf = useRef<HTMLButtonElement>(null);
  const [hasAlarme, setHasAlarme] = useState(false);
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  return (
    <SeiteProvider>
      <button ref={knopf} type="button" onClick={() => setHasAlarme(!hasAlarme)}>
        Alarme 2
      </button>
      <button type="button" onClick={() => navigate(-1)}>
        Browser zurück
      </button>
      <button type="button" onClick={() => navigate('/kraefte?einheit=1')}>
        Suche: Logistiktrupp
      </button>
      <button type="button" onClick={() => navigate('/etb')}>
        Zum ETB
      </button>
      <button type="button" onClick={() => navigate('/kraefte')}>
        Zu den Kräften
      </button>
      <output>{pathname + search}</output>
      <main>
        {children}
        {hasAlarme && (
          <RahmenPlatz
            art="alarme"
            knopf={knopf}
            titel="Alarme und Eingänge"
            licht="tag"
            hand="maus"
            onSchliessen={() => setHasAlarme(false)}
          >
            <button type="button">Gesehen</button>
            {ziel && <AlarmOeffnen pfad={ziel} />}
          </RahmenPlatz>
        )}
      </main>
      <button type="button">Bereiche</button>
    </SeiteProvider>
  );
}

const renderSeite = (route = '/kraefte', seite = <Kraefte />, ziel?: string) =>
  renderMitProviders(
    <ThemeModeProvider>
      <Rahmen ziel={ziel}>{seite}</Rahmen>
    </ThemeModeProvider>,
    { route },
  );

const taste = (name: string) => screen.getByRole('button', { name });
const akte = (name: string) => screen.queryByRole('complementary', { name });
const adresse = () => screen.getByRole('status').textContent;
const inhalt = () => document.querySelector<HTMLElement>('.ll-seite-inhalt')!;
const alarme = () => akte('Alarme und Eingänge');

describe('die Seite dahinter wird fertig, während die Alarme offen sind', () => {
  const Lade = ({ stand }: { stand: 'gerippe' | 'fertig' | 'alt' }) =>
    stand === 'alt' ? (
      <p>Alte Seite</p>
    ) : (
      <Seite key={stand} titel="Kräfte" form="tafel" inhalt={stand} />
    );
  function Ladend({ von, nach }: { von: 'gerippe' | 'alt'; nach: 'fertig' | 'alt' }) {
    const [stand, setStand] = useState<'gerippe' | 'fertig' | 'alt'>(von);
    useEffect(() => {
      const listener = () => setStand(nach);
      window.addEventListener('geladen', listener);
      return () => window.removeEventListener('geladen', listener);
    }, [nach]);
    return <Lade stand={stand} />;
  }

  test.each([
    { von: 'gerippe', nach: 'fertig' },
    { von: 'alt', nach: 'fertig' },
    { von: 'gerippe', nach: 'alt' },
  ] as const)(
    '$von → $nach: Der Fokus bleibt, nichts darin wird neu gebaut',
    async ({ von, nach }) => {
      renderSeite('/kraefte', <Ladend von={von} nach={nach} />);
      await userEvent.click(taste('Alarme 2'));
      const gesehen = taste('Gesehen');
      gesehen.focus();
      act(() => void window.dispatchEvent(new Event('geladen')));
      expect(taste('Gesehen')).toBe(gesehen);
      expect(gesehen).toHaveFocus();
      await userEvent.click(taste('Alarme 2'));
      expect(alarme()).toBeNull();
      expect(document.querySelector('.ll-umzug')).toBeNull();
    },
  );
});

describe('Platz neben dem Inhalt', () => {
  test('öffnet die Akte mit Fokus und Adresse, Schließen bringt beides zurück', async () => {
    renderSeite();
    await userEvent.click(taste('San-Zug'));
    expect(akte('San-Zug')).toHaveFocus();
    expect(adresse()).toBe('/kraefte?einheit=0');
    expect(inhalt()).not.toHaveAttribute('inert');
    await userEvent.click(taste('Schließen'));
    expect(akte('San-Zug')).toBeNull();
    expect(taste('San-Zug')).toHaveFocus();
    expect(adresse()).toBe('/kraefte');
  });

  test('Browser-Zurück schließt', async () => {
    renderSeite();
    await userEvent.click(taste('San-Zug'));
    await userEvent.click(taste('Browser zurück'));
    expect(akte('San-Zug')).toBeNull();
    expect(adresse()).toBe('/kraefte');
  });

  test('neu geladen steht sie wieder da; Schließen geht zu ihrer Zeile', async () => {
    renderSeite('/kraefte?einheit=1');
    expect(akte('Logistiktrupp')).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(adresse()).toBe('/kraefte');
    expect(taste('Logistiktrupp')).toHaveFocus();
  });

  test('ohne Zeile geht der Fokus in den Inhalt, nie verloren', async () => {
    function OhneZeile() {
      const isOffen = useLocation().search !== '';
      return (
        <Seite
          titel="Kräfte"
          form="tafel"
          inhalt="Tafel"
          platz={
            isOffen && <Akte key="1" titel="San-Zug" kopf={null} fuss={null} children={null} />
          }
          adresse={usePlatzAdresse('/')}
        />
      );
    }
    renderSeite('/?einheit=1', <OhneZeile />);
    await userEvent.keyboard('{Escape}');
    expect(inhalt()).toHaveFocus();
  });

  test('auch mit einem Entwurf, der bleibt, kehrt der Fokus zum Auslöser zurück', async () => {
    renderSeite();
    await userEvent.click(taste('Neu'));
    await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), 'San{Escape}');
    expect(akte('Einheit bilden')).toBeNull();
    expect(taste('Neu')).toHaveFocus();
  });

  test('ein Entwurf überlebt das Schließen und den Wechsel zu einer anderen Akte', async () => {
    renderSeite();
    await userEvent.click(taste('San-Zug'));
    await userEvent.click(taste('Aufgabe Betreuung'));
    await userEvent.type(screen.getByRole('textbox', { name: 'Aufgabe' }), ' und Lage');
    await userEvent.click(taste('Logistiktrupp'));
    expect(screen.queryByRole('textbox', { name: 'Aufgabe' })).toBeNull();
    await userEvent.click(taste('Schließen'));
    await userEvent.click(taste('San-Zug'));
    expect(akte('San-Zug')).toHaveFocus();
    expect(screen.getByRole('textbox', { name: 'Aufgabe' })).toHaveValue('Betreuung und Lage');
  });

  test('nach Browser-Zurück geht der Fokus zur Zeile der Akte, nicht zum zuletzt Gedrückten', async () => {
    renderSeite();
    await userEvent.click(taste('San-Zug'));
    await userEvent.click(taste('Logistiktrupp'));
    await userEvent.click(taste('Browser zurück'));
    expect(akte('San-Zug')).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(taste('San-Zug')).toHaveFocus();
  });

  test('auch über einen Link außerhalb der Seite geöffnet führt Schließen zur Zeile', async () => {
    renderSeite();
    await userEvent.click(taste('Suche: Logistiktrupp'));
    expect(akte('Logistiktrupp')).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(taste('Logistiktrupp')).toHaveFocus();
  });

  test('gedrückt geöffnet geht er zurück, woher er kam, auch wenn es nicht die Zeile ist', async () => {
    renderSeite();
    await userEvent.click(taste('Fällig: San-Zug'));
    await userEvent.keyboard('{Escape}');
    expect(taste('Fällig: San-Zug')).toHaveFocus();
  });

  test('ohne `key` sagt es die Seite in der Entwicklung sofort', () => {
    const stumm = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const ohneKey = <Akte titel="San-Zug" kopf={null} fuss={null} children={null} />;
    expect(() =>
      renderSeite('/', <Seite titel="Kräfte" form="tafel" inhalt="Tafel" platz={ohneKey} />),
    ).toThrow(/key/);
    stumm.mockRestore();
  });
});

describe('Eingaben einer geschlossenen Akte', () => {
  const name = () => screen.getByRole('textbox', { name: 'Name' });
  const isImBaum = () => document.querySelector('.ll-seite .ll-akte') !== null;

  test('eine Wahl allein zählt als Eingabe und steht beim nächsten Öffnen noch da', async () => {
    renderSeite();
    await userEvent.click(taste('Neu'));
    await userEvent.click(screen.getByRole('radio', { name: 'Nord' }));
    await userEvent.click(taste('Schließen'));
    await userEvent.click(taste('Neu'));
    expect(screen.getByRole('radio', { name: 'Nord' })).toBeChecked();
  });

  test('reines Ansehen hält die Akte nicht, auch eine nur geöffnete Angabe nicht', async () => {
    renderSeite();
    await userEvent.click(taste('San-Zug'));
    await userEvent.click(taste('Aufgabe Betreuung'));
    await userEvent.click(taste('Status frei'));
    await userEvent.click(taste('Schließen'));
    expect(isImBaum()).toBe(false);
  });

  test('hält das Fenster beim Einsatz, bis sie erledigt oder die Seite verlassen ist', async () => {
    const { unmount } = renderSeite();
    await userEvent.click(taste('San-Zug'));
    await userEvent.click(taste('Aufgabe Betreuung'));
    expect(istEingabeOffen()).toBe(false);
    await userEvent.type(screen.getByRole('textbox', { name: 'Aufgabe' }), '!');
    expect(istEingabeOffen()).toBe(true);
    await userEvent.keyboard('{Escape}');
    expect(istEingabeOffen()).toBe(false);
    await userEvent.click(taste('Schließen'));
    await userEvent.click(taste('Neu'));
    await userEvent.click(screen.getByRole('radio', { name: 'Nord' }));
    await userEvent.click(taste('Schließen'));
    expect(istEingabeOffen()).toBe(true);
    unmount();
    expect(istEingabeOffen()).toBe(false);
  });

  test('eine Wahl, die nur die Ansicht umschaltet, hält sie auch nicht', async () => {
    renderSeite();
    await userEvent.click(taste('Neu'));
    await userEvent.click(screen.getByRole('radio', { name: 'groß' }));
    expect(screen.getByRole('radio', { name: 'groß' })).toBeChecked();
    await userEvent.click(taste('Schließen'));
    expect(isImBaum()).toBe(false);
  });

  test('eine übernommene oder abgebrochene Angabe hält sie nicht mehr', async () => {
    renderSeite();
    await userEvent.click(taste('San-Zug'));
    await userEvent.click(taste('Aufgabe Betreuung'));
    await userEvent.type(screen.getByRole('textbox', { name: 'Aufgabe' }), '!{Enter}');
    await userEvent.click(taste('Aufgabe Betreuung'));
    await userEvent.type(screen.getByRole('textbox', { name: 'Aufgabe' }), '!{Escape}');
    await userEvent.click(taste('Schließen'));
    expect(isImBaum()).toBe(false);
  });

  test('wird eine Wahl erst nach dem Schließen abgelehnt, steht der Grund beim nächsten Öffnen da', async () => {
    let lehneAb!: (e: Error) => void;
    const setStatus = () => new Promise<void>((_, nein) => (lehneAb = nein));
    renderSeite('/kraefte', <Kraefte setStatus={setStatus} />);
    await userEvent.click(taste('San-Zug'));
    await userEvent.click(taste('Status frei'));
    // Der Riegel hält den zweiten Klick eines Doppelklicks 400 ms lang ab.
    await waitFor(async () => {
      await userEvent.click(screen.getByRole('radio', { name: 'gebunden' }));
      expect(lehneAb).toBeDefined();
    });
    await userEvent.click(taste('Schließen'));
    await act(async () => lehneAb(new Error('Server nicht erreichbar')));
    await userEvent.click(taste('San-Zug'));
    expect(screen.getByRole('alert')).not.toBeEmptyDOMElement();
  });

  test('Fremdes in der Akte meldet sich selbst', async () => {
    function Fremd() {
      const { begin } = useAkteEntwurf();
      return <input aria-label="Fremd" onChange={begin} />;
    }
    function Probe() {
      const adresse = usePlatzAdresse('/');
      const isOffen = useLocation().search !== '';
      return (
        <Seite
          titel="Kräfte"
          form="tafel"
          inhalt={
            <button type="button" onClick={() => adresse.open('/?neu')}>
              Neu
            </button>
          }
          platz={
            isOffen && (
              <Akte key="neu" titel="Neu" kopf={null} fuss={null}>
                <Fremd />
              </Akte>
            )
          }
          adresse={adresse}
        />
      );
    }
    renderSeite('/', <Probe />);
    await userEvent.click(taste('Neu'));
    await userEvent.type(screen.getByLabelText('Fremd'), 'x');
    await userEvent.click(taste('Schließen'));
    await userEvent.click(taste('Neu'));
    expect(screen.getByLabelText('Fremd')).toHaveValue('x');
  });

  test.each(['Speichern', 'Verwerfen'])('nach „%s“ beginnt „Neu“ leer', async (wie) => {
    renderSeite();
    await userEvent.click(taste('Neu'));
    await userEvent.type(name(), 'San-Zug 2');
    await userEvent.click(taste(wie));
    // Gespeichert ist erst mit der Antwort; der Klick wartet nicht auf sie.
    await waitFor(() => expect(akte('Einheit bilden')).toBeNull());
    expect(adresse()).toBe('/kraefte');
    await waitFor(() => expect(taste('Neu')).toHaveFocus());
    expect(isImBaum()).toBe(false);
    await userEvent.click(taste('Neu'));
    expect(name()).toHaveValue('');
  });

  test('wer beim Speichern schon weiter ist, behält seine Akte; das Gespeicherte ist weg', async () => {
    let fertig!: () => void;
    renderSeite('/kraefte', <Kraefte save={() => new Promise((r) => (fertig = r))} />);
    await userEvent.click(taste('Neu'));
    await userEvent.type(name(), 'San-Zug 2');
    await userEvent.click(taste('Speichern'));
    await userEvent.click(taste('Logistiktrupp'));
    await act(async () => fertig());
    expect(akte('Logistiktrupp')).toHaveFocus();
    expect(adresse()).toBe('/kraefte?einheit=1');
    await userEvent.click(taste('Neu'));
    expect(name()).toHaveValue('');
  });

  test.each(['Speichern', 'Sichern'])(
    '„%s“, vor der Antwort geschlossen: „Neu“ beginnt danach leer',
    async (wie) => {
      let fertig!: () => void;
      renderSeite('/kraefte', <Kraefte save={() => new Promise((r) => (fertig = r))} />);
      await userEvent.click(taste('Neu'));
      await userEvent.type(name(), 'San-Zug 2');
      await userEvent.click(taste(wie));
      await userEvent.click(taste('Schließen'));
      expect(isImBaum()).toBe(true);
      await act(async () => fertig());
      expect(isImBaum()).toBe(false);
      await userEvent.click(taste('Neu'));
      expect(name()).toHaveValue('');
    },
  );

  test('„Speichern und noch eine“ leert, auch mehrmals; Schließen führt zu „Neu“', async () => {
    renderSeite();
    await userEvent.click(taste('Neu'));
    for (const einheit of ['San-Zug 2', 'San-Zug 3']) {
      await userEvent.type(name(), einheit);
      await userEvent.click(screen.getByRole('radio', { name: 'Nord' }));
      await userEvent.click(taste('Speichern und noch eine'));
      await waitFor(() => expect(name()).toHaveValue(''));
      expect(akte('Einheit bilden')).toHaveFocus();
      expect(screen.getByRole('radio', { name: 'Nord' })).not.toBeChecked();
      expect(adresse()).toBe('/kraefte?neu');
    }
    await userEvent.click(taste('Schließen'));
    expect(adresse()).toBe('/kraefte');
    expect(isImBaum()).toBe(false);
    expect(taste('Neu')).toHaveFocus();
  });

  test('„noch eine“ an einer anderen Adresse leert auch, sobald sie gilt', async () => {
    function Probe() {
      const [suche] = useSearchParams();
      const platz = usePlatzAdresse('/kraefte');
      const { open } = platz;
      const nr = suche.get('neu');
      return (
        <Seite
          titel="Kräfte"
          form="tafel"
          inhalt={null}
          platz={
            nr !== null && (
              <EinheitBilden
                key="neu"
                save={() => Promise.resolve()}
                open={open}
                neu={`/kraefte?neu=${Number(nr) + 1}`}
              />
            )
          }
          adresse={platz}
        />
      );
    }
    renderSeite('/kraefte?neu=1', <Probe />);
    await userEvent.type(name(), 'San-Zug 2');
    await userEvent.click(taste('Speichern und noch eine'));
    await waitFor(() => expect(adresse()).toBe('/kraefte?neu=2'));
    expect(name()).toHaveValue('');
    expect(akte('Einheit bilden')).toHaveFocus();
    await userEvent.type(name(), 'San-Zug 3');
    await userEvent.click(taste('Browser zurück'));
    expect(name()).toHaveValue('San-Zug 3');
  });

  test('„Speichern und öffnen“: Wer die Seite verlassen hat, bleibt, wo er ist', async () => {
    let fertig!: () => void;
    renderSeite('/kraefte', <Module save={() => new Promise((ja) => (fertig = ja))} />);
    await userEvent.click(taste('Neu'));
    await userEvent.click(taste('Speichern und öffnen'));
    await userEvent.click(taste('Zum ETB'));
    await act(async () => fertig());
    expect(adresse()).toBe('/etb');
  });

  test('„Speichern und bleiben“ lässt alles stehen, hält die Akte aber nicht mehr', async () => {
    renderSeite();
    await userEvent.click(taste('Neu'));
    await userEvent.type(name(), 'San-Zug 2');
    await userEvent.click(taste('Speichern und bleiben'));
    expect(name()).toHaveValue('San-Zug 2');
    expect(adresse()).toBe('/kraefte?neu');
    await userEvent.click(taste('Schließen'));
    expect(isImBaum()).toBe(false);
  });

  test('außerhalb einer Akte gerufen, sagt es der Haken sofort', () => {
    const stumm = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    function Falsch() {
      useAkteEntwurf();
      return null;
    }
    expect(() => renderSeite('/', <Falsch />)).toThrow(/Akte/);
    stumm.mockRestore();
  });
});

interface ModuleProps extends KraefteProps {
  /** Das ETB zeichnet erst, wenn das da ist. */
  etb?: Promise<void>;
  /** Kräfte bleiben beim Verlassen verborgen im Baum. */
  isVerborgen?: boolean;
}

/** Zwei Seiten im Rahmen. */
function Module({ etb, isVerborgen, ...props }: ModuleProps) {
  const isEtb = useLocation().pathname === '/etb';
  const [isZu, setIsZu] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setIsZu(!isZu)}>
        Kräfte verbergen
      </button>
      {isEtb && <Etb daten={etb} />}
      {(!isEtb || isVerborgen) && (
        <Activity mode={isEtb || isZu ? 'hidden' : 'visible'}>
          <Kraefte {...props} />
        </Activity>
      )}
    </>
  );
}
function Etb({ daten }: { daten?: Promise<void> }) {
  if (daten) use(daten);
  return <h2>Einsatztagebuch</h2>;
}

describe.each([
  ['Speichern', 'schließt'],
  ['Sichern', 'schließt'],
  ['Eintragen und noch eine', 'noch eine'],
  ['Speichern und noch eine', 'noch eine'],
] as const)('Die späte Antwort auf „%s“ (%s)', (wie, danach) => {
  const name = () => screen.getByRole('textbox', { name: 'Name' });
  const isImBaum = () => document.querySelector('.ll-seite .ll-akte') !== null;
  const isNochEine = danach === 'noch eine';

  /** „Neu“ ausgefüllt und gespeichert; `antworten` hält je Speichern die Antwort. */
  async function start(props: ModuleProps = {}, { datenRouter = false, isStreng = false } = {}) {
    const antworten: { ja: () => void; nein: (e: Error) => void }[] = [];
    const save = () => new Promise<void>((ja, nein) => antworten.push({ ja, nein }));
    const seite = (
      <ThemeModeProvider>
        <Rahmen>
          <Module save={save} {...props} />
        </Rahmen>
      </ThemeModeProvider>
    );
    renderMitProviders(isStreng ? <StrictMode>{seite}</StrictMode> : seite, {
      route: '/kraefte',
      datenRouter,
    });
    await userEvent.click(taste('Neu'));
    await userEvent.type(name(), 'San-Zug 2');
    await userEvent.click(taste(wie));
    await waitFor(() => expect(antworten).toHaveLength(1));
    return {
      antworten,
      antwort: (i = 0) => act(async () => antworten[i].ja()),
      fehler: (i = 0) => act(async () => antworten[i].nein(new Error('Server nicht erreichbar'))),
    };
  }
  async function checkNeuLeer() {
    await userEvent.click(taste('Neu'));
    expect(name()).toHaveValue('');
  }

  test.each(['gewöhnlich', 'StrictMode'])('nichts zwischendurch (%s)', async (modus) => {
    const { antwort } = await start({}, { isStreng: modus === 'StrictMode' });
    bilder.length = 0;
    await antwort();
    // Bis sie schließt, steht sie da, wie sie war: Leer blitzte sie auf und nähme den Fokus.
    if (!isNochEine) expect(bilder).not.toContain('');
    if (isNochEine) {
      expect(akte('Einheit bilden')).toHaveFocus();
      expect(name()).toHaveValue('');
      expect(adresse()).toBe('/kraefte?neu');
      await userEvent.click(taste('Schließen'));
    }
    expect(isImBaum()).toBe(false);
    expect(adresse()).toBe('/kraefte');
    expect(taste('Neu')).toHaveFocus();
    await checkNeuLeer();
  });

  test('Akte geschlossen', async () => {
    const { antwort } = await start();
    await userEvent.click(taste('Schließen'));
    expect(isImBaum()).toBe(true);
    await antwort();
    expect(isImBaum()).toBe(false);
    expect(adresse()).toBe('/kraefte');
    await checkNeuLeer();
  });

  test('Akte geschlossen und wieder geöffnet: Es ist noch dieselbe', async () => {
    const { antwort } = await start();
    await userEvent.click(taste('Schließen'));
    await userEvent.click(taste('Neu'));
    expect(name()).toHaveValue('San-Zug 2');
    await antwort();
    if (isNochEine) expect(name()).toHaveValue('');
    else expect(isImBaum()).toBe(false);
  });

  test('andere Akte geöffnet', async () => {
    const { antwort } = await start();
    await userEvent.click(taste('Logistiktrupp'));
    await antwort();
    expect(akte('Logistiktrupp')).toHaveFocus();
    expect(adresse()).toBe('/kraefte?einheit=1');
    await checkNeuLeer();
  });

  test.each([
    ['voll', 'offen', 'faellig'],
    ['voll', undefined, 'offen'],
    ['voll', 'offen', undefined],
    ['ohne Filter', undefined, 'offen'],
    ['Angabe', undefined, 'offen'],
    ['Angabe', 'offen', 'faellig'],
    ['eigene Adresse', undefined, 'offen'],
    ['eigene Adresse', 'offen', 'faellig'],
    ['eigene Adresse', 'offen', undefined],
  ] as const)('Filter gewechselt („Neu“ öffnet %s, %s → %s)', async (art, vorher, jetzt) => {
    const { antworten, antwort } = await start({ neu: art });
    // Der Filter beim Speichern gilt, nicht der beim Öffnen: noch einmal mit ihm.
    if (vorher) {
      await antwort();
      await userEvent.click(taste(`Filter ${vorher}`));
      if (!isNochEine) await userEvent.click(taste('Neu'));
      await userEvent.type(name(), 'San-Zug 3');
      await userEvent.click(taste(wie));
      await waitFor(() => expect(antworten).toHaveLength(2));
    }
    await userEvent.click(taste(jetzt ? `Filter ${jetzt}` : 'Ohne Filter'));
    await antwort(antworten.length - 1);
    const suche = () => new URLSearchParams(adresse()!.split('?')[1]);
    expect(suche().get('frage')).toBe(jetzt ?? null);
    expect(/\bneu\b/.test(adresse()!)).toBe(isNochEine);
    if (!isNochEine) return expect(isImBaum()).toBe(false);
    expect(name()).toHaveValue('');
    expect(akte('Einheit bilden')).toHaveFocus();
    // Und noch eine, mit dem Filter neben der offenen Akte.
    await userEvent.type(name(), 'San-Zug 4');
    await userEvent.click(taste(wie));
    await waitFor(() => expect(antworten).toHaveLength(vorher ? 3 : 2));
    await antwort(antworten.length - 1);
    expect(name()).toHaveValue('');
    expect(suche().get('frage')).toBe(jetzt ?? null);
  });

  test('Seite verlassen: Die Adresse bleibt', async () => {
    const { antwort } = await start();
    await userEvent.click(taste('Zum ETB'));
    await antwort();
    expect(adresse()).toBe('/etb');
    expect(screen.getByRole('heading', { name: 'Einsatztagebuch' })).toBeInTheDocument();
  });

  test('Seite verlassen, die nächste ist noch nicht gezeichnet', async () => {
    let geladen!: () => void;
    const etb = new Promise<void>((r) => (geladen = r));
    const { antwort } = await start({ etb }, { datenRouter: true });
    await userEvent.click(taste('Zum ETB'));
    // Das alte Bild steht noch, der Router ist schon weiter.
    expect(adresse()).toBe('/kraefte?neu');
    await antwort();
    await act(async () => geladen());
    expect(await screen.findByRole('heading', { name: 'Einsatztagebuch' })).toBeInTheDocument();
    expect(adresse()).toBe('/etb');
  });

  test('Seite verborgen, ohne dass die Adresse wechselt', async () => {
    const { antwort } = await start();
    await userEvent.click(taste('Kräfte verbergen'));
    await antwort();
    expect(adresse()).toBe('/kraefte?neu');
    await userEvent.click(taste('Kräfte verbergen'));
    expect(name()).toHaveValue('');
  });

  test('Seite verlassen und in einer `Activity` verborgen', async () => {
    const { antwort } = await start({ isVerborgen: true });
    await userEvent.click(taste('Zum ETB'));
    expect(isImBaum()).toBe(true);
    await antwort();
    expect(adresse()).toBe('/etb');
    await userEvent.click(taste('Browser zurück'));
    expect(name()).toHaveValue('');
  });

  test('Seite verlassen und wieder geöffnet: Nichts springt auf, „Neu“ ist leer', async () => {
    const { antwort } = await start();
    await userEvent.click(taste('Zum ETB'));
    await userEvent.click(taste('Zu den Kräften'));
    await antwort();
    expect(adresse()).toBe('/kraefte');
    expect(isImBaum()).toBe(false);
    await checkNeuLeer();
  });

  test('… und dort schon am Nächsten: Es bleibt stehen', async () => {
    const { antwort } = await start();
    await userEvent.click(taste('Zum ETB'));
    await userEvent.click(taste('Browser zurück'));
    expect(name()).toHaveValue('');
    await userEvent.type(name(), 'San-Zug 3');
    await antwort();
    expect(name()).toHaveValue('San-Zug 3');
    expect(adresse()).toBe('/kraefte?neu');
  });

  test('zweimal schnell gespeichert: Die zweite Antwort lässt das Nächste stehen', async () => {
    const { antworten, antwort } = await start();
    await userEvent.click(taste(wie));
    await waitFor(() => expect(antworten).toHaveLength(2));
    await antwort(0);
    if (!isNochEine) await userEvent.click(taste('Neu'));
    await userEvent.type(name(), 'San-Zug 3');
    await antwort(1);
    expect(name()).toHaveValue('San-Zug 3');
    expect(adresse()).toBe('/kraefte?neu');
    // Auch als Entwurf.
    await userEvent.click(taste('Schließen'));
    await userEvent.click(taste('Neu'));
    expect(name()).toHaveValue('San-Zug 3');
  });

  test('beide Antworten auf einmal sind ein Schritt', async () => {
    const { antworten } = await start({}, { datenRouter: true });
    await userEvent.click(taste(wie));
    await waitFor(() => expect(antworten).toHaveLength(2));
    await act(async () => antworten.forEach(({ ja }) => ja()));
    expect(isImBaum()).toBe(isNochEine);
    expect(adresse()).toBe(isNochEine ? '/kraefte?neu' : '/kraefte');
    if (isNochEine) expect(name()).toHaveValue('');
  });

  test('Speichern schlägt fehl: Der Text bleibt, auch wenn die Akte schon zu ist', async () => {
    const { antworten, fehler, antwort } = await start();
    await fehler(0);
    expect(name()).toHaveValue('San-Zug 2');
    expect(adresse()).toBe('/kraefte?neu');
    await userEvent.click(taste(wie));
    await waitFor(() => expect(antworten).toHaveLength(2));
    await userEvent.click(taste('Schließen'));
    await fehler(1);
    expect(adresse()).toBe('/kraefte');
    await userEvent.click(taste('Neu'));
    expect(name()).toHaveValue('San-Zug 2');
    await userEvent.click(taste(wie));
    await waitFor(() => expect(antworten).toHaveLength(3));
    await antwort(2);
    if (isNochEine) expect(name()).toHaveValue('');
    else expect(isImBaum()).toBe(false);
  });
});

/**
 * Hält jeden Wechsel an, der „Neu“ schlösse: wie `VerlassenRueckfrage` als Fenster aus der Akte
 * heraus oder als Zeile in ihr, dort mit Esc für „Bleiben“.
 */
function Rueckfrage({ isZeile = false }: { isZeile?: boolean }) {
  const isNeu = (suche: string) => new URLSearchParams(suche).has('neu');
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      isNeu(currentLocation.search) && !isNeu(nextLocation.search),
  );
  if (blocker.state !== 'blocked') return null;
  const tasten = (
    <>
      <button type="button" onClick={() => blocker.reset()}>
        Bleiben
      </button>
      <button type="button" onClick={() => blocker.proceed()}>
        Doch gehen
      </button>
    </>
  );
  if (!isZeile) return createPortal(tasten, document.body);
  // Esc gehört der innersten Fläche, sonst schlösse es auch die Akte.
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    blocker.reset();
  };
  return <div onKeyDown={handleKeyDown}>{tasten}</div>;
}

describe.each(['Speichern', 'Sichern'])('Rückfrage beim Verlassen, Antwort auf „%s“', (wie) => {
  const name = () => screen.getByRole('textbox', { name: 'Name' });
  const antworten: { ja: () => void; nein: (e: Error) => void }[] = [];
  const antwort = (i = 0) => act(async () => antworten[i].ja());

  beforeEach(async () => {
    antworten.length = 0;
    const save = () => new Promise<void>((ja, nein) => antworten.push({ ja, nein }));
    renderMitProviders(
      <ThemeModeProvider>
        <Rahmen>
          <Module save={save} zusatz={<Rueckfrage />} />
        </Rahmen>
      </ThemeModeProvider>,
      { route: '/kraefte', datenRouter: 'browser' },
    );
    await userEvent.click(taste('Neu'));
    await userEvent.type(name(), 'San-Zug 2');
    await userEvent.click(taste(wie));
    await waitFor(() => expect(antworten).toHaveLength(1));
  });

  /** Die Antwort will schließen, jemand bleibt. */
  async function stay() {
    await antwort();
    await screen.findByRole('button', { name: 'Bleiben' });
    // Der Browser nimmt den angehaltenen Schritt einen Takt später zurück.
    await waitFor(() => expect(window.location.search).toBe('?neu'));
    await userEvent.click(taste('Bleiben'));
    expect(adresse()).toBe('/kraefte?neu');
    expect(name()).toHaveValue('San-Zug 2');
  }
  async function typeNaechste() {
    await userEvent.clear(name());
    await userEvent.type(name(), 'San-Zug 3');
  }

  test('„Bleiben“, weitergetippt: Ein Filter nimmt es nicht weg', async () => {
    await stay();
    await typeNaechste();
    await userEvent.click(taste('Filter offen'));
    expect(adresse()).toContain('frage=offen');
    expect(name()).toHaveValue('San-Zug 3');
  });

  test('… auch nicht, wenn das nächste Speichern scheitert', async () => {
    await stay();
    await typeNaechste();
    await userEvent.click(taste(wie));
    await waitFor(() => expect(antworten).toHaveLength(2));
    await act(async () => antworten[1].nein(new Error('Server nicht erreichbar')));
    await userEvent.click(taste('Filter offen'));
    expect(name()).toHaveValue('San-Zug 3');
  });

  test('… und eine andere Zeile lässt es als Entwurf', async () => {
    await stay();
    await typeNaechste();
    await userEvent.click(taste('Logistiktrupp'));
    await userEvent.click(taste('Doch gehen'));
    await waitFor(() => expect(adresse()).toBe('/kraefte?einheit=1'));
    await userEvent.click(taste('Neu'));
    expect(name()).toHaveValue('San-Zug 3');
  });

  test('… auch nicht den einer Angabe, die dabei offen stand', async () => {
    await userEvent.click(taste('Ort eintragen'));
    const ort = () => screen.getByRole('textbox', { name: 'Ort' });
    await userEvent.type(ort(), 'Hal');
    await stay();
    await userEvent.type(ort(), 'le 4');
    await userEvent.click(taste('Filter offen'));
    expect(adresse()).toContain('frage=offen');
    expect(ort()).toHaveValue('Halle 4');
    await userEvent.click(taste('Schließen'));
    await userEvent.click(await screen.findByRole('button', { name: 'Doch gehen' }));
    await waitFor(() => expect(akte('Einheit bilden')).toBeNull());
    await userEvent.click(taste('Neu'));
    expect(ort()).toHaveValue('Halle 4');
  });

  test('„Bleiben“ ohne neue Eingabe: Das Gespeicherte kommt nicht wieder', async () => {
    await stay();
    await userEvent.click(taste('Logistiktrupp'));
    await userEvent.click(taste('Doch gehen'));
    await waitFor(() => expect(adresse()).toBe('/kraefte?einheit=1'));
    await userEvent.click(taste('Neu'));
    expect(name()).toHaveValue('');
  });

  test('„Doch gehen“ schließt, „Neu“ ist leer', async () => {
    await antwort();
    await userEvent.click(await screen.findByRole('button', { name: 'Doch gehen' }));
    await waitFor(() => expect(akte('Einheit bilden')).toBeNull());
    await userEvent.click(taste('Neu'));
    expect(name()).toHaveValue('');
  });

  test('kommt die Antwort in die offene Rückfrage, führt „Doch gehen“ zum gewählten Ziel', async () => {
    await userEvent.click(taste('Zum ETB'));
    await antwort();
    expect(adresse()).toBe('/kraefte?neu');
    await userEvent.click(taste('Doch gehen'));
    await waitFor(() => expect(adresse()).toBe('/etb'));
  });
});

describe.each(['Speichern', 'Sichern'])(
  'Zwischen der Antwort auf „%s“ und dem neuen Bild',
  (wie) => {
    const name = () => screen.getByRole('textbox', { name: 'Name' });
    const antworten: (() => void)[] = [];

    /** Nach `akten` anderen „Neu“ ausgefüllt und gespeichert, mit dem Verlauf des Browsers. */
    async function start({ zusatz, akten = 0 }: { zusatz?: React.ReactNode; akten?: number } = {}) {
      antworten.length = 0;
      const save = () => new Promise<void>((ja) => antworten.push(ja));
      renderMitProviders(
        <ThemeModeProvider>
          <Rahmen>
            <Module save={save} zusatz={zusatz} />
          </Rahmen>
        </ThemeModeProvider>,
        { route: '/kraefte', datenRouter: 'browser' },
      );
      for (let i = 0; i < akten; i++) {
        await act(async () => void fireEvent.click(taste(EINHEITEN[i % 2])));
        expect(akte(EINHEITEN[i % 2])).toBeInTheDocument();
      }
      await userEvent.click(taste('Neu'));
      await userEvent.type(name(), 'San-Zug 2');
      await userEvent.click(taste(wie));
      await waitFor(() => expect(antworten).toHaveLength(1));
    }
    /** Der Rückschritt ist bestellt, der Browser geht ihn erst einen Takt später. Der dauert hier. */
    async function answer() {
      const go = vi.spyOn(window.history, 'go').mockImplementation(() => undefined);
      await act(async () => antworten[0]());
      expect(go).toHaveBeenCalledOnce();
      go.mockRestore();
      expect(adresse()).toBe('/kraefte?neu');
    }

    test('nimmt die Akte nichts mehr an: kein Zeichen, keinen Druck, kein zweites Senden', async () => {
      await start();
      await answer();
      fireEvent.change(name(), { target: { value: 'San-Zug 2x' } });
      expect(name()).toHaveValue('San-Zug 2');
      fireEvent.click(screen.getByRole('radio', { name: 'Nord' }));
      fireEvent.click(taste(wie));
      await act(async () => window.history.go(-1));
      await waitFor(() => expect(akte('Einheit bilden')).toBeNull());
      expect(antworten).toHaveLength(1);
      await userEvent.click(taste('Neu'));
      expect(name()).toHaveValue('');
      expect(screen.getByRole('radio', { name: 'Nord' })).not.toBeChecked();
    });

    test('schickt Enter ein Formular in der Akte nicht ab und lädt die Seite nicht neu', async () => {
      const submit = vi.fn();
      await start({
        zusatz: (
          <form onSubmit={submit}>
            <Feld name="Zusatz" wert="" onWert={() => undefined} onUebernehmen={() => undefined} />
          </form>
        ),
      });
      await answer();
      const ereignisse: Event[] = [];
      const listener = (e: Event) => ereignisse.push(e);
      window.addEventListener('submit', listener, true);
      screen.getByRole('textbox', { name: 'Zusatz' }).focus();
      await userEvent.keyboard('{Enter}');
      window.removeEventListener('submit', listener, true);
      expect(submit).not.toHaveBeenCalled();
      expect(ereignisse.map((e) => e.defaultPrevented)).toEqual([true]);
    });

    describe('fragt eine Zeile in der Akte nach', () => {
      beforeEach(async () => {
        await start({ zusatz: <Rueckfrage isZeile /> });
        await act(async () => antworten[0]());
        await screen.findByRole('button', { name: 'Bleiben' });
        // Der Browser nimmt den angehaltenen Schritt einen Takt später zurück.
        await waitFor(() => expect(window.location.search).toBe('?neu'));
      });

      test('nimmt die Akte kein Zeichen an, „Bleiben“ geht, danach auch das Tippen', async () => {
        fireEvent.change(name(), { target: { value: 'San-Zug 2x' } });
        expect(name()).toHaveValue('San-Zug 2');
        await userEvent.click(taste('Bleiben'));
        expect(screen.queryByRole('button', { name: 'Bleiben' })).toBeNull();
        await userEvent.type(name(), 'x');
        expect(name()).toHaveValue('San-Zug 2x');
      });

      test('eine Taste kommt bei ihr an: Esc bleibt', async () => {
        taste('Bleiben').focus();
        await userEvent.keyboard('{Escape}');
        expect(screen.queryByRole('button', { name: 'Bleiben' })).toBeNull();
        expect(adresse()).toBe('/kraefte?neu');
      });

      test('„Doch gehen“ geht, und bis dahin sendet kein Druck noch einmal', async () => {
        const go = vi.spyOn(window.history, 'go').mockImplementation(() => undefined);
        fireEvent.click(taste('Doch gehen'));
        await waitFor(() => expect(go).toHaveBeenCalledOnce());
        go.mockRestore();
        await act(async () => void fireEvent.click(taste(wie)));
        expect(antworten).toHaveLength(1);
        await act(async () => window.history.go(-1));
        await waitFor(() => expect(akte('Einheit bilden')).toBeNull());
        expect(adresse()).toBe('/kraefte');
      });
    });

    test('schließt sie auch nach 55 Akten; so weit zurück reicht kein Verlauf', async () => {
      const go = window.history.go.bind(window.history);
      // jsdom behält jeden Eintrag, ein Browser nur 50; weiter zurück tut er nichts.
      const spy = vi
        .spyOn(window.history, 'go')
        .mockImplementation((schritte = 0) => void (Math.abs(schritte) < 50 && go(schritte)));
      await start({ akten: 55 });
      await act(async () => antworten[0]());
      await waitFor(() => expect(akte('Einheit bilden')).toBeNull());
      spy.mockRestore();
      expect(adresse()).toBe('/kraefte');
      await userEvent.click(taste('Neu'));
      await userEvent.type(name(), 'San-Zug 3');
      expect(name()).toHaveValue('San-Zug 3');
    });
  },
);

describe('Platz an Stelle des Inhalts', () => {
  beforeEach(() => document.head.append(schmal));

  test('nach „Speichern und noch eine“ führt „zurück“ zu „Neu“', async () => {
    renderSeite();
    await userEvent.click(taste('Neu'));
    await userEvent.click(taste('Speichern und noch eine'));
    await waitFor(() => expect(akte('Einheit bilden')).toHaveFocus());
    await userEvent.click(taste('zurück'));
    expect(taste('Neu')).toHaveFocus();
  });

  test('der Inhalt bleibt mit seinen Eingaben im Baum, ist aber weg', async () => {
    renderSeite();
    await userEvent.type(screen.getByRole('textbox', { name: 'Suche' }), 'San');
    await userEvent.click(taste('San-Zug'));
    expect(akte('San-Zug')).toHaveFocus();
    expect(inhalt()).toHaveAttribute('inert');
    expect(screen.queryByRole('textbox', { name: 'Suche' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Schließen' })).toBeNull();
    await userEvent.click(taste('zurück'));
    expect(inhalt()).not.toHaveAttribute('inert');
    expect(screen.getByRole('textbox', { name: 'Suche' })).toHaveValue('San');
    expect(taste('San-Zug')).toHaveFocus();
  });

  describe('nach dem Schließen steht die Zeile, wo sie stand', () => {
    /** Wo die Zeile im Dokument liegt; jsdom ordnet nichts an. */
    let lage: number;
    let rollstand: number;
    beforeEach(() => {
      lage = 1000;
      rollstand = 700;
      vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => rollstand);
      vi.spyOn(window, 'scrollTo').mockImplementation(((_x: number, y: number) => {
        rollstand = y;
      }) as typeof window.scrollTo);
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: Element,
      ) {
        return this.id === 'zeile-0' && lage > 0
          ? new DOMRect(0, lage - rollstand, 300, 48)
          : new DOMRect();
      });
    });
    afterEach(() => vi.restoreAllMocks());

    test.each([
      ['mit „zurück“', 'zurück'],
      ['mit Browser-Zurück', 'Browser zurück'],
    ])('%s, auch wenn über ihr inzwischen etwas dazukam', async (_, weg) => {
      renderSeite();
      await userEvent.click(taste('San-Zug'));
      await waitFor(() => expect(akte('San-Zug')).toHaveFocus());
      lage = 1240;
      rollstand = 0; // unter der Akte rollt das Fenster weiter
      fireEvent.click(taste(weg)); // Browser-Zurück nimmt keinen Fokus
      await waitFor(() => expect(akte('San-Zug')).toBeNull());
      expect(rollstand).toBe(940);
      expect(taste('San-Zug')).toHaveFocus();
    });

    test('war sie nicht im Bild oder ist sie weg, gilt der alte Rollstand', async () => {
      renderSeite();
      lage = 5000;
      await userEvent.click(taste('San-Zug'));
      await waitFor(() => expect(akte('San-Zug')).toHaveFocus());
      lage = 5240;
      rollstand = 0;
      await userEvent.click(taste('zurück'));
      expect(rollstand).toBe(700);

      lage = 1000;
      await userEvent.click(taste('San-Zug'));
      await waitFor(() => expect(akte('San-Zug')).toHaveFocus());
      lage = 0;
      rollstand = 0;
      await userEvent.click(taste('zurück'));
      expect(rollstand).toBe(700);
    });
  });

  test('wird es erst später schmal, geht der Fokus aus dem Inhalt in die Akte', async () => {
    schmal.remove();
    const beobachter: (() => void)[] = [];
    const echt = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class {
      constructor(melde: () => void) {
        beobachter.push(melde);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    try {
      renderSeite();
      await userEvent.click(taste('San-Zug'));
      await userEvent.click(screen.getByRole('textbox', { name: 'Suche' }));
      document.head.append(schmal);
      act(() => beobachter.forEach((melde) => melde()));
      expect(akte('San-Zug')).toHaveFocus();
      expect(taste('zurück')).toBeInTheDocument();
    } finally {
      globalThis.ResizeObserver = echt;
    }
  });
});

describe('Alarme im Platz', () => {
  test('verdrängen die Akte und geben sie mit ihren Eingaben zurück', async () => {
    renderSeite();
    await userEvent.click(taste('San-Zug'));
    await userEvent.click(taste('Aufgabe Betreuung'));
    await userEvent.type(screen.getByRole('textbox', { name: 'Aufgabe' }), '!');
    await userEvent.click(taste('Alarme 2'));
    expect(alarme()).toHaveFocus();
    expect(screen.getByLabelText('Aufgabe').closest('[inert]')).not.toBeNull();
    expect(document.querySelectorAll('[data-vorn]')).toHaveLength(1);
    expect(adresse()).toBe('/kraefte?einheit=0');
    await userEvent.keyboard('{Escape}');
    expect(alarme()).toBeNull();
    expect(taste('Alarme 2')).toHaveFocus();
    expect(screen.getByRole('textbox', { name: 'Aufgabe' })).toHaveValue('Betreuung!');
    expect(screen.getByLabelText('Aufgabe').closest('[inert]')).toBeNull();
  });

  test('sind kein Schritt im Verlauf: Zurück danach schließt die Akte', async () => {
    renderSeite();
    await userEvent.click(taste('San-Zug'));
    await userEvent.click(taste('Alarme 2'));
    await userEvent.keyboard('{Escape}');
    await userEvent.click(taste('Browser zurück'));
    expect(adresse()).toBe('/kraefte');
    expect(akte('San-Zug')).toBeNull();
    expect(alarme()).toBeNull();
  });

  test('wer daneben eine Akte öffnet, sieht sie: Die Alarme weichen', async () => {
    renderSeite();
    await userEvent.click(taste('Alarme 2'));
    await userEvent.click(taste('Logistiktrupp'));
    expect(alarme()).toBeNull();
    expect(akte('Logistiktrupp')).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(taste('Logistiktrupp')).toHaveFocus();
  });

  test('daneben bleibt der Inhalt bedienbar, und Tab hinaus schließt sie nicht', async () => {
    renderSeite();
    await userEvent.click(taste('Alarme 2'));
    await userEvent.type(screen.getByRole('textbox', { name: 'Suche' }), 'Log');
    await userEvent.click(taste('Gesehen'));
    await userEvent.tab();
    expect(taste('Bereiche')).toHaveFocus();
    expect(alarme()).toBeInTheDocument();
  });

  test('an Stelle des Inhalts führt auch dort „zurück“ zu ihm', async () => {
    document.head.append(schmal);
    renderSeite();
    await userEvent.click(taste('Alarme 2'));
    expect(inhalt()).toHaveAttribute('inert');
    await userEvent.click(within(alarme()!).getByRole('button', { name: 'zurück' }));
    expect(inhalt()).not.toHaveAttribute('inert');
    expect(taste('Alarme 2')).toHaveFocus();
  });

  test('auf einer alten Seite liegen sie über dem Inhalt, dieser bleibt in Ruhe', async () => {
    renderSeite('/', <input aria-label="Alt" />);
    await userEvent.click(taste('Alarme 2'));
    expect(alarme()).toHaveFocus();
    expect(alarme()!.closest('.ll')).toHaveAttribute('data-licht', 'tag');
    expect(screen.getByRole('textbox', { name: 'Alt' }).closest('.ll')).toBeNull();
    await userEvent.keyboard('{Escape}');
    expect(alarme()).toBeNull();
    expect(taste('Alarme 2')).toHaveFocus();
  });

  test('dort verdeckten sie, was Tab erreicht, und schließen beim Verlassen', async () => {
    renderSeite('/', <input aria-label="Alt" />);
    await userEvent.click(taste('Alarme 2'));
    await userEvent.click(taste('Gesehen'));
    await userEvent.tab();
    expect(taste('Bereiche')).toHaveFocus();
    expect(alarme()).toBeNull();
  });
});

describe('Alarme vor der Akte', () => {
  test('kommt die Akte erst mit den Daten, bleiben sie, und der Fokus in ihnen', async () => {
    let geladen!: () => void;
    const daten = new Promise<void>((r) => (geladen = r));
    renderSeite('/kraefte?einheit=1', <Kraefte daten={daten} />);
    await userEvent.click(taste('Alarme 2'));
    await act(async () => geladen());
    expect(alarme()).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(taste('Alarme 2')).toHaveFocus();
    // Die Akte hat niemand gedrückt: Ihr Schließen führt zur Zeile, nicht zu den Alarmen.
    await userEvent.click(taste('Schließen'));
    expect(taste('Logistiktrupp')).toHaveFocus();
  });

  test('ein Druck auf die Zeile der verdeckten Akte holt sie nach vorn', async () => {
    renderSeite();
    await userEvent.click(taste('Logistiktrupp'));
    await userEvent.click(taste('Alarme 2'));
    await userEvent.click(taste('Logistiktrupp'));
    expect(alarme()).toBeNull();
    expect(akte('Logistiktrupp')).toHaveFocus();
    expect(adresse()).toBe('/kraefte?einheit=1');
  });

  test('ein Alarm öffnet die Akte derselben Seite: Die Alarme gehen, die Filter bleiben', async () => {
    renderSeite('/kraefte?frage=offen', <Kraefte />, '/kraefte?einheit=1');
    await userEvent.click(taste('Alarme 2'));
    await userEvent.click(taste('Öffnen /kraefte?einheit=1'));
    expect(alarme()).toBeNull();
    expect(akte('Logistiktrupp')).toHaveFocus();
    expect(adresse()).toBe('/kraefte?frage=offen&einheit=1');
    await userEvent.keyboard('{Escape}');
    expect(adresse()).toBe('/kraefte?frage=offen');
    expect(taste('Logistiktrupp')).toHaveFocus();
  });

  test('ein Alarm einer anderen Seite geht deren gewöhnlichen Weg', async () => {
    renderSeite('/kraefte', <Kraefte />, '/material');
    await userEvent.click(taste('Alarme 2'));
    await userEvent.click(taste('Öffnen /material'));
    expect(adresse()).toBe('/material');
  });

  test.each([
    ['Speichern', '/kraefte', null],
    ['Speichern und öffnen', '/kraefte?einheit=1', 'Logistiktrupp'],
    ['Speichern und noch eine', '/kraefte?neu', 'Einheit bilden'],
  ])('„%s“: Kommt die Antwort hinter den Alarmen, bleiben sie samt Fokus', async (...fall) => {
    const [wie, ziel, danach] = fall;
    let fertig!: () => void;
    renderSeite('/kraefte', <Kraefte save={() => new Promise((r) => (fertig = r))} />);
    await userEvent.click(taste('Neu'));
    await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), 'San-Zug 2');
    await userEvent.click(taste(wie));
    await userEvent.click(taste('Alarme 2'));
    // Ohne Druck: Zuletzt gedrückt bleibt „Alarme“, und dorthin soll die Akte nicht führen.
    act(() => taste('Gesehen').focus());
    await act(async () => fertig());
    expect(adresse()).toBe(ziel);
    expect(taste('Gesehen')).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(alarme()).toBeNull();
    expect(taste('Alarme 2')).toHaveFocus();
    if (danach === null) {
      expect(document.querySelector('.ll-seite .ll-akte')).toBeNull();
      return;
    }
    expect(akte(danach)).toBeInTheDocument();
    if (danach === 'Einheit bilden')
      expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('');
    // Niemand hat sie aufgedrückt: Schließen führt zu ihrer Zeile, sonst zu „Neu“.
    await userEvent.click(taste('Schließen'));
    expect(taste(danach === 'Logistiktrupp' ? danach : 'Neu')).toHaveFocus();
  });

  test('zusammen: Eingabe, Alarme davor, andere Akte, Schließen, Speichern', async () => {
    renderSeite();
    const name = () => screen.getByRole('textbox', { name: 'Name' });
    await userEvent.click(taste('Neu'));
    await userEvent.type(name(), 'San-Zug 2');
    await userEvent.click(taste('Alarme 2'));
    await userEvent.click(taste('Logistiktrupp'));
    expect(alarme()).toBeNull();
    expect(akte('Logistiktrupp')).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(adresse()).toBe('/kraefte');
    expect(taste('Logistiktrupp')).toHaveFocus();
    await userEvent.click(taste('Alarme 2'));
    await userEvent.click(taste('Neu'));
    expect(akte('Einheit bilden')).toHaveFocus();
    expect(name()).toHaveValue('San-Zug 2');
    await userEvent.click(taste('Speichern'));
    await waitFor(() => expect(adresse()).toBe('/kraefte'));
    await waitFor(() => expect(taste('Neu')).toHaveFocus());
    await userEvent.click(taste('Neu'));
    expect(name()).toHaveValue('');
  });
});

describe('Anmeldung am Rahmen', () => {
  test('meldet Titel und Wurzel schon mit dem Gerippe an, ohne helles Zwischenbild', async () => {
    localStorage.setItem('lifeline-hub.theme', 'dark');
    localStorage.setItem('lifeline-hub.nacht', '1');
    let fertig: () => void;
    const daten = new Promise<void>((r) => (fertig = r));
    const alt: boolean[] = [];
    function Kopf() {
      alt.push(useIsAlteSeite());
      return <h2>{useAngemeldeteSeite()?.titel}</h2>;
    }
    function Geladen() {
      use(daten);
      return <Seite titel="Kräfte" form="tafel" inhalt="Tafel" />;
    }
    await act(async () => {
      renderSeite(
        '/',
        <>
          <Kopf />
          <Suspense fallback={<Seite titel="Kräfte" form="tafel" inhalt="lädt" />}>
            <Geladen />
          </Suspense>
        </>,
      );
    });
    expect(screen.getByText('lädt')).toBeInTheDocument();
    expect(screen.getByRole('heading')).toHaveTextContent('Kräfte');
    expect(inhalt().closest('.ll')).toHaveAttribute('data-licht', 'nacht');
    alt.length = 0;
    await act(async () => fertig());
    expect(await screen.findByText('Tafel')).toBeInTheDocument();
    expect(screen.getByRole('heading')).toHaveTextContent('Kräfte');
    expect(alt).not.toContain(true);
    expect(inhalt().closest('.ll')).toHaveAttribute('data-licht', 'nacht');
  });
});
