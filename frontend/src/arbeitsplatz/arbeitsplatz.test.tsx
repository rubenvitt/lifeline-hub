import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { MemoryRouter, useLocation, useNavigate, type NavigateFunction } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ArbeitsplatzProvider, useArbeitsplatz } from './ArbeitsplatzProvider';
import { kanalName } from './kanal';
import { useOffeneEingabeMelden } from './offeneEingabe';
import { useEinsatzFolgt } from './useEinsatzFolgt';

/**
 * Zwei „Fenster“ in einem Prozess: je ein Router und ein Provider mit eigener Kennung. Node stellt
 * `BroadcastChannel` zwischen zwei Kanalobjekten desselben Namens zu wie der Browser zwischen Tabs.
 */

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const steuer = new Map<string, NavigateFunction>();
const eingabe = new Map<string, (offen: boolean) => void>();

function Innen({ id }: { id: string }) {
  useEinsatzFolgt();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const arbeitsplatz = useArbeitsplatz();
  const [offen, setOffen] = useState(false);
  useOffeneEingabeMelden(offen);
  useEffect(() => {
    steuer.set(id, navigate);
    eingabe.set(id, setOffen);
  }, [id, navigate]);
  return (
    <>
      <output data-testid={`ort-${id}`}>{pathname + search}</output>
      <output data-testid={`andere-${id}`}>
        {[...(arbeitsplatz?.andere.entries() ?? [])]
          .map(([fid, s]) => `${fid}@${s.pfad}`)
          .sort()
          .join(',')}
      </output>
    </>
  );
}

function Fenster({
  id,
  start,
  benutzerId = 7,
}: {
  id: string;
  start: string;
  benutzerId?: number | null;
}) {
  return (
    <MemoryRouter initialEntries={[start]}>
      <ArbeitsplatzProvider benutzerId={benutzerId} fensterId={id}>
        <Innen id={id} />
      </ArbeitsplatzProvider>
    </MemoryRouter>
  );
}

const ort = (id: string) => screen.getByTestId(`ort-${id}`).textContent;
const andere = (id: string) => screen.getByTestId(`andere-${id}`).textContent;
const ruhe = () => act(() => new Promise((r) => setTimeout(r, 50)));

async function geheZu(id: string, pfad: string) {
  await act(async () => {
    await steuer.get(id)!(pfad);
  });
}

describe('Fenster des Arbeitsplatzes (LLH-2727)', () => {
  it('zwei Fenster kennen sich mit Pfad; ein geschlossenes fällt heraus', async () => {
    const links = render(<Fenster id="links" start="/einsaetze/5/etb" />);
    render(<Fenster id="rechts" start="/einsaetze/5/lagekarte" />);
    await waitFor(() => expect(andere('links')).toBe('rechts@/einsaetze/5/lagekarte'));
    await waitFor(() => expect(andere('rechts')).toBe('links@/einsaetze/5/etb'));

    await geheZu('links', '/einsaetze/5/meldungen');
    await waitFor(() => expect(andere('rechts')).toBe('links@/einsaetze/5/meldungen'));

    links.unmount();
    await waitFor(() => expect(andere('rechts')).toBe(''));
  });

  it('streicht ein abgestürztes Fenster, sobald seine Sperre frei wird', async () => {
    const sperren = new FalscheSperren();
    vi.stubGlobal('navigator', { ...navigator, locks: sperren });
    render(<Fenster id="links" start="/einsaetze/5/etb" />);
    render(<Fenster id="rechts" start="/einsaetze/5/lagekarte" />);
    await waitFor(() => expect(andere('rechts')).toBe('links@/einsaetze/5/etb'));

    // Absturz: kein „tschüss“, nur die Sperre wird frei.
    act(() => sperren.absturz(`${kanalName(7)}:fenster:links`));
    await waitFor(() => expect(andere('rechts')).toBe(''));
  });

  it('ohne Anmeldung kein Kanal: die Fenster wissen nichts voneinander', async () => {
    render(<Fenster id="links" start="/einsaetze/5/etb" benutzerId={null} />);
    render(<Fenster id="rechts" start="/einsaetze/5/lagekarte" benutzerId={null} />);
    await ruhe();
    expect(andere('links')).toBe('');
    expect(andere('rechts')).toBe('');
  });
});

describe('Einsatz folgt (LLH-2727)', () => {
  it('wechselt das andere Fenster in denselben Einsatz und behält dessen Modul', async () => {
    render(<Fenster id="links" start="/einsaetze/5/etb" />);
    render(<Fenster id="rechts" start="/einsaetze/5/lagekarte" />);
    await waitFor(() => expect(andere('links')).not.toBe(''));

    await geheZu('links', '/einsaetze/9/etb');
    await waitFor(() => expect(ort('rechts')).toBe('/einsaetze/9?modul=lagekarte'));
    expect(ort('links')).toBe('/einsaetze/9/etb');
  });

  it('die Wand folgt und bleibt Wand (LLH-2730)', async () => {
    render(<Fenster id="links" start="/einsaetze/5/etb" />);
    render(<Fenster id="wand" start="/einsaetze/5/wand" />);
    await waitFor(() => expect(andere('links')).not.toBe(''));

    await geheZu('links', '/einsaetze/9/etb');
    await waitFor(() => expect(ort('wand')).toBe('/einsaetze/9/wand'));
    // Der gefolgte Wechsel der Wand zieht niemanden nach.
    await ruhe();
    expect(ort('links')).toBe('/einsaetze/9/etb');
  });

  it('folgt auch aus der Einsatzliste heraus', async () => {
    render(<Fenster id="links" start="/einsaetze" />);
    render(<Fenster id="rechts" start="/einsaetze/5/lagekarte" />);
    await waitFor(() => expect(andere('links')).not.toBe(''));

    await geheZu('links', '/einsaetze/9');
    await waitFor(() => expect(ort('rechts')).toBe('/einsaetze/9?modul=lagekarte'));
  });

  it('ein Fenster außerhalb eines Einsatzes bleibt stehen', async () => {
    render(<Fenster id="links" start="/einsaetze/5/etb" />);
    render(<Fenster id="rechts" start="/admin/benutzer" />);
    await waitFor(() => expect(andere('links')).not.toBe(''));

    await geheZu('links', '/einsaetze/9/etb');
    await ruhe();
    expect(ort('rechts')).toBe('/admin/benutzer');
  });

  it('kein Pingpong: das gefolgte Fenster zieht das erste nicht zurück', async () => {
    render(<Fenster id="links" start="/einsaetze/5/etb" />);
    render(<Fenster id="rechts" start="/einsaetze/5/lagekarte" />);
    await waitFor(() => expect(andere('links')).not.toBe(''));

    await geheZu('links', '/einsaetze/9/etb');
    await waitFor(() => expect(ort('rechts')).toBe('/einsaetze/9?modul=lagekarte'));
    // Die Weiche der Index-Route leitet weiter; das bleibt im selben Einsatz und meldet nichts.
    await geheZu('rechts', '/einsaetze/9/lagekarte');
    await ruhe();
    expect(ort('links')).toBe('/einsaetze/9/etb');
  });

  it('das erste Laden zieht niemanden mit', async () => {
    render(<Fenster id="links" start="/einsaetze/5/etb" />);
    await ruhe();
    render(<Fenster id="rechts" start="/einsaetze/9/lagekarte" />);
    await ruhe();
    expect(ort('links')).toBe('/einsaetze/5/etb');
    expect(ort('rechts')).toBe('/einsaetze/9/lagekarte');
  });

  it('mit offener Eingabe folgt das Fenster erst nach Speichern oder Verwerfen', async () => {
    render(<Fenster id="links" start="/einsaetze/5/etb" />);
    render(<Fenster id="rechts" start="/einsaetze/5/lagekarte" />);
    await waitFor(() => expect(andere('links')).not.toBe(''));

    act(() => eingabe.get('rechts')!(true));
    await geheZu('links', '/einsaetze/9/etb');
    await ruhe();
    expect(ort('rechts')).toBe('/einsaetze/5/lagekarte');

    act(() => eingabe.get('rechts')!(false));
    await waitFor(() => expect(ort('rechts')).toBe('/einsaetze/9?modul=lagekarte'));
  });

  it('wechselt das wartende Fenster vorher selbst, verfällt das Folgen', async () => {
    render(<Fenster id="links" start="/einsaetze/5/etb" />);
    render(<Fenster id="rechts" start="/einsaetze/5/lagekarte" />);
    await waitFor(() => expect(andere('links')).not.toBe(''));

    act(() => eingabe.get('rechts')!(true));
    await geheZu('links', '/einsaetze/9/etb');
    await ruhe();
    act(() => eingabe.get('rechts')!(false));
    await geheZu('rechts', '/einsaetze/12/lagekarte');
    await waitFor(() => expect(ort('links')).toBe('/einsaetze/12?modul=etb'));
    await ruhe();
    expect(ort('rechts')).toBe('/einsaetze/12/lagekarte');
  });

  it('ohne BroadcastChannel wie heute: kein Folgen, kein Fehler', async () => {
    vi.stubGlobal('BroadcastChannel', undefined);
    render(<Fenster id="links" start="/einsaetze/5/etb" />);
    render(<Fenster id="rechts" start="/einsaetze/5/lagekarte" />);
    await geheZu('links', '/einsaetze/9/etb');
    await ruhe();
    expect(ort('rechts')).toBe('/einsaetze/5/lagekarte');
    expect(andere('rechts')).toBe('');
  });
});

/** Web Locks in klein: exklusiv, mit Warteschlange, Abbruch per Signal und gestelltem Absturz. */
class FalscheSperren {
  private gehalten = new Set<string>();
  private warten = new Map<string, Array<() => void>>();

  request(
    name: string,
    optionen: { signal?: AbortSignal },
    rueckruf: (sperre: { name: string; mode: 'exclusive' }) => unknown,
  ): Promise<unknown> {
    return new Promise((fertig, fehler) => {
      const nimm = () => {
        this.gehalten.add(name);
        void Promise.resolve(rueckruf({ name, mode: 'exclusive' })).then((wert) => {
          this.gib(name);
          fertig(wert);
        });
      };
      if (!this.gehalten.has(name)) {
        nimm();
        return;
      }
      const schlange = this.warten.get(name) ?? [];
      schlange.push(nimm);
      this.warten.set(name, schlange);
      optionen.signal?.addEventListener('abort', () => {
        const rest = (this.warten.get(name) ?? []).filter((w) => w !== nimm);
        this.warten.set(name, rest);
        fehler(new DOMException('abgebrochen', 'AbortError'));
      });
    });
  }

  /** Der Halter ist weg, ohne seinen Rückruf zu beenden. */
  absturz(name: string): void {
    this.gib(name);
  }

  private gib(name: string): void {
    if (!this.gehalten.delete(name)) return;
    const naechster = this.warten.get(name)?.shift();
    naechster?.();
  }
}
