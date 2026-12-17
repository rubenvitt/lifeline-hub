import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from 'antd';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Quelle } from '../../api/abrufZustand';
import type {
  Einheit,
  Einsatzabschnitt,
  KommunikationsStelle,
  KommunikationsVerbindung,
  Sprechgruppe,
} from '../../api/types';
import { freigabenFixture } from '../../test/fixtures';
import type { NetzQuellen } from '../useNetzQuellen';
import type { SkizzenAktionen } from '../skizzenAktionen';
import { AmOrt, EingabeAmOrtBereich, LueckeAmOrt } from './EingabeAmOrt';

const zustand = vi.hoisted(() => ({
  ohneVerbindung: false,
  schreiben: true,
  aktionen: null as unknown,
  quellen: null as unknown,
}));

vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ benutzer: { id: 1 } }) }));
vi.mock('../../api/einsaetze', () => ({ ladeEinsatz: vi.fn(async () => ({ id: 7 })) }));
vi.mock('../../api/fahrzeuge', () => ({ listeFahrzeuge: vi.fn(async () => []) }));
vi.mock('../../einsatz/useModulFreigabe', () => ({
  useModulFreigabe: () => ({ zustand: 'frei', freigaben: freigabenFixture() }),
}));
vi.mock('../../einsatz/schreibrecht', () => ({
  darfImEinsatzSchreiben: () => zustand.schreiben,
  darfEinsatzVerwalten: () => zustand.schreiben,
}));
vi.mock('../../offline/verbindung', async (orig) => ({
  ...(await orig<typeof import('../../offline/verbindung')>()),
  useOhneVerbindung: () => zustand.ohneVerbindung,
}));
vi.mock('../useNetzQuellen', () => ({ useNetzQuellen: () => zustand.quellen }));
vi.mock('../useSkizzenAktionen', async (orig) => ({
  ...(await orig<typeof import('../useSkizzenAktionen')>()),
  useSkizzenAktionen: (_id: number, darf: boolean) => (darf ? zustand.aktionen : null),
}));

const sg = (id: number, betriebsart: 'TMO' | 'DMO', bezeichnung: string): Sprechgruppe =>
  ({ id, betriebsart, bezeichnung, sortier: 0, einsatz_lokal: false }) as Sprechgruppe;
const v = (id: number, mittel: KommunikationsVerbindung['mittel'], wert: string) =>
  ({ id, mittel, wert, hinweis: null }) as KommunikationsVerbindung;
const daten = <T,>(liste: T[]): Quelle<T> => ({ zustand: 'daten', daten: liste });

const TMO = sg(10, 'TMO', '311_F_LOG');
const DMO = sg(11, 'DMO', '505');

function quellen(): NetzQuellen {
  return {
    abschnitte: daten([
      {
        id: 3,
        name: 'Logistik',
        kurzbezeichnung: 'EA 3',
        rufname: null,
        sprechgruppen: [TMO, DMO],
        verbindungen: [],
      } as unknown as Einsatzabschnitt,
    ]),
    einheiten: daten([
      {
        id: 20,
        name: 'Logistiktrupp',
        abschnitt_id: 3,
        funkrufname: 'Rotkreuz Musterstadt 93-1',
        sprechgruppen: [],
        verbindungen: [v(2, 'mobil', '0170 1')],
      } as unknown as Einheit,
    ]),
    fahrzeuge: daten([]),
    mitglieder: daten([]),
    sprechgruppen: daten([TMO, DMO]),
    fuehrungsstelle: { zustand: 'laden' },
    stellen: daten([
      {
        id: 5,
        stellenart: 'leitstelle',
        bezeichnung: 'ILS Musterstadt',
        sprechgruppen: [],
        verbindungen: [],
      } as unknown as KommunikationsStelle,
    ]),
    skizze: { zustand: 'laden' },
    freigaben: freigabenFixture(),
    zeitstempel: [],
  } as unknown as NetzQuellen;
}

function aktionen() {
  return {
    setzeRufname: vi.fn(async () => null),
    setzeVerbindungen: vi.fn(async () => {}),
    ordneZu: vi.fn(async () => {}),
    loese: vi.fn(async () => {}),
    legeSprechgruppeAn: vi.fn(async (bezeichnung: string, betriebsart: 'TMO' | 'DMO') =>
      sg(99, betriebsart, bezeichnung),
    ),
  };
}

function zeige(inhalt: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <App>
        <EingabeAmOrtBereich einsatzId={7}>
          <div data-testid="daneben">daneben</div>
          {inhalt}
        </EingabeAmOrtBereich>
      </App>
    </QueryClientProvider>,
  );
}

let a: ReturnType<typeof aktionen>;

beforeEach(() => {
  zustand.ohneVerbindung = false;
  zustand.schreiben = true;
  a = aktionen();
  zustand.aktionen = a as unknown as SkizzenAktionen;
  zustand.quellen = quellen();
});

const eingabe = () => screen.findByRole('form', { name: 'Kommunikation Logistiktrupp' });

describe('Eingabe am Ort (LLH-2600)', () => {
  it('öffnet am Wert, fokussiert den angeklickten Teil und schreibt nur den Rufnamen', async () => {
    zeige(
      <AmOrt stelle="eh-20" feld="rufname">
        Rotkreuz Musterstadt 93-1
      </AmOrt>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Rotkreuz Musterstadt 93-1' }));
    const form = await eingabe();
    const rufname = within(form).getByLabelText('Funkrufname');
    await waitFor(() => expect(rufname).toHaveFocus());
    expect(within(form).getByLabelText('Mobil')).toHaveValue('0170 1');
    await userEvent.clear(rufname);
    await userEvent.type(rufname, 'Rotkreuz Musterstadt 93-2{Enter}');
    await waitFor(() => expect(form).not.toBeInTheDocument());
    expect(a.setzeRufname).toHaveBeenCalledWith(
      'eh-20',
      'Rotkreuz Musterstadt 93-2',
      'Rotkreuz Musterstadt 93-1',
    );
    expect(a.setzeVerbindungen).not.toHaveBeenCalled();
    expect(a.ordneZu).not.toHaveBeenCalled();
  });

  it('„wie EA 3“ übernimmt die Sprechgruppen des Abschnitts', async () => {
    zeige(<LueckeAmOrt stelle="eh-20" feld="sprechgruppe" />);
    await userEvent.click(screen.getByRole('button', { name: 'Sprechgruppe fehlt' }));
    const form = await eingabe();
    await userEvent.click(within(form).getByRole('button', { name: 'wie EA 3' }));
    expect(within(form).getByText('Nicht gespeichert')).toBeInTheDocument();
    await userEvent.click(within(form).getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(a.ordneZu).toHaveBeenCalledTimes(2));
    expect(a.ordneZu).toHaveBeenCalledWith('eh-20', 10, undefined);
    expect(a.ordneZu).toHaveBeenCalledWith('eh-20', 11, undefined);
  });

  it('Klick daneben schließt nur eine unveränderte Eingabe, Escape bricht ab', async () => {
    zeige(<LueckeAmOrt stelle="eh-20" feld="telefon" />);
    await userEvent.click(screen.getByRole('button', { name: '+ Festnetz' }));
    let form = await eingabe();
    await userEvent.click(screen.getByTestId('daneben'));
    await waitFor(() => expect(form).not.toBeInTheDocument());

    await userEvent.click(screen.getByRole('button', { name: '+ Festnetz' }));
    form = await eingabe();
    await userEvent.type(within(form).getByLabelText('Festnetz'), '0561 1');
    await userEvent.click(screen.getByTestId('daneben'));
    expect(form).toBeInTheDocument();
    await userEvent.type(within(form).getByLabelText('Festnetz'), '{Escape}');
    await waitFor(() => expect(form).not.toBeInTheDocument());
    expect(a.setzeVerbindungen).not.toHaveBeenCalled();
  });

  it('schreibt Festnetz und Mobil als feste Felder; der Fokus kehrt zum Auslöser zurück', async () => {
    zeige(<LueckeAmOrt stelle="eh-20" feld="telefon" />);
    const knopf = screen.getByRole('button', { name: '+ Festnetz' });
    await userEvent.click(knopf);
    const form = await eingabe();
    await userEvent.type(within(form).getByLabelText('Festnetz'), '0561 1');
    await userEvent.clear(within(form).getByLabelText('Mobil'));
    await userEvent.click(within(form).getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(form).not.toBeInTheDocument());
    expect(a.setzeVerbindungen).toHaveBeenCalledWith('eh-20', { festnetz: '0561 1', mobil: null }, [
      v(2, 'mobil', '0170 1'),
    ]);
    await waitFor(() => expect(knopf).toHaveFocus());
  });

  it('öffnet eine zweite Eingabe vor der Fokusrückgabe der ersten: der Fokus bleibt in der neuen', async () => {
    // Die Rückgabe an den Auslöser wartet einen Frame. Ein Klick auf den nächsten Auslöser in
    // diesem Frame öffnet schon die neue Eingabe; die alte Rückgabe darf ihr den Fokus nicht
    // nehmen (alpha rot 17.12., FunkplanPage-Test unter Last). Frames hier von Hand.
    const frames: FrameRequestCallback[] = [];
    const raf = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((cb) => frames.push(cb));
    try {
      zeige(
        <>
          <AmOrt stelle="eh-20" feld="rufname">
            Rotkreuz Musterstadt 93-1
          </AmOrt>
          <LueckeAmOrt stelle="eh-20" feld="sprechgruppe" />
        </>,
      );
      await userEvent.click(screen.getByRole('button', { name: 'Rotkreuz Musterstadt 93-1' }));
      const erste = await eingabe();
      await userEvent.click(within(erste).getByRole('button', { name: 'Abbrechen' }));
      await waitFor(() => expect(erste).not.toBeInTheDocument());
      await userEvent.click(screen.getByRole('button', { name: 'Sprechgruppe fehlt' }));
      const zweite = await eingabe();
      await waitFor(() => expect(within(zweite).getByLabelText('Sprechgruppe')).toHaveFocus());
      for (const cb of frames.splice(0)) cb(performance.now());
      expect(within(zweite).getByLabelText('Sprechgruppe')).toHaveFocus();
    } finally {
      raf.mockRestore();
    }
  });

  it('eine externe Stelle hat keinen Funkrufnamen, neue Zuordnung „bestehend“', async () => {
    zeige(<LueckeAmOrt stelle="ks-5" feld="sprechgruppe" />);
    await userEvent.click(screen.getByRole('button', { name: 'Sprechgruppe fehlt' }));
    const form = await screen.findByRole('form', { name: 'Kommunikation ILS Musterstadt' });
    expect(within(form).queryByLabelText('Funkrufname')).toBeNull();
    const auswahl = within(form).getByLabelText('Sprechgruppe');
    await userEvent.type(auswahl, '505');
    await userEvent.click(await screen.findByTitle('DMO 505'));
    await userEvent.click(within(form).getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(a.ordneZu).toHaveBeenCalledWith('ks-5', 11, 'bestehend'));
  });

  it('legt eine neue Sprechgruppe beim Speichern an und ordnet sie zu', async () => {
    zeige(<LueckeAmOrt stelle="eh-20" feld="sprechgruppe" />);
    await userEvent.click(screen.getByRole('button', { name: 'Sprechgruppe fehlt' }));
    const form = await eingabe();
    await userEvent.type(within(form).getByLabelText('Sprechgruppe'), '412_F_DRK');
    await userEvent.click(await screen.findByText('„412_F_DRK“ als TMO anlegen'));
    expect(a.legeSprechgruppeAn).not.toHaveBeenCalled();
    await userEvent.click(within(form).getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(a.ordneZu).toHaveBeenCalledWith('eh-20', 99, undefined));
    expect(a.legeSprechgruppeAn).toHaveBeenCalledWith('412_F_DRK', 'TMO');
  });

  it('ohne Recht: Wert bleibt Text, die Lücke fokussierbar mit Grund und data-luecke', () => {
    zustand.ohneVerbindung = true;
    zeige(
      <>
        <AmOrt stelle="eh-20" feld="rufname">
          Rotkreuz Musterstadt 93-1
        </AmOrt>
        <LueckeAmOrt stelle="eh-20" feld="mobil" />
        <LueckeAmOrt stelle="fs" feld="email" />
      </>,
    );
    expect(screen.queryByRole('button', { name: 'Rotkreuz Musterstadt 93-1' })).toBeNull();
    const luecke = screen.getByText('+ Mobil');
    expect(luecke).toHaveAttribute('data-luecke', 'eh-20:ohne-telefon');
    expect(luecke).toHaveAttribute('tabindex', '0');
    expect(luecke).toHaveAttribute('title', 'Ohne Verbindung nicht änderbar');
    // E-Mail zählt nicht als Lücke.
    expect(screen.getByText('+ E-Mail')).not.toHaveAttribute('data-luecke');
  });

  it('ohne Recht am Datensatz nennt die Lücke das fehlende Recht', () => {
    zustand.quellen = {
      ...quellen(),
      freigaben: freigabenFixture({ einheiten: { zugriff: false } }),
    };
    zeige(<LueckeAmOrt stelle="eh-20" feld="rufname" art="ohne-funkrufname" />);
    expect(screen.getByText('+ Funkrufname')).toHaveAttribute(
      'title',
      'Einheiten: kein Schreibrecht',
    );
  });
});
