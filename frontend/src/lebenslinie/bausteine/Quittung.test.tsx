import { Fragment, useRef } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { meldeServerErreichbar, verbindungZuruecksetzenFuerTests } from '../../offline/verbindung';
import {
  QuittungPlatz,
  QuittungProvider,
  useDismissQuittung,
  useEndQuittung,
  useHoldQuittung,
  useQuittung,
} from './Quittung';

type Angaben = Parameters<ReturnType<typeof useQuittung>>[0];

function Ausloeser({ name, quittung }: { name: string; quittung: Angaben }) {
  const melde = useQuittung();
  return (
    <button type="button" onClick={() => melde(quittung)}>
      {name}
    </button>
  );
}

function Weiter() {
  const dismiss = useDismissQuittung();
  return (
    <button type="button" onClick={() => dismiss?.()}>
      weiterschreiben
    </button>
  );
}

function NaechsteAkte() {
  const end = useEndQuittung();
  return (
    <button type="button" onClick={end}>
      nächste Akte
    </button>
  );
}

/** Ein eigener Schritt an der Sache „a“ und einer an „b“. */
function Schritte() {
  const hold = useHoldQuittung();
  const enden = useRef(new Map<string, () => void>());
  return ['a', 'b'].map((sache) => (
    <Fragment key={sache}>
      <button type="button" onClick={() => enden.current.set(sache, hold(sache))}>
        {sache} beginnt
      </button>
      <button type="button" onClick={() => enden.current.get(sache)?.()}>
        {sache} endet
      </button>
    </Fragment>
  ));
}

function zeige(erste: Angaben, zweite: Angaben = { text: 'zweite' }) {
  render(
    <QuittungProvider>
      <Ausloeser name="eins" quittung={erste} />
      <Ausloeser name="zwei" quittung={zweite} />
      <Weiter />
      <NaechsteAkte />
      <Schritte />
      <div className="ll-rahmen-unten">
        <QuittungPlatz />
      </div>
    </QuittungProvider>,
  );
}

const druecke = async (name: string) => {
  await act(async () => fireEvent.click(screen.getByRole('button', { name })));
};
const warte = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const status = () => screen.getByRole('status');

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  verbindungZuruecksetzenFuerTests();
});

describe('Quittung', () => {
  test('verschwindet nach 10 s, eine zweite ersetzt die erste', async () => {
    zeige({ text: 'Status 4 gesetzt' });
    expect(status()).toBeEmptyDOMElement();
    await druecke('eins');
    expect(status()).toHaveTextContent('Status 4 gesetzt');
    await warte(9_000);
    await druecke('zwei');
    expect(status()).toHaveTextContent(/^zweite$/);
    await warte(9_999);
    expect(status()).toHaveTextContent('zweite');
    await warte(1);
    expect(status()).toBeEmptyDOMElement();
  });

  test('eine Ergänzung gilt nur der Quittung, die noch dasteht', async () => {
    const ergaenzt = { text: 'Nr. 5 eingetragen, außerhalb', statt: 'Nr. 5 eingetragen' };
    zeige({ text: 'Nr. 5 eingetragen' }, ergaenzt);
    await druecke('zwei');
    expect(status()).toBeEmptyDOMElement();
    await druecke('eins');
    await druecke('zwei');
    expect(status()).toHaveTextContent('Nr. 5 eingetragen, außerhalb');
    await druecke('weiterschreiben');
    await druecke('zwei');
    expect(status()).toBeEmptyDOMElement();
  });

  test('ohne Rückweg gibt es kein Zurücknehmen', async () => {
    zeige({ text: 'Einheit gebildet' });
    await druecke('eins');
    expect(screen.queryByRole('button', { name: 'Zurücknehmen' })).toBeNull();
  });

  test('Zurücknehmen sagt, dass es gelungen ist, und gibt den Fokus zurück', async () => {
    const zuruecknehmen = vi.fn(() => Promise.resolve());
    zeige({ text: 'Status 4 gesetzt', zuruecknehmen });
    act(() => screen.getByRole('button', { name: 'eins' }).focus());
    await druecke('eins');
    act(() => screen.getByRole('button', { name: 'Zurücknehmen' }).focus());
    await druecke('Zurücknehmen');
    expect(zuruecknehmen).toHaveBeenCalledTimes(1);
    expect(status()).toHaveTextContent('Zurückgenommen: Status 4 gesetzt');
    expect(screen.queryByRole('button', { name: 'Zurücknehmen' })).toBeNull();
    expect(screen.getByRole('button', { name: 'eins' })).toHaveFocus();
    await warte(10_000);
    expect(status()).toBeEmptyDOMElement();
  });

  test('Zurücknehmen scheitert: Grund steht am Platz der Quittung', async () => {
    zeige({
      text: 'Status 4 gesetzt',
      zuruecknehmen: () => Promise.reject(new Error('intern')),
    });
    await druecke('eins');
    await druecke('Zurücknehmen');
    expect(status()).toHaveTextContent('Status 4 gesetzt');
    const grund = screen.getByRole('alert');
    expect(grund).toHaveTextContent('Nicht zurückgenommen: Aktion fehlgeschlagen');
    // Er bleibt bis zum nächsten Versuch oder bis jemand schließt.
    await warte(60_000);
    expect(grund).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zurücknehmen' })).toBeInTheDocument();
    await druecke('Schließen');
    expect(status()).toBeEmptyDOMElement();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('solange das Zurücknehmen läuft, bleibt die Quittung stehen', async () => {
    let fertig = () => {};
    zeige({ text: 'Status 4 gesetzt', zuruecknehmen: () => new Promise((ok) => (fertig = ok)) });
    await druecke('eins');
    await druecke('Zurücknehmen');
    await warte(30_000);
    expect(status()).toHaveTextContent('Status 4 gesetzt');
    await act(async () => fertig());
    expect(status()).toHaveTextContent('Zurückgenommen');
  });

  test('läuft an derselben Sache ein Schritt, ist Zurücknehmen so lange gesperrt, mit Grund', async () => {
    const zuruecknehmen = vi.fn(() => Promise.resolve());
    zeige({ text: 'San-Zug → Nord', sache: 'a', zuruecknehmen });
    await druecke('eins');
    await druecke('b beginnt');
    const taste = screen.getByRole('button', { name: 'Zurücknehmen' });
    expect(taste).not.toHaveAttribute('aria-disabled');
    await warte(6_000);
    await druecke('a beginnt');
    await druecke('b endet');
    await druecke('Zurücknehmen');
    expect(zuruecknehmen).not.toHaveBeenCalled();
    expect(taste).toHaveAccessibleDescription('Wird gespeichert');
    await druecke('a endet');
    expect(taste).not.toHaveAttribute('aria-disabled');
    // Ihre zehn Sekunden zählen dabei weiter.
    await warte(3_999);
    expect(status()).toHaveTextContent('San-Zug → Nord');
    await warte(1);
    expect(status()).toBeEmptyDOMElement();
  });

  test('ein spätes Gelingen überschreibt keine neuere Quittung, ein Scheitern schon', async () => {
    let fertig = () => {};
    let scheitern = () => {};
    const zuruecknehmen = () =>
      new Promise<void>((ok, nein) => {
        fertig = ok;
        scheitern = () => nein(new Error('intern'));
      });
    zeige({ text: 'erste', zuruecknehmen });
    await druecke('eins');
    await druecke('Zurücknehmen');
    await druecke('zwei');
    await act(async () => fertig());
    expect(status()).toHaveTextContent(/^zweite$/);

    await druecke('eins');
    await druecke('Zurücknehmen');
    await druecke('zwei');
    await act(async () => scheitern());
    expect(status()).toHaveTextContent('erste');
    expect(screen.getByRole('alert')).toHaveTextContent('Nicht zurückgenommen');
  });

  test('Weiterschreiben schiebt sie weg, ein gescheitertes Zurücknehmen nicht', async () => {
    zeige({ text: 'erste' }, { text: 'zweite', zuruecknehmen: () => Promise.reject(new Error()) });
    await druecke('eins');
    await druecke('weiterschreiben');
    expect(status()).toBeEmptyDOMElement();
    await druecke('zwei');
    await druecke('Zurücknehmen');
    await druecke('weiterschreiben');
    expect(status()).toHaveTextContent('zweite');
  });

  describe('Die nächste Akte', () => {
    /** Oberkante der Quittung; der untere Rand beginnt bei 700. */
    const stelleLage = (oben: number) =>
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: Element,
      ) {
        return { top: this.classList.contains('ll-quittung') ? oben : 700 } as DOMRect;
      });
    const zuruecknehmen = () => Promise.resolve();

    test('beendet eine Quittung ohne Rückweg überall', async () => {
      stelleLage(720);
      zeige({ text: 'Rückmeldung eingetragen' });
      await druecke('eins');
      await druecke('nächste Akte');
      expect(status()).toBeEmptyDOMElement();
    });

    test('lässt den Rückweg stehen, wo er nichts verdeckt', async () => {
      stelleLage(720);
      zeige({ text: 'Status 4 gesetzt', zuruecknehmen });
      await druecke('eins');
      await druecke('nächste Akte');
      expect(status()).toHaveTextContent('Status 4 gesetzt');
    });

    test('weiß, ob sie auf der Seite liegt: Vor der Taste einer Akte wird sie dort nur angesagt', async () => {
      const lage = stelleLage(650);
      zeige({ text: 'Rückmeldung eingetragen' });
      await druecke('eins');
      const quittung = document.querySelector('.ll-quittung');
      expect(quittung).toHaveAttribute('data-auf-seite');
      expect(status()).toHaveTextContent('Rückmeldung eingetragen');
      lage.mockRestore();
      stelleLage(720);
      await druecke('zwei');
      expect(quittung).not.toHaveAttribute('data-auf-seite');
    });

    test('beendet auch ihn, wo sie auf der Seite läge', async () => {
      stelleLage(650);
      zeige({ text: 'Status 4 gesetzt', zuruecknehmen });
      await druecke('eins');
      await druecke('nächste Akte');
      expect(status()).toBeEmptyDOMElement();
    });

    test('lässt ein gescheitertes Zurücknehmen stehen', async () => {
      stelleLage(650);
      zeige({ text: 'Status 4 gesetzt', zuruecknehmen: () => Promise.reject(new Error()) });
      await druecke('eins');
      await druecke('Zurücknehmen');
      await druecke('nächste Akte');
      expect(screen.getByRole('alert')).toBeInTheDocument();
    });
  });

  describe('gibt den Fokus nur zurück, wenn er mit ihr verschwindet', () => {
    const knopf = (name: string) => screen.getByRole('button', { name });
    const focusZuruecknehmen = async () => {
      zeige({ text: 'Status 4 gesetzt', zuruecknehmen: () => Promise.resolve() });
      act(() => knopf('eins').focus());
      await druecke('eins');
      act(() => knopf('Zurücknehmen').focus());
    };

    test('nicht nach einem Klick ins Leere', async () => {
      await focusZuruecknehmen();
      act(() => knopf('Zurücknehmen').blur());
      await warte(10_000);
      expect(status()).toBeEmptyDOMElement();
      expect(document.body).toHaveFocus();
    });

    test('nicht ein zweites Mal', async () => {
      await focusZuruecknehmen();
      await warte(10_000);
      expect(knopf('eins')).toHaveFocus();
      act(() => knopf('eins').blur());
      await druecke('zwei');
      expect(document.body).toHaveFocus();
    });

    test('auch nach einem Wechsel in ein anderes Fenster', async () => {
      await focusZuruecknehmen();
      // Der Browser meldet Gehen und Kommen, das Ziel bleibt `document.activeElement`.
      fireEvent.blur(knopf('Zurücknehmen'));
      fireEvent.focus(knopf('Zurücknehmen'));
      await warte(10_000);
      expect(knopf('eins')).toHaveFocus();
    });
  });
});

test('der nächste Schritt steht dort, solange sie steht, und nimmt sie mit', async () => {
  const onClick = vi.fn();
  zeige({ text: 'Nr. 168 eingetragen', handlung: { text: 'Berichtigen', onClick } });
  const handlung = () => screen.queryByRole('button', { name: 'Berichtigen' });
  await druecke('eins');
  await druecke('Berichtigen');
  expect(onClick).toHaveBeenCalledTimes(1);
  expect(handlung()).toBeNull();
  await druecke('eins');
  expect(handlung()).toBeInTheDocument();
  await warte(10_000);
  expect(handlung()).toBeNull();
});

test('wo er nirgends hinführt, fehlt er', async () => {
  render(
    <QuittungProvider>
      <Ausloeser
        name="eins"
        quittung={{ text: 'da', handlung: { text: 'Weiter', onClick: () => {} } }}
      />
      <QuittungPlatz ohneHandlung />
    </QuittungProvider>,
  );
  await druecke('eins');
  expect(screen.getByText('da')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Weiter' })).toBeNull();
});

describe('ohne Netz', () => {
  const setNetz = (hasNetz: boolean) => act(() => meldeServerErreichbar(hasNetz));

  test('ist „Zurücknehmen“ gesperrt und sagt es vor dem Druck; mit dem Netz geht es wieder', async () => {
    const zuruecknehmen = vi.fn(() => Promise.resolve());
    zeige({ text: 'Auftrag 4 abgenommen', zuruecknehmen });
    await druecke('eins');
    setNetz(false);
    const taste = screen.getByRole('button', { name: 'Zurücknehmen' });
    expect(taste).toHaveAttribute('aria-disabled', 'true');
    expect(taste).toHaveAccessibleDescription('ohne Netz');
    expect(screen.getByText('ohne Netz')).toBeVisible();
    await druecke('Zurücknehmen');
    expect(zuruecknehmen).not.toHaveBeenCalled();
    setNetz(true);
    expect(screen.queryByText('ohne Netz')).toBeNull();
    await druecke('Zurücknehmen');
    expect(zuruecknehmen).toHaveBeenCalledTimes(1);
  });

  test('neben dem Sperrgrund bleibt stehen, warum es scheiterte', async () => {
    const scheitert = () => Promise.reject(new Error('intern'));
    zeige({ text: 'Auftrag 4 abgenommen', zuruecknehmen: scheitert });
    await druecke('eins');
    await druecke('Zurücknehmen');
    setNetz(false);
    expect(screen.getByRole('alert')).toHaveTextContent('Nicht zurückgenommen');
    expect(screen.getByText('ohne Netz')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Schließen' })).toBeEnabled();
  });

  test('was schon unterwegs ist, heißt weiter so', async () => {
    zeige({ text: 'Auftrag 4 abgenommen', zuruecknehmen: () => new Promise(() => {}) });
    await druecke('eins');
    await druecke('Zurücknehmen');
    setNetz(false);
    expect(screen.queryByText('ohne Netz')).toBeNull();
    expect(screen.getByRole('button', { name: 'Zurücknehmen' })).toHaveAttribute(
      'aria-busy',
      'true',
    );
  });
});
