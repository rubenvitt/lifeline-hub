import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, screen, within } from '@testing-library/react';
import type { EtbEintragAnzeige } from '../api/types';
import { renderMitProviders } from '../test/utils';
import { baueZeilen, type EtbZeile } from './etbZeile';
import EtbZeitachse from './EtbZeitachse';

/**
 * Gemerktes Rendern und Fensterung der Zeitachse (LFH-947, design.md D5/D6).
 *
 * Gezählt wird der Satz: `react-markdown` ist durch einen Zähler ersetzt, `Markdown` selbst
 * bleibt echt. Jeder Aufruf des Zählers stünde im Betrieb für einen unified-Parse.
 */
const geparst = vi.hoisted(() => ({ texte: [] as string[] }));

vi.mock('react-markdown', () => ({
  default: ({ children }: { children: string }) => {
    geparst.texte.push(children);
    return <p>{children}</p>;
  },
}));

function eintrag(n: number, stunde = 10): EtbEintragAnzeige {
  return {
    id: n,
    lfd_nr: n,
    typ: 'meldung',
    inhalt: `Eintrag ${n}`,
    von: 'ELW',
    an: 'Leitstelle',
    meldeweg: 'funk',
    veranlassung: null,
    erfasser_id: 1,
    erfasser_name: 'Max',
    ereigniszeit: `2026-05-23 ${String(stunde).padStart(2, '0')}:00:00`,
    received_at: `2026-05-23 ${String(stunde).padStart(2, '0')}:00:02`,
    erfasst_lokal_at: null,
    berichtigt_eintrag_id: null,
    lagebericht_id: null,
    auftrag_id: null,
    befehl_id: null,
    folgeauftraege: [],
    berichtigt_durch: [],
    einheiten: [],
    anhaenge: [],
  };
}

function zeilen(eintraege: EtbEintragAnzeige[]): EtbZeile[] {
  return baueZeilen({ eintraege, ausstehend: [], abgelehnt: [] });
}

function bau(z: readonly EtbZeile[]) {
  // Ein frischer Handler je Bau: die Zeitachse fängt neue Identitäten über eine Ref ab.
  return <EtbZeitachse einsatzId={1} zeilen={z} onBerichtigen={() => {}} />;
}

beforeEach(() => {
  geparst.texte = [];
});

describe('EtbZeitachse – gemerktes Rendern (LFH-947)', () => {
  it('ein Rerender mit denselben Einträgen parst keinen Text neu', () => {
    const z = zeilen([eintrag(3), eintrag(2), eintrag(1)]);
    const { rerender } = renderMitProviders(bau(z));
    expect(geparst.texte).toHaveLength(3);

    geparst.texte = [];
    rerender(bau(z));
    // Auch neu gebaute Zeilen über denselben Einträgen (so baut `EtbPage` nach jedem Abruf).
    rerender(bau(zeilen([eintrag(3), eintrag(2), eintrag(1)])));
    expect(geparst.texte).toEqual([]);
  });

  it('ein neuer Eintrag parst nur seinen eigenen Text', () => {
    const alt = [eintrag(3), eintrag(2), eintrag(1)];
    const { rerender } = renderMitProviders(bau(zeilen(alt)));
    geparst.texte = [];

    rerender(bau(zeilen([eintrag(4), ...alt])));
    expect(geparst.texte).toEqual(['Eintrag 4']);
  });
});

describe('EtbZeitachse – Fensterung (LFH-947, D6)', () => {
  it('jede Stundengruppe trägt die Fensterklasse; Kopf, Marke und Zeilenklasse bleiben', () => {
    const { container } = renderMitProviders(
      bau(zeilen([eintrag(3, 12), eintrag(2, 11), eintrag(1, 10)])),
    );
    const gruppen = container.querySelectorAll('[role="group"]');
    expect(gruppen).toHaveLength(3);
    for (const g of gruppen) {
      expect(g).toHaveClass('etb-stundengruppe');
      expect(g.querySelector('h2')).not.toBeNull();
      const zeile = g.querySelector('[data-lfh="datensicht-karte"]');
      expect(zeile).not.toBeNull();
      expect(zeile!.getAttribute('data-zeile')).toMatch(/^eintrag-\d+$/);
    }
  });
});

/**
 * Zeit-Ordnung (LLH-2289, design.md „Client: Zeitachse“): Marke „Neu“ statt Trennlinie, die Marke
 * bricht ein Bündel, ein fremder Nachtrag weiter oben meldet sich unten, „anzeigen“ rollt zur
 * freigegebenen Zeile.
 */
describe('EtbZeitachse – Zeit-Ordnung (LLH-2289)', () => {
  const gerollt: Element[] = [];
  const vorher = Element.prototype.scrollIntoView;
  beforeEach(() => {
    gerollt.length = 0;
    Element.prototype.scrollIntoView = function (this: Element) {
      gerollt.push(this);
    };
  });
  afterEach(() => {
    Element.prototype.scrollIntoView = vorher;
  });

  function fremd(n: number, stunde = 10, over: Partial<EtbEintragAnzeige> = {}) {
    return { ...eintrag(n, stunde), erfasser_id: 2, ...over };
  }
  const neuAb = (nr: number) => (e: EtbEintragAnzeige) => e.lfd_nr > nr;
  const linie = {
    nachLfdNr: 1,
    knoten: <li key="lesemarke" data-lfh="etb-lesemarke" />,
  };

  it('trägt in der Zeit-Ordnung „Neu“ an ungelesenen Zeilen und keine Lesemarken-Linie', () => {
    const { container } = renderMitProviders(
      <EtbZeitachse
        einsatzId={1}
        zeilen={zeilen([fremd(2), fremd(1)])}
        ordnung="zeit"
        ungelesen={neuAb(1)}
        lesemarke={linie}
      />,
    );
    const neu = container.querySelector('[data-zeile="eintrag-2"]') as HTMLElement;
    expect(within(neu).getByText('Neu')).toBeInTheDocument();
    const alt = container.querySelector('[data-zeile="eintrag-1"]') as HTMLElement;
    expect(within(alt).queryByText('Neu')).toBeNull();
    expect(container.querySelector('[data-lfh="etb-lesemarke"]')).toBeNull();
  });

  it('nach Nummer ändert sich nichts: keine Marke „Neu“, die Linie steht', () => {
    const { container } = renderMitProviders(
      <EtbZeitachse
        einsatzId={1}
        zeilen={zeilen([fremd(2), fremd(1)])}
        ordnung="nr"
        ungelesen={neuAb(1)}
        lesemarke={linie}
      />,
    );
    expect(screen.queryByText('Neu')).toBeNull();
    expect(container.querySelector('[data-lfh="etb-lesemarke"]')).not.toBeNull();
  });

  it('ein ungelesener Systemeintrag bricht ein Bündel', () => {
    const system = (n: number) => fremd(n, 10, { typ: 'system', von: 'System', an: 'System' });
    const drei = zeilen([system(3), system(2), system(1)]);
    const nr = renderMitProviders(
      <EtbZeitachse einsatzId={1} zeilen={drei} ordnung="zeit" ungelesen={() => false} />,
    );
    // Gegenprobe: ohne ungelesene Zeile steht das Bündel.
    expect(nr.container.querySelector('[data-lfh="etb-buendel"]')).not.toBeNull();
    nr.unmount();

    const { container } = renderMitProviders(
      <EtbZeitachse einsatzId={1} zeilen={drei} ordnung="zeit" ungelesen={(e) => e.lfd_nr === 2} />,
    );
    expect(container.querySelector('[data-lfh="etb-buendel"]')).toBeNull();
    const mitte = container.querySelector('[data-zeile="eintrag-2"]') as HTMLElement;
    expect(within(mitte).getByText('Neu')).toBeInTheDocument();
  });

  it('meldet einen fremden Nachtrag weiter oben; „zeigen“ rollt zu ihm und räumt den Hinweis', () => {
    const a = fremd(1, 9);
    const b = fremd(2, 11);
    const bau2 = (z: EtbZeile[]) => (
      <EtbZeitachse einsatzId={1} zeilen={z} ordnung="zeit" eigeneBenutzerId={1} />
    );
    const { container, rerender } = renderMitProviders(bau2(zeilen([b, a])));
    expect(screen.queryByText(/weiter oben/)).toBeNull();

    // Nr. 11 kommt an, ihre Ereigniszeit liegt zwischen a und b: sie steht oben, nicht unten.
    rerender(bau2(zeilen([b, fremd(11, 10), a])));
    expect(screen.getByText('1 Nachtrag weiter oben')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'zeigen' }));
    const ziel = container.querySelector('[data-zeile="eintrag-11"]');
    expect(ziel).toHaveClass('zeile-hervorgehoben');
    expect(gerollt).toContain(ziel);
    expect(screen.queryByText(/weiter oben/)).toBeNull();
  });

  it('der Hinweis auf Nachträge bleibt stehen, wenn sein Knopf den Fokus bekommt', () => {
    // Im Browser fokussiert der Mausdruck den Knopf vor dem Klick, die Tastatur ebenso. Fröre das
    // die Achse ein, verschwände der Hinweis samt Knopf, und der Klick ginge ins Leere.
    const a = fremd(1, 9);
    const b = fremd(2, 11);
    const bau2 = (z: EtbZeile[]) => (
      <EtbZeitachse einsatzId={1} zeilen={z} ordnung="zeit" eigeneBenutzerId={1} />
    );
    const { container, rerender } = renderMitProviders(bau2(zeilen([b, a])));
    rerender(bau2(zeilen([b, fremd(11, 10), a])));

    const knopf = screen.getByRole('button', { name: 'zeigen' });
    act(() => knopf.focus());
    expect(screen.getByText('1 Nachtrag weiter oben')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'zeigen' }));
    const ziel = container.querySelector('[data-zeile="eintrag-11"]');
    expect(ziel).toHaveClass('zeile-hervorgehoben');
    expect(gerollt).toContain(ziel);
  });

  it('meldet nach Nummer keinen Nachtrag, und unten Angekommenes auch in der Zeit-Ordnung nicht', () => {
    const a = fremd(1, 9);
    const b = fremd(2, 11);
    const nr = renderMitProviders(
      <EtbZeitachse einsatzId={1} zeilen={zeilen([b, a])} ordnung="nr" />,
    );
    nr.rerender(<EtbZeitachse einsatzId={1} zeilen={zeilen([b, fremd(11, 10), a])} ordnung="nr" />);
    expect(screen.queryByText(/weiter oben/)).toBeNull();
    nr.unmount();

    const zeit = renderMitProviders(
      <EtbZeitachse einsatzId={1} zeilen={zeilen([b, a])} ordnung="zeit" />,
    );
    zeit.rerender(
      <EtbZeitachse einsatzId={1} zeilen={zeilen([fremd(11, 12), b, a])} ordnung="zeit" />,
    );
    expect(screen.queryByText(/weiter oben/)).toBeNull();
  });

  it('der Zufluss hat Vorrang: hochgerollt steht das Sammelbanner, „anzeigen“ rollt zur freigegebenen Zeile', () => {
    const a = fremd(1, 9);
    const b = fremd(2, 11);
    const zumEnde = vi.fn();
    const bau2 = (z: EtbZeile[], amEnde: boolean) => (
      <EtbZeitachse einsatzId={1} zeilen={z} ordnung="zeit" amEnde={amEnde} onZumEnde={zumEnde} />
    );
    const { container, rerender } = renderMitProviders(bau2(zeilen([b, a]), true));
    rerender(bau2(zeilen([b, a]), false));
    rerender(bau2(zeilen([b, fremd(11, 10), a]), false));
    expect(screen.getByText('1 neuer Eintrag')).toBeInTheDocument();
    expect(screen.queryByText(/weiter oben/)).toBeNull();

    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'anzeigen' }));
    });
    expect(zumEnde).not.toHaveBeenCalled();
    const ziel = container.querySelector('[data-zeile="eintrag-11"]');
    expect(ziel).toHaveClass('zeile-hervorgehoben');
    expect(gerollt).toContain(ziel);
  });

  it('der Hinweis geht, sobald die Nachträge gesichtet sind', () => {
    const a = fremd(1, 9);
    const b = fremd(2, 11);
    // Der Höchststand des Buchs ist die höchste Nummer der Zeilen, wie am Server.
    const bau2 = (z: EtbZeile[], gesichtet: number) => (
      <EtbZeitachse
        einsatzId={1}
        zeilen={z}
        ordnung="zeit"
        lesestand={{
          gesichtet_lfd_nr: gesichtet,
          hoechste_lfd_nr: Math.max(...z.map((x) => (x.art === 'eintrag' ? x.eintrag.lfd_nr : 0))),
        }}
      />
    );
    const mitNeu = zeilen([b, fremd(11, 10), a]);
    const { rerender } = renderMitProviders(bau2(zeilen([b, a]), 2));
    rerender(bau2(mitNeu, 2));
    expect(screen.getByText('1 Nachtrag weiter oben')).toBeInTheDocument();
    // „alle als gesichtet markieren“ hebt die Marke über Nr. 11.
    rerender(bau2(mitNeu, 11));
    expect(screen.queryByText(/weiter oben/)).toBeNull();
  });

  /*
   * M3 (entschieden 07.12.2026): der Hinweis folgt dem Zufluss. Fremd heißt „nicht auf diesem Gerät
   * geschrieben“, gesichtet nur „bis zur Marke“, nicht „vom eigenen Konto“. Ein Nachtrag desselben
   * Kontos von einem zweiten Gerät meldet sich deshalb mit und ohne Lesemarke gleich; die Marke
   * „Neu“ trägt er nicht (Server-Zählung).
   */
  it('meldet einen Nachtrag des eigenen Kontos von einem anderen Gerät, auch mit gesetzter Marke', () => {
    const a = fremd(1, 9);
    const b = fremd(2, 11);
    const zweitgeraet = { ...eintrag(11, 10), erfasser_id: 1, client_id: 'anderes-geraet' };
    const ungelesen = (e: EtbEintragAnzeige) => e.lfd_nr > 2 && e.erfasser_id !== 1;
    const bau2 = (z: EtbZeile[], hoechste: number) => (
      <EtbZeitachse
        einsatzId={1}
        zeilen={z}
        ordnung="zeit"
        eigeneBenutzerId={1}
        eigeneClientIds={new Set(['hier'])}
        ungelesen={ungelesen}
        lesestand={{ gesichtet_lfd_nr: 2, hoechste_lfd_nr: hoechste }}
      />
    );
    const { container, rerender } = renderMitProviders(bau2(zeilen([b, a]), 2));
    rerender(bau2(zeilen([b, zweitgeraet, a]), 11));
    expect(screen.getByText('1 Nachtrag weiter oben')).toBeInTheDocument();
    const zeile = container.querySelector('[data-zeile="eintrag-11"]') as HTMLElement;
    expect(within(zeile).queryByText('Neu')).toBeNull();
  });

  /*
   * I2: nach Ereigniszeit trägt eine ältere Seite die Nachträge, mit Nummern über dem Kopffenster.
   * Die Wassermarke ist der Höchststand des Buchs: nach „Ältere laden“ steht der Nachtrag sofort an
   * seiner Stelle, und zurück am Ende meldet er sich nicht als Nachtrag weiter oben.
   */
  it('zeigt eine ältere Seite mit hoher Nummer sofort und meldet sie nicht als Nachtrag', () => {
    const a = fremd(1, 9);
    const b = fremd(2, 11);
    // Nr. 12 stand schon im Buch (Höchststand 12), liegt nach Zeit aber unter dem Kopffenster.
    const nachtrag = fremd(12, 7);
    const bau2 = (z: EtbZeile[], amEnde: boolean) => (
      <EtbZeitachse
        einsatzId={1}
        zeilen={z}
        ordnung="zeit"
        amEnde={amEnde}
        lesestand={{ hoechste_lfd_nr: 12 }}
      />
    );
    const { container, rerender } = renderMitProviders(bau2(zeilen([b, a]), true));
    rerender(bau2(zeilen([b, a]), false));
    rerender(bau2(zeilen([b, a, nachtrag]), false));
    expect(container.querySelector('[data-zeile="eintrag-12"]')).not.toBeNull();
    expect(screen.queryByText(/neuer Eintrag/)).toBeNull();
    rerender(bau2(zeilen([b, a, nachtrag]), true));
    expect(screen.queryByText(/weiter oben/)).toBeNull();
  });

  /*
   * I3: Umschalten montiert die Achse neu (`key={ordnung}`). Steht die Seite dabei nicht am Ende,
   * beginnt sie eingefroren: ein neuer Eintrag wartet hinter dem Sammelbanner, statt unter dem
   * Cursor einzuspringen.
   */
  it('beginnt abseits des Endes eingefroren', () => {
    const a = fremd(1, 9);
    const b = fremd(2, 11);
    const bau2 = (z: EtbZeile[]) => (
      <EtbZeitachse einsatzId={1} zeilen={z} ordnung="zeit" amEnde={false} />
    );
    const { container, rerender } = renderMitProviders(bau2(zeilen([b, a])));
    rerender(bau2(zeilen([fremd(11, 12), b, a])));
    expect(screen.getByText('1 neuer Eintrag')).toBeInTheDocument();
    expect(container.querySelector('[data-zeile="eintrag-11"]')).toBeNull();
  });

  it('meldet die mit „anzeigen“ gezeigte Zeile danach nicht noch einmal als Nachtrag', () => {
    const a = fremd(1, 9);
    const b = fremd(2, 11);
    const bau2 = (z: EtbZeile[], amEnde: boolean) => (
      <EtbZeitachse einsatzId={1} zeilen={z} ordnung="zeit" amEnde={amEnde} />
    );
    const mitNeu = zeilen([b, fremd(11, 10), a]);
    const { rerender } = renderMitProviders(bau2(zeilen([b, a]), true));
    rerender(bau2(zeilen([b, a]), false));
    rerender(bau2(mitNeu, false));
    fireEvent.click(screen.getByRole('button', { name: 'anzeigen' }));
    // Zurück am Ende: die Zeile war eben im Bild.
    rerender(bau2(mitNeu, true));
    expect(screen.queryByText(/weiter oben/)).toBeNull();
  });

  it('„anzeigen“ rollt in der Zeit-Ordnung ans Ende, wenn die freigegebene Zeile dort steht', () => {
    const a = fremd(1, 9);
    const b = fremd(2, 11);
    const zumEnde = vi.fn();
    const bau2 = (z: EtbZeile[], amEnde: boolean) => (
      <EtbZeitachse einsatzId={1} zeilen={z} ordnung="zeit" amEnde={amEnde} onZumEnde={zumEnde} />
    );
    const { rerender } = renderMitProviders(bau2(zeilen([b, a]), true));
    rerender(bau2(zeilen([b, a]), false));
    rerender(bau2(zeilen([fremd(11, 12), b, a]), false));
    fireEvent.click(screen.getByRole('button', { name: 'anzeigen' }));
    expect(zumEnde).toHaveBeenCalledOnce();
  });
});
