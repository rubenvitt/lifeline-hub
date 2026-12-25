import { Suspense, use, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation, useNavigate } from 'react-router';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { usePlatzAdresse } from '../../routing/platzAdresse';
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

/** Eine Erfassung im Platz: Was sie schickt, erledigt `save`. */
function EinheitBilden({ save, open }: { save: () => Promise<void>; open: (p: string) => void }) {
  const [name, setName] = useState('');
  const [abschnitt, setAbschnitt] = useState<string | null>(null);
  const [zeichnung, setZeichnung] = useState('klein');
  const { verwerfen } = useAkteEntwurf();
  const speichern = useMutation({ mutationFn: save, onSuccess: () => verwerfen() });
  const ohneHaken = useMutation({ mutationFn: save });
  const saveUnd = (weiter: () => void) => async () => {
    await ohneHaken.mutateAsync();
    verwerfen(weiter);
  };
  return (
    <Akte
      titel="Einheit bilden"
      kopf={null}
      fuss={
        <>
          <Taste onClick={() => speichern.mutate()}>Speichern</Taste>
          <Taste onClick={() => void ohneHaken.mutateAsync().then(() => verwerfen())}>
            Sichern
          </Taste>
          <Taste onClick={() => void saveUnd(() => open('/kraefte?neu'))()}>
            Speichern und noch eine
          </Taste>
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
    </Akte>
  );
}

interface KraefteProps {
  save?: () => Promise<void>;
  setStatus?: () => Promise<void>;
  /** Solange die Einheiten laden, gibt es noch keine Akte. */
  daten?: Promise<void>;
  grund?: string;
}

function Kraefte({
  save = () => Promise.resolve(),
  setStatus = () => Promise.resolve(),
  daten,
  grund = '/kraefte',
}: KraefteProps) {
  const { search } = useLocation();
  const platz = usePlatzAdresse(grund);
  const { open } = platz;
  const [isGeladen, setIsGeladen] = useState(!daten);
  void daten?.then(() => setIsGeladen(true));
  const nummer = isGeladen ? new URLSearchParams(search).get('einheit') : null;
  const name = nummer === null ? undefined : EINHEITEN[Number(nummer)];
  return (
    <Seite
      titel="Kräfte"
      form="tafel"
      zeile={name && `zeile-${nummer}`}
      inhalt={
        <>
          <input aria-label="Suche" />
          <button type="button" onClick={() => open('/kraefte?neu')}>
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
        search === '?neu' ? (
          <EinheitBilden key="neu" save={save} open={open} />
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
    expect(akte('Einheit bilden')).toBeNull();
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
      expect(akte('Einheit bilden')).toHaveFocus();
      expect(name()).toHaveValue('');
      expect(screen.getByRole('radio', { name: 'Nord' })).not.toBeChecked();
      expect(adresse()).toBe('/kraefte?neu');
    }
    await userEvent.click(taste('Schließen'));
    expect(adresse()).toBe('/kraefte');
    expect(isImBaum()).toBe(false);
    expect(taste('Neu')).toHaveFocus();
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

describe('Platz an Stelle des Inhalts', () => {
  beforeEach(() => document.head.append(schmal));

  test('nach „Speichern und noch eine“ führt „zurück“ zu „Neu“', async () => {
    renderSeite();
    await userEvent.click(taste('Neu'));
    await userEvent.click(taste('Speichern und noch eine'));
    expect(akte('Einheit bilden')).toHaveFocus();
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
    const grund = '/kraefte?frage=offen';
    renderSeite(grund, <Kraefte grund={grund} />, '/kraefte?einheit=1');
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
    expect(adresse()).toBe('/kraefte');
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
