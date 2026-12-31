import { http, HttpResponse } from 'msw';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import type { NeuerEintrag } from '../../api/etb';
import { meHandler, server } from '../../test/server';
import { renderMitProviders } from '../../test/utils';
import { entwuerfeLeerenFuerTests, entwurfSpeichern } from './entwurfStore';
import EtbEntwurfsTabs from './EtbEntwurfsTabs';
import { isUnterwegs } from './unterwegs';
import { benutzerFixture, einsatzFixture } from '../../test/fixtures';
import { rufnameZugriff } from '../../test/standardRufname';
import type { EtbEntwurf } from './entwurfModell';

const ich = benutzerFixture();
beforeEach(async () => {
  await entwuerfeLeerenFuerTests();
  localStorage.clear();
  server.use(
    meHandler(ich),
    http.get('/api/incidents/:id/vehicles', () => HttpResponse.json([])),
    http.get('/api/incidents/:id/units', () => HttpResponse.json([])),
  );
});
const props = (erfassen: (e: NeuerEintrag) => Promise<void>) => ({
  einsatzId: 7,
  erfassen,
  bausteine: [],
  einsatz: einsatzFixture({ id: 7, bezeichnung: 'Test' }),
  werteBehalten: false,
  onWerteBehaltenChange: vi.fn(),
  rufname: rufnameZugriff(),
});
const entwurf = (id: string, inhalt: string, n: number): EtbEntwurf => ({
  id,
  benutzer_id: ich.id,
  einsatz_id: 7,
  inhalt,
  typ: 'meldung',
  von: 'Florian 3',
  an: 'EL',
  fassung: `f-${id}`,
  erstellt_at: `2026-06-22T10:00:0${n}.000Z`,
  geaendert_at: `2026-06-22T10:00:0${n}.000Z`,
});
const feld = () => screen.getByPlaceholderText(/Inhalt/) as HTMLTextAreaElement;
const tab = (name: RegExp) => screen.getByRole('tab', { name });
const pause = (ms = 60) => act(() => new Promise((r) => setTimeout(r, ms)));
function upload() {
  const s = { freigeben: () => {} };
  server.use(
    http.post(
      '/api/incidents/7/etb/attachments',
      () =>
        new Promise<Response>((r) => {
          s.freigeben = () =>
            r(
              HttpResponse.json(
                [
                  {
                    id: 41,
                    einsatz_id: 7,
                    dateiname: 'foto.jpg',
                    mime: 'image/jpeg',
                    groesse: 1,
                    hochgeladen_von: 1,
                    erstellt_at: '2026-09-25 10:00:00',
                  },
                ],
                { status: 201 },
              ),
            );
        }),
    ),
  );
  return s;
}
async function chooseFoto() {
  await userEvent.click(screen.getByRole('button', { name: 'Anhang' }));
  const eingabe = document.querySelector<HTMLInputElement>('input[type=file]')!;
  await userEvent.upload(eingabe, new File(['x'], 'foto.jpg', { type: 'image/jpeg' }));
}

it('eine Fassung aus dem zweiten Fenster lässt sich auch nach zwei Ablehnungen noch senden', async () => {
  await entwurfSpeichern(entwurf('x', 'Damm', 1));
  const erfassen = vi
    .fn<(e: NeuerEintrag) => Promise<void>>()
    .mockImplementation(
      () =>
        new Promise((_, r) =>
          setTimeout(() => r(new ApiError(409, 'Einsatz ist abgeschlossen')), 20),
        ),
    );
  renderMitProviders(<EtbEntwurfsTabs {...props(erfassen)} />);
  await waitFor(() => expect(feld()).toHaveValue('Damm'));
  // anderes Fenster schreibt weiter
  await entwurfSpeichern({ ...entwurf('x', 'Damm bei km 4 gebrochen', 2), fassung: 'dort' });
  await userEvent.click(feld());
  await userEvent.keyboard('{Enter}');
  await waitFor(() => expect(erfassen).toHaveBeenCalledTimes(1));
  const t = await screen.findByRole('tab', { name: /km 4/ });
  await pause();
  expect(isUnterwegs('x')).toBe(false);
  // Nun diesen senden, wieder abgelehnt.
  await userEvent.click(t);
  await waitFor(() => expect(feld()).toHaveValue('Damm bei km 4 gebrochen'));
  erfassen.mockImplementation(
    () => new Promise((_, r) => setTimeout(() => r(new ApiError(403, 'Keine Berechtigung')), 20)),
  );
  await userEvent.click(feld());
  await userEvent.keyboard('{Enter}');
  await waitFor(() => expect(erfassen).toHaveBeenCalledTimes(2));
  await pause(100);
  expect(isUnterwegs('x')).toBe(false);
});

it('ist die Datei oben, bleibt der Entwurf offen, in dem gerade jemand schreibt', async () => {
  const s = upload();
  await entwurfSpeichern(entwurf('a', 'Alpha', 1));
  await entwurfSpeichern(entwurf('b', 'Bravo fertig bis auf', 2));
  await entwurfSpeichern(entwurf('x', 'Foto', 3));
  localStorage.setItem(`etb-entwurf-aktiv-${ich.id}-7`, 'x');
  const erfassen = vi.fn<(e: NeuerEintrag) => Promise<void>>().mockResolvedValue(undefined);
  renderMitProviders(<EtbEntwurfsTabs {...props(erfassen)} />);
  await waitFor(() => expect(feld()).toHaveValue('Foto'));
  await chooseFoto();
  await userEvent.click(feld());
  await userEvent.keyboard('{Enter}');
  await screen.findByText('Lädt hoch (1/1) …');
  await userEvent.click(tab(/Alpha/));
  await waitFor(() => expect(feld()).toHaveValue('Alpha'));
  await userEvent.click(feld());
  await userEvent.keyboard(' wird');
  await act(async () => s.freigeben());
  await waitFor(() => expect(erfassen).toHaveBeenCalledTimes(1));
  await pause();
  await userEvent.keyboard(' geräumt{Enter}');
  await pause();
  expect(erfassen.mock.calls.map((c) => c[0].inhalt)).toEqual(['Foto', 'Alpha wird geräumt']);
});

it('ist die Datei oben, öffnet sich kein Entwurf, der inzwischen eingetragen ist', async () => {
  const s = upload();
  await entwurfSpeichern(entwurf('a', 'Alpha', 1));
  await entwurfSpeichern(entwurf('x', 'Foto', 3));
  localStorage.setItem(`etb-entwurf-aktiv-${ich.id}-7`, 'x');
  const erfassen = vi.fn<(e: NeuerEintrag) => Promise<void>>().mockResolvedValue(undefined);
  renderMitProviders(<EtbEntwurfsTabs {...props(erfassen)} />);
  await waitFor(() => expect(feld()).toHaveValue('Foto'));
  await chooseFoto();
  await userEvent.click(feld());
  await userEvent.keyboard('{Enter}');
  await screen.findByText('Lädt hoch (1/1) …');
  await userEvent.click(tab(/Alpha/));
  await waitFor(() => expect(feld()).toHaveValue('Alpha'));
  await userEvent.click(feld());
  await userEvent.keyboard('{Enter}');
  await waitFor(() => expect(erfassen).toHaveBeenCalledTimes(1));
  await pause();
  await act(async () => s.freigeben());
  await waitFor(() => expect(erfassen).toHaveBeenCalledTimes(2));
  await pause(100);
  expect(screen.queryByPlaceholderText(/Inhalt/)).not.toBeNull();
});

it('wer beim Hochladen einen weiteren Entwurf beginnt, schreibt seinen Satz darin zu Ende', async () => {
  const s = upload();
  await entwurfSpeichern(entwurf('x', 'Foto', 3));
  const erfassen = vi.fn<(e: NeuerEintrag) => Promise<void>>().mockResolvedValue(undefined);
  renderMitProviders(<EtbEntwurfsTabs {...props(erfassen)} werteBehalten />);
  await waitFor(() => expect(feld()).toHaveValue('Foto'));
  await chooseFoto();
  await userEvent.click(feld());
  await userEvent.keyboard('{Enter}');
  await screen.findByText('Lädt hoch (1/1) …');
  await userEvent.click(screen.getByRole('button', { name: '+ weiterer Entwurf' }));
  await waitFor(() => expect(feld()).toHaveValue(''));
  await userEvent.click(feld());
  await userEvent.keyboard('Deich bei km 4 hält');
  await act(async () => s.freigeben());
  await waitFor(() => expect(erfassen).toHaveBeenCalledTimes(1));
  await pause();
  await userEvent.keyboard(' nicht mehr{Enter}');
  await pause();
  // Ein von Hand begonnener Entwurf hat noch kein „Von“: Er hält an, mit dem ganzen Satz.
  expect(erfassen).toHaveBeenCalledTimes(1);
  expect(feld()).toHaveValue('Deich bei km 4 hält nicht mehr');
  await userEvent.type(screen.getByRole('combobox', { name: 'Von' }), 'EA Nord');
  await userEvent.type(screen.getByRole('combobox', { name: 'An' }), 'EL');
  await userEvent.click(feld());
  await userEvent.keyboard('{Enter}');
  await waitFor(() =>
    expect(erfassen.mock.calls.map((c) => c[0].inhalt)).toEqual([
      'Foto',
      'Deich bei km 4 hält nicht mehr',
    ]),
  );
});
