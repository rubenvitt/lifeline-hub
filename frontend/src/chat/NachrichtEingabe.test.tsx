import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderMitProviders } from '../test/utils';
import { setzeZeigerGrob } from '../test/viewport';
import NachrichtEingabe, { sendeFehlerKopf } from './NachrichtEingabe';
import { ApiError, AusgangUnbekannt, NetzFehler } from '../api/client';
import { ERWAEHNUNGEN_MAX } from '../api/eingabegrenzen';
import { ETB_ANHAENGE_MAX } from '../api/etb';
import type { ErwaehnungVorschlag } from './erwaehnung';

describe('NachrichtEingabe', () => {
  // Enter-Vertrag „mehrzeilig in der Zeile“ (LLH-1766, `frontend/AGENTS.md`, „Erfassungs-Norm“).
  it('bricht mit grobem Zeiger bei Enter um und sendet nur über den Knopf', async () => {
    setzeZeigerGrob(true);
    const onSenden = vi.fn();
    renderMitProviders(<NachrichtEingabe onSenden={onSenden} senden={false} />);
    const feld = screen.getByPlaceholderText('Nachricht…');
    expect(feld).toHaveAttribute('enterkeyhint', 'enter');
    await userEvent.type(feld, 'Lage{Enter}ruhig');
    expect(onSenden).not.toHaveBeenCalled();
    expect(feld).toHaveValue('Lage\nruhig');
    await userEvent.click(screen.getByRole('button', { name: 'Senden' }));
    expect(onSenden).toHaveBeenCalledWith('Lage\nruhig', [], []);
  });

  it('sendet nicht, solange eine Eingabemethode noch komponiert', async () => {
    const onSenden = vi.fn();
    renderMitProviders(<NachrichtEingabe onSenden={onSenden} senden={false} />);
    const feld = screen.getByPlaceholderText('Nachricht…');
    await userEvent.type(feld, 'Lage');
    fireEvent.keyDown(feld, { key: 'Enter', code: 'Enter', keyCode: 13, isComposing: true });
    expect(onSenden).not.toHaveBeenCalled();
  });

  it('sendet mit feinem Zeiger bei Enter, Umschalt+Enter bricht um', async () => {
    const onSenden = vi.fn();
    renderMitProviders(<NachrichtEingabe onSenden={onSenden} senden={false} />);
    const feld = screen.getByPlaceholderText('Nachricht…');
    expect(feld).toHaveAttribute('enterkeyhint', 'send');
    await userEvent.type(feld, 'Lage{Shift>}{Enter}{/Shift}');
    expect(onSenden).not.toHaveBeenCalled();
    await userEvent.type(feld, 'ruhig{Enter}');
    expect(onSenden).toHaveBeenCalledWith('Lage\nruhig', [], []);
  });

  it('sendet getrimmten Text und leert das Feld', async () => {
    const onSenden = vi.fn();
    renderMitProviders(<NachrichtEingabe onSenden={onSenden} senden={false} />);
    const feld = screen.getByPlaceholderText('Nachricht…');
    await userEvent.type(feld, '  Lagebild aktualisiert  ');
    await userEvent.click(screen.getByRole('button', { name: 'Senden' }));
    expect(onSenden).toHaveBeenCalledWith('Lagebild aktualisiert', [], []);
  });

  it('leert Text und Anhänge erst nach erfolgreichem Senden (LFH-795)', async () => {
    let erfuellen!: () => void;
    const onSenden = vi.fn(() => new Promise<void>((r) => (erfuellen = r)));
    renderMitProviders(<NachrichtEingabe onSenden={onSenden} senden={false} />);
    const feld = screen.getByPlaceholderText('Nachricht…');
    await userEvent.type(feld, 'Lagebild');
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await userEvent.upload(input, new File(['PDF'], 'lage.pdf', { type: 'application/pdf' }));
    await userEvent.click(screen.getByRole('button', { name: 'Senden' }));
    // Solange das Senden läuft, steht alles noch da.
    expect(feld).toHaveValue('Lagebild');
    expect(screen.getByTitle('lage.pdf')).toBeInTheDocument();
    await act(async () => erfuellen());
    expect(feld).toHaveValue('');
    await waitFor(() => expect(screen.queryByTitle('lage.pdf')).not.toBeInTheDocument());
  });

  it('behält Text und Anhänge, wenn das Senden abgelehnt wird (LFH-795)', async () => {
    const onSenden = vi.fn(() => Promise.reject(new Error('413')));
    renderMitProviders(<NachrichtEingabe onSenden={onSenden} senden={false} />);
    const feld = screen.getByPlaceholderText('Nachricht…');
    await userEvent.type(feld, 'Lagebild');
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await userEvent.upload(input, new File(['PDF'], 'lage.pdf', { type: 'application/pdf' }));
    await userEvent.click(screen.getByRole('button', { name: 'Senden' }));
    await waitFor(() => expect(onSenden).toHaveBeenCalledTimes(1));
    expect(feld).toHaveValue('Lagebild');
    expect(screen.getByTitle('lage.pdf')).toBeInTheDocument();
  });

  it('sendet nicht doppelt, solange das Senden läuft (LFH-795)', async () => {
    // Der Text bleibt bis zum Erfolg stehen; ein zweites Enter darf ihn nicht erneut schicken.
    let erfuellen!: () => void;
    const onSenden = vi.fn(() => new Promise<void>((r) => (erfuellen = r)));
    renderMitProviders(<NachrichtEingabe onSenden={onSenden} senden={false} />);
    const feld = screen.getByPlaceholderText('Nachricht…');
    await userEvent.type(feld, 'Lagebild{Enter}');
    await userEvent.type(feld, '{Enter}');
    expect(onSenden).toHaveBeenCalledTimes(1);
    await act(async () => erfuellen());
    expect(feld).toHaveValue('');
  });

  it('verwirft keinen Nachtrag, der während des Sendens dazukam (LFH-795)', async () => {
    // Eine langsame Antwort hält das Senden offen; wer währenddessen weiterschreibt oder anhängt,
    // darf das nach dem Erfolg nicht verlieren. Geleert wird nur, was gesendet wurde.
    let erfuellen!: () => void;
    const onSenden = vi.fn(() => new Promise<void>((r) => (erfuellen = r)));
    renderMitProviders(<NachrichtEingabe onSenden={onSenden} senden={false} />);
    const feld = screen.getByPlaceholderText('Nachricht…');
    // rc-upload ersetzt sein Datei-Input nach jeder Wahl, deshalb je Upload neu abfragen.
    const dateiInput = () => document.querySelector('input[type="file"]') as HTMLInputElement;
    await userEvent.type(feld, 'A');
    await userEvent.upload(dateiInput(), new File(['1'], 'lage.pdf', { type: 'application/pdf' }));
    await userEvent.click(screen.getByRole('button', { name: 'Senden' }));
    await userEvent.type(feld, ', Nachtrag');
    await userEvent.upload(dateiInput(), new File(['2'], 'foto.jpg', { type: 'image/jpeg' }));
    expect(await screen.findByTitle('foto.jpg')).toBeInTheDocument();
    await act(async () => erfuellen());
    expect(feld).toHaveValue('A, Nachtrag');
    await waitFor(() => expect(screen.queryByTitle('lage.pdf')).not.toBeInTheDocument());
    expect(screen.getByTitle('foto.jpg')).toBeInTheDocument();
  });

  it('sendet nicht bei leerem Text ohne Anhang', async () => {
    const onSenden = vi.fn();
    renderMitProviders(<NachrichtEingabe onSenden={onSenden} senden={false} />);
    await userEvent.click(screen.getByRole('button', { name: 'Senden' }));
    expect(onSenden).not.toHaveBeenCalled();
  });

  it('sendet einen Anhang auch ohne Text mit', async () => {
    const onSenden = vi.fn();
    renderMitProviders(<NachrichtEingabe onSenden={onSenden} senden={false} />);
    const datei = new File(['PDF'], 'lage.pdf', { type: 'application/pdf' });
    // Upload-Komponente rendert ein verstecktes file-input.
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await userEvent.upload(input, datei);
    await userEvent.click(screen.getByRole('button', { name: 'Senden' }));
    expect(onSenden).toHaveBeenCalledTimes(1);
    const [text, dateien] = onSenden.mock.calls[0];
    expect(text).toBe('');
    expect(dateien).toHaveLength(1);
    expect((dateien[0] as File).name).toBe('lage.pdf');
  });

  it('macht den Dateinamen eines Anhangs ohne Vorschau nicht zum Tab-Stopp (LFH-657)', async () => {
    // Wie im `DateiFeld`: ohne `onPreview` bedient der Name nichts, also kein Tab-Stopp.
    renderMitProviders(<NachrichtEingabe onSenden={vi.fn()} senden={false} />);
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await userEvent.upload(input, new File(['PDF'], 'lage.pdf', { type: 'application/pdf' }));
    const liste = document.querySelector<HTMLElement>('.ant-upload-list')!;
    const name = await within(liste).findByTitle('lage.pdf');
    expect(name).not.toHaveAttribute('role');
    expect(name).not.toHaveAttribute('tabindex');
  });
});

describe('NachrichtEingabe — Eingabegrenze (LFH-937)', () => {
  it('zählt ab 80 %; über 20 000 Zeichen bleibt der Text stehen und geht nicht hinaus', async () => {
    const onSenden = vi.fn().mockResolvedValue(undefined);
    renderMitProviders(<NachrichtEingabe onSenden={onSenden} senden={false} />);
    const feld = screen.getByPlaceholderText('Nachricht…');
    expect(feld).not.toHaveAttribute('maxlength');
    fireEvent.change(feld, { target: { value: 'n'.repeat(16_000) } });
    expect(screen.getByText('16.000 / 20.000')).toBeInTheDocument();
    fireEvent.change(feld, { target: { value: 'n'.repeat(20_001) } });
    expect(screen.getByText('20.001 / 20.000 · zu lang')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Senden' })).toBeDisabled();
    fireEvent.keyDown(feld, { key: 'Enter', code: 'Enter', keyCode: 13 });
    expect(onSenden).not.toHaveBeenCalled();
    expect(feld).toHaveValue('n'.repeat(20_001));
  });

  it('zeigt den Stand der Anhang-Übertragung (LFH-1021)', () => {
    renderMitProviders(
      <NachrichtEingabe
        onSenden={vi.fn()}
        senden
        fortschritt={{ phase: 'senden', anteil: 0.62 }}
      />,
    );
    expect(
      screen.getByRole('progressbar', { name: 'Wird hochgeladen · 62 %' }),
    ).toBeInTheDocument();
  });

  it('ohne Übertragung und ohne Fehler weder Balken noch Alarm', () => {
    renderMitProviders(<NachrichtEingabe onSenden={vi.fn()} senden={false} />);
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('sendeFehlerKopf (LFH-1021)', () => {
  it('nach dem letzten Byte ohne Antwort: unklar, nicht „nicht gesendet“', () => {
    expect(sendeFehlerKopf(new AusgangUnbekannt())).toEqual({
      titel: 'Senden unklar',
      fallback: expect.stringMatching(/unklar/),
    });
  });

  it('vor dem letzten Byte: nicht gesendet, nicht abgeschickt', () => {
    expect(sendeFehlerKopf(new NetzFehler())).toEqual({
      titel: 'Nicht gesendet',
      fallback: expect.stringMatching(/NICHT abgeschickt/),
    });
  });

  it('eine Ablehnung des Servers trägt dessen Meldung', () => {
    expect(sendeFehlerKopf(new ApiError(413, 'Zu groß'))).toEqual({ titel: 'Nicht gesendet' });
  });
});

describe('NachrichtEingabe — Erwähnungen (LLH-1220)', () => {
  // jsdom kennt kein `scrollIntoView`; die Auswahl holt damit den aktiven Vorschlag in den Blick.
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
  });

  const vorschlaege: ErwaehnungVorschlag[] = [
    { wert: 'S4', label: 'S4 – Versorgung', erwaehnung: { funktion: 's4' } },
    { wert: 'Bert Brandt', label: 'Bert Brandt · S2 Lage', erwaehnung: { benutzer_id: 12 } },
  ];

  it('schlägt nach @ besetzte Funktionen und Mitglieder vor und sendet die Erwähnten mit', async () => {
    const onSenden = vi.fn().mockResolvedValue(undefined);
    renderMitProviders(
      <NachrichtEingabe onSenden={onSenden} senden={false} vorschlaege={vorschlaege} />,
    );
    const feld = screen.getByPlaceholderText('Nachricht…');
    await userEvent.type(feld, '@');
    expect(await screen.findByText('S4 – Versorgung')).toBeInTheDocument();
    expect(screen.getByText('Bert Brandt · S2 Lage')).toBeInTheDocument();
    await userEvent.click(screen.getByText('S4 – Versorgung'));
    expect(feld).toHaveValue('@S4 ');
    await userEvent.type(feld, 'bitte Verpflegung klären');
    await userEvent.click(screen.getByRole('button', { name: 'Senden' }));
    expect(onSenden).toHaveBeenCalledWith('@S4 bitte Verpflegung klären', [], [{ funktion: 's4' }]);
  });

  it('Enter bei offener Auswahl übernimmt den Vorschlag und sendet nicht', async () => {
    const onSenden = vi.fn().mockResolvedValue(undefined);
    renderMitProviders(
      <NachrichtEingabe onSenden={onSenden} senden={false} vorschlaege={vorschlaege} />,
    );
    const feld = screen.getByPlaceholderText('Nachricht…');
    await userEvent.type(feld, '@Ber');
    expect(await screen.findByText('Bert Brandt · S2 Lage')).toBeInTheDocument();
    // rc-mentions liest `which`; userEvent setzt es nicht.
    const enter = () =>
      fireEvent.keyDown(feld, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13 });
    enter();
    expect(onSenden).not.toHaveBeenCalled();
    expect(feld).toHaveValue('@Bert Brandt ');
    enter();
    await waitFor(() => expect(onSenden).toHaveBeenCalledTimes(1));
    expect(onSenden).toHaveBeenCalledWith('@Bert Brandt', [], [{ benutzer_id: 12 }]);
  });

  it('eine Nachricht ohne @ erwähnt niemanden', async () => {
    const onSenden = vi.fn().mockResolvedValue(undefined);
    renderMitProviders(
      <NachrichtEingabe onSenden={onSenden} senden={false} vorschlaege={vorschlaege} />,
    );
    await userEvent.type(screen.getByPlaceholderText('Nachricht…'), 'S4 bitte melden{Enter}');
    expect(onSenden).toHaveBeenCalledWith('S4 bitte melden', [], []);
  });

  it('ein von Hand getipptes @S4 ohne Auswahl erwähnt niemanden (kein Rückschluss vom Text)', async () => {
    const onSenden = vi.fn().mockResolvedValue(undefined);
    renderMitProviders(
      <NachrichtEingabe onSenden={onSenden} senden={false} vorschlaege={vorschlaege} />,
    );
    const feld = screen.getByPlaceholderText('Nachricht…');
    fireEvent.change(feld, { target: { value: '@S4 bitte' } });
    await userEvent.click(screen.getByRole('button', { name: 'Senden' }));
    expect(onSenden).toHaveBeenCalledWith('@S4 bitte', [], []);
  });

  it('ein gewählter, dann gelöschter Name ist nicht mehr erwähnt', async () => {
    const onSenden = vi.fn().mockResolvedValue(undefined);
    renderMitProviders(
      <NachrichtEingabe onSenden={onSenden} senden={false} vorschlaege={vorschlaege} />,
    );
    const feld = screen.getByPlaceholderText('Nachricht…');
    await userEvent.type(feld, '@S');
    await userEvent.click(await screen.findByText('S4 – Versorgung'));
    fireEvent.change(feld, { target: { value: 'doch nicht' } });
    await userEvent.click(screen.getByRole('button', { name: 'Senden' }));
    expect(onSenden).toHaveBeenCalledWith('doch nicht', [], []);
  });

  it(`über ${ERWAEHNUNGEN_MAX} Erwähnungen sperrt das Senden, der Text bleibt`, async () => {
    const viele: ErwaehnungVorschlag[] = Array.from({ length: ERWAEHNUNGEN_MAX + 1 }, (_, i) => ({
      wert: `X${i}y`,
      label: `X${i}y`,
      erwaehnung: { benutzer_id: i + 1 },
    }));
    const onSenden = vi.fn();
    renderMitProviders(<NachrichtEingabe onSenden={onSenden} senden={false} vorschlaege={viele} />);
    const feld = screen.getByPlaceholderText('Nachricht…');
    for (const v of viele) {
      await userEvent.type(feld, '@');
      await userEvent.click(await screen.findByRole('menuitem', { name: v.wert }));
    }
    expect(
      screen.getByText(`${ERWAEHNUNGEN_MAX + 1} / ${ERWAEHNUNGEN_MAX} Erwähnungen · zu viele`),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Senden' })).toBeDisabled();
    fireEvent.keyDown(feld, { key: 'Enter', code: 'Enter', keyCode: 13 });
    expect(onSenden).not.toHaveBeenCalled();
    expect(feld).toHaveValue(viele.map((v) => `@${v.wert} `).join(''));
  }, 30_000);
  // LLH-2195 (GER-08): der Server nimmt höchstens so viele Anhänge je Nachricht wie ein
  // ETB-Eintrag tragen kann; darüber sperrt das Senden, die Auswahl bleibt stehen.
  it(`über ${ETB_ANHAENGE_MAX} Anhänge sperrt das Senden, die Anhänge bleiben`, async () => {
    const onSenden = vi.fn();
    renderMitProviders(<NachrichtEingabe onSenden={onSenden} senden={false} />);
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const viele = Array.from(
      { length: ETB_ANHAENGE_MAX + 1 },
      (_, i) => new File([String(i)], `foto${i}.jpg`, { type: 'image/jpeg' }),
    );
    await userEvent.upload(input, viele);

    expect(
      screen.getByText(`${ETB_ANHAENGE_MAX + 1} / ${ETB_ANHAENGE_MAX} Anhänge · zu viele`),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Senden' })).toBeDisabled();
    const feld = screen.getByPlaceholderText('Nachricht…');
    fireEvent.keyDown(feld, { key: 'Enter', code: 'Enter', keyCode: 13 });
    expect(onSenden).not.toHaveBeenCalled();
    expect(screen.getByText(`foto${ETB_ANHAENGE_MAX}.jpg`)).toBeInTheDocument();
  });

  it(`genau ${ETB_ANHAENGE_MAX} Anhänge gehen hinaus`, async () => {
    const onSenden = vi.fn();
    renderMitProviders(<NachrichtEingabe onSenden={onSenden} senden={false} />);
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await userEvent.upload(
      input,
      Array.from(
        { length: ETB_ANHAENGE_MAX },
        (_, i) => new File([String(i)], `foto${i}.jpg`, { type: 'image/jpeg' }),
      ),
    );
    expect(screen.queryByText(/Anhänge · zu viele/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Senden' }));
    expect(onSenden).toHaveBeenCalledTimes(1);
    expect(onSenden.mock.calls[0][1]).toHaveLength(ETB_ANHAENGE_MAX);
  });
});
