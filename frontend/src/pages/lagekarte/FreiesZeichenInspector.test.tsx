import { beforeEach, describe, it, expect, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { meHandler, server } from '../../test/server';
import { adminFixture, benutzerFixture } from '../../test/fixtures';
import type { ZeichenBegriff } from '../../api/types';
import { leseEntwurf, mitDetail, zeichenName } from './zeichenWahl';
import userEvent from '@testing-library/user-event';
import { offeneRueckfrage } from '../../test/rueckfrage';
import { renderMitProviders } from '../../test/utils';
import type { FreiesZeichen } from '../../api/types';
import { ConfigProvider, theme } from 'antd';
import FreiesZeichenInspector, { type FreiesZeichenInspectorProps } from './FreiesZeichenInspector';
import { parseAnySpec, serializeAnySpec } from '@einsatzzeichen/core/exact';
import { PALETTE, type AnySpec } from '@einsatzzeichen/schema';
import { FREIES_ZEICHEN_TINTE } from './marker';
import { antdToken, farbenDunkel } from '../../theme/tokens';
import type { FreiesZeichenPatch } from '../../api/types';
import { katalogEintraegeZu, wortkatalog } from '../../zeichen/wortkatalog';
import { heftAn, isAngeheftet, loadAngeheftet } from './angeheftet';

/** Die Zeichenbeschreibung eines Wortkatalog-Eintrags. */
const katalogSpec = (id: string) => wortkatalog().find((e) => e.id === id)!.zeichenSpec;
const katalog = (id: string): AnySpec => parseAnySpec(katalogSpec(id));

/** Ein Altzeichen (Altfelder, kein `zeichen_spec`), wie es ein Lage-Snapshot von vor LFH-836 trägt. */
const basis: FreiesZeichen = {
  id: 42,
  einsatz_id: 1,
  lat: 50.1,
  lon: 8.6,
  grundzeichen: 'taktische-formation',
  organisation: 'feuerwehr',
  fachaufgabe: 'brandbekaempfung',
  symbol: null,
  einheit: 'zug',
  funktion: null,
  farbe: '#ff0000',
  label: 'Zug 1',
  erstellt_von: 1,
  erstellt_at: '',
  geaendert_at: '',
};

const OHNE_ALTFELDER = {
  grundzeichen: null,
  organisation: null,
  fachaufgabe: null,
  symbol: null,
  einheit: null,
  funktion: null,
  farbe: null,
};

/** Ein Zeichen mit `zeichen_spec`, wie es ein neuer Client speichert. */
const specZeile = (spec: AnySpec, rest: Partial<FreiesZeichen> = {}): FreiesZeichen => ({
  ...basis,
  ...OHNE_ALTFELDER,
  zeichen_spec: serializeAnySpec(spec),
  ...rest,
});

/** Der Stand nach dem eigenen PATCH: der Server schreibt die Spec und leert die Altspalten. */
const nachPatch = (gesendet: FreiesZeichenPatch, geaendert_at: string): FreiesZeichen => ({
  ...basis,
  ...OHNE_ALTFELDER,
  ...gesendet,
  geaendert_at,
});

/** Die Zeichenbeschreibung eines gesendeten PATCH. */
const gesendeteSpec = (aufruf: FreiesZeichenPatch): AnySpec => {
  if (!aufruf.zeichen_spec) throw new Error('PATCH ohne zeichen_spec');
  return parseAnySpec(aufruf.zeichen_spec);
};

function renderInspector(
  opts: {
    zeichen?: FreiesZeichen;
    darfSchreiben?: boolean;
    onAendern?: FreiesZeichenInspectorProps['onAendern'];
    onLoeschen?: FreiesZeichenInspectorProps['onLoeschen'];
  } = {},
) {
  const onAendern = opts.onAendern ?? vi.fn<FreiesZeichenInspectorProps['onAendern']>();
  const onLoeschen = opts.onLoeschen ?? vi.fn<FreiesZeichenInspectorProps['onLoeschen']>();
  const element = (zeichen: FreiesZeichen) => (
    <FreiesZeichenInspector
      zeichen={zeichen}
      darfSchreiben={opts.darfSchreiben ?? true}
      onSchliessen={() => {}}
      onAendern={onAendern}
      onLoeschen={onLoeschen}
      ansichten={[]}
      onVerschieben={() => {}}
    />
  );
  const ergebnis = renderMitProviders(element(opts.zeichen ?? basis));
  /** Neuer Serverstand, wie ihn die Live-Invalidierung bringt (gleiche `id`, kein Remount). */
  const serverstand = (zeichen: FreiesZeichen) => ergebnis.rerender(element(zeichen));
  return { onAendern, onLoeschen, serverstand, unmount: ergebnis.unmount };
}

describe('FreiesZeichenInspector — zwischenzeitlich geändert (LLH-2745)', () => {
  // Mutationsprobe: ohne die Bezeichnung beim ersten Tastendruck ginge der fremde Name „Fremd“ als
  // Altwert mit, und das fremde Umbenennen bliebe still überschrieben.
  it('vergleicht die Bezeichnung mit dem Stand beim ersten Tastendruck', async () => {
    const onAendern = vi.fn<FreiesZeichenInspectorProps['onAendern']>(() =>
      Promise.resolve('gespeichert'),
    );
    const { serverstand } = renderInspector({ onAendern });
    const feld = screen.getByLabelText('Bezeichnung');
    fireEvent.change(feld, { target: { value: 'Zug 7' } });
    serverstand({ ...basis, label: 'Fremd' });
    fireEvent.blur(feld);
    expect(onAendern).toHaveBeenCalledWith(
      { label: 'Zug 7' },
      expect.objectContaining({ id: basis.id, label: 'Zug 1' }),
    );
  });

  it('Escape an der Rückfrage lässt die getippte Bezeichnung stehen', async () => {
    const onAendern = vi.fn<FreiesZeichenInspectorProps['onAendern']>(() =>
      Promise.resolve('offen'),
    );
    const { serverstand } = renderInspector({ onAendern });
    const feld = screen.getByLabelText('Bezeichnung');
    fireEvent.change(feld, { target: { value: 'Zug 7' } });
    serverstand({ ...basis, label: 'Fremd' });
    fireEvent.blur(feld);
    await waitFor(() => expect(onAendern).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(feld).toHaveValue('Zug 7'));
    // Der nächste Blur fragt wieder, gegen denselben gesehenen Stand.
    fireEvent.blur(feld);
    expect(onAendern).toHaveBeenLastCalledWith(
      { label: 'Zug 7' },
      expect.objectContaining({ label: 'Zug 1' }),
    );
  });

  it('„Verwerfen und neu laden“ zeigt den frischen Stand', async () => {
    let entscheide: ((e: 'verworfen') => void) | undefined;
    const onAendern = vi.fn<FreiesZeichenInspectorProps['onAendern']>(
      () =>
        new Promise((resolve) => {
          entscheide = resolve;
        }),
    );
    const { serverstand } = renderInspector({ onAendern });
    const feld = screen.getByLabelText('Bezeichnung');
    fireEvent.change(feld, { target: { value: 'Zug 7' } });
    fireEvent.blur(feld);
    serverstand({ ...basis, label: 'Fremd' });
    await act(async () => entscheide?.('verworfen'));
    expect(feld).toHaveValue('Fremd');
  });
});

describe('FreiesZeichenInspector — Auswahl danach (LLH-2577)', () => {
  it('Bezeichnung und Organisation stehen offen, ohne Aufklappen', () => {
    renderInspector();
    expect(screen.getByLabelText('Bezeichnung')).toHaveValue('Zug 1');
    const org = screen.getByRole('radiogroup', { name: 'Organisation' });
    const namen = within(org)
      .getAllByRole('radio')
      .map((r) => r.textContent);
    expect(namen).toEqual(['Feuerwehr', 'THW', 'Polizei', 'Hilfsorganisation', 'keine']);
    expect(within(org).getByRole('radio', { name: 'Feuerwehr' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    // Der Zeichen-Picker (Grundzeichen-Raster, „Details“) steht nicht mehr in der Auswahl.
    expect(screen.queryByRole('radiogroup', { name: 'Grundzeichen' })).toBeNull();
  });

  it('nimmt dem Kartenklick nicht den Fokus', () => {
    renderInspector();
    expect(document.body).toHaveFocus();
  });

  it('ein Tipp auf eine Organisation schreibt sofort, mit der Bezeichnung', () => {
    const { onAendern } = renderInspector({ zeichen: specZeile(katalog('rtw')) });
    fireEvent.click(screen.getByRole('radio', { name: 'Feuerwehr' }));
    expect(onAendern).toHaveBeenCalledTimes(1);
    const gesendet = vi.mocked(onAendern).mock.calls[0][0];
    expect(gesendet.label).toBe('Zug 1');
    expect(gesendeteSpec(gesendet)).toMatchObject({ organization: 'feuerwehr' });
    expect(screen.getByRole('radio', { name: 'Feuerwehr' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  it('„keine“ nimmt die Organisation weg', () => {
    const { onAendern } = renderInspector();
    fireEvent.click(screen.getByRole('radio', { name: 'keine' }));
    const gesendet = vi.mocked(onAendern).mock.calls[0][0];
    expect(gesendeteSpec(gesendet)).not.toHaveProperty('organization');
  });

  it('die übrigen Organisationen stehen unter „Weitere …“', () => {
    renderInspector({ zeichen: specZeile({ kind: 'formation', organization: 'bundeswehr' }) });
    expect(screen.getByRole('combobox', { name: 'Weitere Organisationen' })).toBeInTheDocument();
    // Eine Organisation von dort wählt kein Segment.
    for (const r of screen.getAllByRole('radio')) {
      expect(r).toHaveAttribute('aria-checked', 'false');
    }
  });

  it('ein Zeichen ohne Organisation (Bereitstellungsraum) zeigt keine Reihe', () => {
    renderInspector({ zeichen: specZeile(katalog('br')) });
    expect(screen.queryByRole('radiogroup', { name: 'Organisation' })).toBeNull();
  });

  it('ohne Bezeichnung: Titel aus dem Wortkatalog, Kürzel als Platzhalter, Zeitpunkt darunter', async () => {
    renderInspector({
      zeichen: specZeile(katalog('nef'), { label: null, erstellt_at: new Date().toISOString() }),
    });
    expect(screen.getByRole('heading', { name: 'Notarzteinsatzfahrzeug' })).toBeInTheDocument();
    expect(screen.getByLabelText('Bezeichnung')).toHaveAttribute('placeholder', 'NEF');
    expect(screen.getByText(/^gesetzt \d{2}:?\d{2}$/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Löschen' }));
    expect(await offeneRueckfrage()).toHaveTextContent('„Notarzteinsatzfahrzeug“ löschen?');
  });

  it('mit Bezeichnung nennt die Unterzeile den Namen des Zeichens', () => {
    renderInspector({ zeichen: specZeile(katalog('nef'), { label: 'NEF 1' }) });
    expect(screen.getByRole('heading', { name: 'NEF 1' })).toBeInTheDocument();
    expect(screen.getByText('Notarzteinsatzfahrzeug')).toBeInTheDocument();
  });

  // Das Zeichen wird hart gelöscht — Rückfrage mit rotem OK-Knopf, die das Zeichen beim Namen
  // nennt.
  it('„Löschen" fragt erst nach und löscht erst auf Bestätigung, genau einmal', async () => {
    const { onLoeschen } = renderInspector();
    // Auslöser und OK heißen beide „Löschen", und die Rückfrage bleibt in jsdom im Baum — also den
    // Auslöser vorher greifen.
    const ausloeser = screen.getByRole('button', { name: 'Löschen' });
    await userEvent.click(ausloeser);

    const rueckfrage = await offeneRueckfrage();
    expect(onLoeschen).not.toHaveBeenCalled();
    expect(rueckfrage).toHaveTextContent('„Zug 1“ löschen?');
    const ok = within(rueckfrage).getByRole('button', { name: 'Löschen' });
    expect(ok).toHaveClass('ant-btn-dangerous');

    await userEvent.click(within(rueckfrage).getByRole('button', { name: 'Abbrechen' }));
    expect(onLoeschen).not.toHaveBeenCalled();

    await userEvent.click(ausloeser);
    await userEvent.click(
      within(await offeneRueckfrage()).getByRole('button', { name: 'Löschen' }),
    );
    expect(onLoeschen).toHaveBeenCalledTimes(1);
  });

  it('zeigt KEINEN „Im Fach-Modul öffnen"-Link', () => {
    renderInspector();
    expect(screen.queryByText(/Fach-Modul/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('read-only (darfSchreiben=false): keine Edit-Controls, zeigt die Werte', () => {
    renderInspector({ darfSchreiben: false });
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Löschen' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Anheften' })).not.toBeInTheDocument();
    // Werte als Text, aus der wirksamen Zeichenbeschreibung.
    expect(screen.getByText('Taktische Formation')).toBeInTheDocument();
    expect(screen.getByText('Feuerwehr')).toBeInTheDocument();
    expect(screen.getByText('Zug')).toBeInTheDocument();
  });
});

describe('FreiesZeichenInspector — Bezeichnung', () => {
  it('schreibt beim bloßen Öffnen und Verlassen nichts', () => {
    const { onAendern, unmount } = renderInspector();
    const feld = screen.getByLabelText('Bezeichnung');
    fireEvent.focus(feld);
    fireEvent.blur(feld);
    unmount();
    expect(onAendern).not.toHaveBeenCalled();
  });

  it('eine getippte Bezeichnung geht beim Verlassen raus, getrimmt', () => {
    const { onAendern } = renderInspector({ zeichen: specZeile(katalog('rtw')) });
    const feld = screen.getByLabelText('Bezeichnung');
    fireEvent.change(feld, { target: { value: ' RTW 83-1 ' } });
    expect(onAendern).not.toHaveBeenCalled();
    fireEvent.blur(feld);
    expect(onAendern).toHaveBeenCalledTimes(1);
    expect(onAendern).toHaveBeenCalledWith({ label: 'RTW 83-1' }, expect.anything());
  });

  it('Enter übernimmt den Wortlaut; das Verlassen danach schreibt nicht noch einmal', async () => {
    const { onAendern } = renderInspector();
    const feld = screen.getByLabelText('Bezeichnung');
    await userEvent.clear(feld);
    await userEvent.type(feld, 'Zug 3');
    await userEvent.keyboard('{Enter}');
    expect(onAendern).toHaveBeenCalledTimes(1);
    expect(onAendern).toHaveBeenCalledWith(
      expect.objectContaining({ label: 'Zug 3' }),
      expect.anything(),
    );
    fireEvent.blur(feld);
    expect(onAendern).toHaveBeenCalledTimes(1);
    expect(feld).toHaveValue('Zug 3');
  });

  it('eine leere Bezeichnung entfernt sie', () => {
    const { onAendern } = renderInspector();
    const feld = screen.getByLabelText('Bezeichnung');
    fireEvent.change(feld, { target: { value: '  ' } });
    fireEvent.blur(feld);
    expect(onAendern).toHaveBeenCalledWith({ label: null }, expect.anything());
  });

  it('holt eine getippte Bezeichnung beim Abbau nach', () => {
    const { onAendern, unmount } = renderInspector();
    fireEvent.change(screen.getByLabelText('Bezeichnung'), { target: { value: 'Zug 4' } });
    unmount();
    expect(onAendern).toHaveBeenCalledWith({ label: 'Zug 4' }, expect.anything());
  });

  // „Bezeichnung" zeigt nach einer fremden Änderung nicht den alten Wortlaut und schreibt ihn beim
  // Verlassen nicht zurück.
  it('nach fremder Änderung: zeigt den neuen Wortlaut und schreibt beim Verlassen nichts', () => {
    const { onAendern, serverstand } = renderInspector();
    serverstand({ ...basis, label: 'Fremd', geaendert_at: 'x' });
    const feld = screen.getByLabelText('Bezeichnung');
    expect(feld).toHaveValue('Fremd');
    fireEvent.focus(feld);
    fireEvent.blur(feld);
    expect(onAendern).not.toHaveBeenCalled();
  });

  it('sendet eine eigene Änderung genau einmal, auch wenn der eigene Stand zurückkommt', () => {
    const { onAendern, serverstand } = renderInspector();
    fireEvent.click(screen.getByRole('radio', { name: 'THW' }));
    serverstand(nachPatch(vi.mocked(onAendern).mock.calls[0][0], 'y'));
    expect(screen.getByRole('radio', { name: 'THW' })).toHaveAttribute('aria-checked', 'true');
    expect(onAendern).toHaveBeenCalledTimes(1);
  });

  it('übernimmt eine fremde Organisation', () => {
    const { serverstand } = renderInspector({ zeichen: specZeile(katalog('rtw')) });
    serverstand(specZeile({ ...katalog('rtw'), organization: 'thw' } as AnySpec));
    expect(screen.getByRole('radio', { name: 'THW' })).toHaveAttribute('aria-checked', 'true');
  });

  // Nach „Löschen" holt der Abbau nichts nach — ein PATCH auf das gelöschte Zeichen endete in 404.
  it('„Löschen" verwirft eine getippte Bezeichnung, statt sie beim Abbau nachzuholen', () => {
    const { onAendern, onLoeschen, unmount } = renderInspector();
    const feld = screen.getByLabelText('Bezeichnung');
    fireEvent.change(feld, { target: { value: 'Weg' } });
    const loeschen = screen.getByRole('button', { name: 'Löschen' });
    // Im Browser verlässt der Weg zum Knopf erst das Feld; das speichert noch nicht.
    fireEvent.blur(feld, { relatedTarget: loeschen });
    expect(onAendern).not.toHaveBeenCalled();
    fireEvent.click(loeschen);
    const rueckfrage = document.querySelector<HTMLElement>('.ant-popconfirm');
    expect(rueckfrage).not.toBeNull();
    fireEvent.click(within(rueckfrage!).getByRole('button', { name: 'Löschen' }));
    expect(onLoeschen).toHaveBeenCalledTimes(1);
    unmount();
    expect(onAendern).not.toHaveBeenCalled();
  });
});

describe('FreiesZeichenInspector — Zeichen tauschen', () => {
  beforeEach(() => localStorage.clear());

  it('klappt die Schnellwahl in der Auswahl auf; eine Wahl ersetzt nur das Zeichen', async () => {
    const user = userEvent.setup();
    const { onAendern } = renderInspector({
      zeichen: specZeile(katalog('rtw'), { label: 'Wagen 1' }),
    });
    const knopf = screen.getByRole('button', { name: 'Zeichen tauschen …' });
    expect(knopf).toHaveAttribute('aria-expanded', 'false');
    await user.click(knopf);
    expect(knopf).toHaveAttribute('aria-expanded', 'true');
    const wahl = screen.getByRole('dialog', { name: 'Zeichen tauschen' });
    await user.type(within(wahl).getByRole('combobox', { name: 'Zeichen suchen' }), 'lf{Enter}');
    expect(onAendern).toHaveBeenCalledTimes(1);
    expect(onAendern).toHaveBeenCalledWith(
      { zeichen_spec: katalogSpec('lf'), label: 'Wagen 1' },
      expect.anything(),
    );
    expect(screen.queryByRole('dialog', { name: 'Zeichen tauschen' })).toBeNull();
  });

  it('„Eigenes Zeichen zusammensetzen …“ öffnet den Baukasten mit dem Zeichen als Vorlage', async () => {
    const user = userEvent.setup();
    const { onAendern } = renderInspector({
      zeichen: specZeile({ kind: 'formation', organization: 'feuerwehr', strength: 'zug' }),
    });
    await user.click(screen.getByRole('button', { name: 'Zeichen tauschen …' }));
    await user.click(screen.getByRole('button', { name: 'Eigenes Zeichen zusammensetzen …' }));
    const dialog = await screen.findByRole('dialog', { name: 'Eigenes Zeichen' });
    const wort = (gruppe: string, wortlaut: string) =>
      within(within(dialog).getByRole('radiogroup', { name: gruppe }))
        .getByText(wortlaut)
        .closest<HTMLElement>('[role="radio"]')!;
    expect(wort('Organisation', 'Feuerwehr')).toHaveAttribute('aria-checked', 'true');
    // Beim Tauschen ist „anheften“ nicht vorgewählt.
    expect(within(dialog).getByRole('checkbox', { name: /anheften/ })).not.toBeChecked();
    fireEvent.click(wort('Stärke', 'Gruppe'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Übernehmen' }));
    expect(onAendern).toHaveBeenCalledTimes(1);
    expect(gesendeteSpec(vi.mocked(onAendern).mock.calls[0][0])).toEqual({
      kind: 'formation',
      organization: 'feuerwehr',
      strength: 'gruppe',
    });
    expect(loadAngeheftet()).toEqual([]);
  });

  it('der Baukasten unverändert übernommen: nichts senden; mit Häkchen angeheftet', async () => {
    const user = userEvent.setup();
    const { onAendern } = renderInspector({ zeichen: specZeile({ kind: 'person' }) });
    await user.click(screen.getByRole('button', { name: 'Zeichen tauschen …' }));
    await user.click(screen.getByRole('button', { name: 'Eigenes Zeichen zusammensetzen …' }));
    const dialog = await screen.findByRole('dialog', { name: 'Eigenes Zeichen' });
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /anheften/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Übernehmen' }));
    expect(onAendern).not.toHaveBeenCalled();
    expect(isAngeheftet(serializeAnySpec({ kind: 'person' } as AnySpec))).toBe(true);
  });
});

describe('FreiesZeichenInspector — Anheften', () => {
  beforeEach(() => localStorage.clear());

  it('heftet an und löst wieder, mit Quittung', async () => {
    renderInspector({ zeichen: specZeile(katalog('rtw')) });
    fireEvent.click(screen.getByRole('button', { name: 'Anheften' }));
    expect(isAngeheftet(katalogSpec('rtw'))).toBe(true);
    const loesen = screen.getByRole('button', { name: 'Lösen' });
    expect(await screen.findByText(/RTW.* angeheftet/)).toBeInTheDocument();
    fireEvent.click(loesen);
    expect(isAngeheftet(katalogSpec('rtw'))).toBe(false);
    expect(screen.getByRole('button', { name: 'Anheften' })).toBeInTheDocument();
  });

  it('nennt am Knopf, wenn der Browserspeicher nicht schreibt, statt zu quittieren', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('voll', 'QuotaExceededError');
    });
    try {
      renderInspector({ zeichen: specZeile(katalog('rtw')) });
      fireEvent.click(screen.getByRole('button', { name: 'Anheften' }));
      expect(screen.getByRole('alert')).toHaveTextContent('Nicht angeheftet');
      expect(document.querySelector('.ant-message-notice')).toBeNull();
      expect(screen.getByRole('button', { name: 'Anheften' })).toBeInTheDocument();
    } finally {
      setItem.mockRestore();
    }
  });

  it('bei voller Reihe fällt das älteste heraus; „Rückgängig“ stellt sie wieder her', async () => {
    const vorher = ['lf', 'el', 'brand', 'uhs'].map(katalogSpec);
    for (const v of vorher) heftAn(v);
    renderInspector({ zeichen: specZeile(katalog('rtw')) });
    fireEvent.click(screen.getByRole('button', { name: 'Anheften' }));
    expect(loadAngeheftet()).not.toContain(katalogSpec('lf'));
    expect(await screen.findByText(/angeheftet · LF 20 gelöst/)).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Rückgängig' }));
    expect(loadAngeheftet()).toEqual(vorher);
    expect(screen.getByRole('button', { name: 'Anheften' })).toBeInTheDocument();
  });
});

describe('FreiesZeichenInspector — Symbolkachel (LFH-797)', () => {
  /** CSS-Normalform einer Farbe (jsdom liest `style.borderColor` als `rgb(…)`). */
  const css = (farbe: string) => {
    const probe = document.createElement('div');
    probe.style.color = farbe;
    return probe.style.color;
  };
  const kachelImNachtmodus = (zeichen: FreiesZeichen) => {
    renderMitProviders(
      <ConfigProvider theme={{ algorithm: theme.darkAlgorithm, token: antdToken(farbenDunkel) }}>
        <FreiesZeichenInspector
          zeichen={zeichen}
          darfSchreiben={false}
          onSchliessen={() => {}}
          onAendern={() => {}}
          onLoeschen={() => {}}
          ansichten={[]}
          onVerschieben={() => {}}
        />
      </ConfigProvider>,
    );
    return document.querySelector<HTMLElement>('[data-lfh="auswahl-kachel"]')!;
  };

  it('zeigt ein farbloses Zeichen im Nachtmodus mit Rahmen in der Textrolle, nicht in der Kartentinte', () => {
    const zelle = kachelImNachtmodus(specZeile({ kind: 'formation' }));
    expect(zelle.querySelector('svg')).not.toBeNull();
    expect(zelle.style.borderColor).toBe(css(farbenDunkel.text2));
    expect(zelle.style.borderColor).not.toBe(css(FREIES_ZEICHEN_TINTE));
  });

  it('legt das Zeichen nachts auf die helle Zeichenplatte, damit schwarze Tinte lesbar bleibt (LFH-836)', () => {
    const zelle = kachelImNachtmodus(specZeile({ kind: 'formation' }));
    const platte = zelle.querySelector<HTMLElement>('[data-lfh="zeichen-platte"]');
    expect(platte).not.toBeNull();
    expect(platte!.querySelector('svg')).not.toBeNull();
    const probe = document.createElement('div');
    probe.style.background = farbenDunkel.zeichenPlatte;
    expect(platte!.style.background).toBe(probe.style.background);
  });

  it('zeigt eine Gefahr mit roter Füllung mit Rahmen im Rot der Palette', () => {
    const zelle = kachelImNachtmodus(specZeile({ kind: 'hazard', technicalFill: 'rot' }));
    expect(zelle.querySelector('svg')).not.toBeNull();
    expect(zelle.style.borderColor).toBe(css(PALETTE.rot));
  });

  it('bildet die Hexfarbe einer alten Gefahr auf das Rot der Palette ab', () => {
    const zelle = kachelImNachtmodus({ ...basis, grundzeichen: 'gefahr', farbe: '#cc0000' });
    expect(zelle.style.borderColor).toBe(css(PALETTE.rot));
  });
});

describe('FreiesZeichenInspector — Altzeichen (LFH-836)', () => {
  it('speichert ein Altzeichen beim Ändern als Zeichenbeschreibung', () => {
    const { onAendern } = renderInspector();
    fireEvent.click(screen.getByRole('radio', { name: 'THW' }));
    expect(onAendern).toHaveBeenCalledTimes(1);
    const gesendet = vi.mocked(onAendern).mock.calls[0][0];
    // Nur `zeichen_spec` und Bezeichnung: keine Altfelder mehr im Body.
    expect(Object.keys(gesendet).sort()).toEqual(['label', 'zeichen_spec']);
    expect(gesendeteSpec(gesendet)).toMatchObject({ kind: 'formation', organization: 'thw' });
  });

  // Review LFH-836: Eine Umbenennung ist keine Änderung am Zeichen. Schickte sie die wirksame
  // Spec mit, verlöre eine Altzeile ihre Alt-Kennung und Alt-Farbe (design.md D6).
  it('eine reine Umbenennung eines Altzeichens sendet nur die Bezeichnung', () => {
    const { onAendern } = renderInspector();
    const feld = screen.getByLabelText('Bezeichnung');
    fireEvent.change(feld, { target: { value: 'Zug 2' } });
    fireEvent.blur(feld);
    expect(onAendern).toHaveBeenCalledTimes(1);
    expect(onAendern).toHaveBeenCalledWith({ label: 'Zug 2' }, expect.anything());
  });

  it('eine Umbenennung lässt auch eine unlesbare Spec aus einer neueren Bibliothek stehen', () => {
    const zeichen: FreiesZeichen = {
      ...basis,
      ...OHNE_ALTFELDER,
      zeichen_spec: '{"v":1,"freestanding":{"kind":"aus-der-zukunft"}}',
    };
    const { onAendern } = renderInspector({ zeichen });
    const feld = screen.getByLabelText('Bezeichnung');
    fireEvent.change(feld, { target: { value: 'Neu' } });
    fireEvent.blur(feld);
    expect(onAendern).toHaveBeenCalledWith({ label: 'Neu' }, expect.anything());
  });

  it('nennt bei einem vereinfacht dargestellten Altzeichen die Alt-Kennung', () => {
    renderInspector({
      zeichen: {
        ...basis,
        grundzeichen: 'person',
        organisation: null,
        fachaufgabe: null,
        einheit: null,
        funktion: 'sonderfunktion',
        farbe: null,
      },
      darfSchreiben: false,
    });
    const hinweis = document.querySelector('[data-lfh="zeichen-vereinfacht"]');
    expect(hinweis).toHaveTextContent('vereinfacht dargestellt');
    expect(hinweis).toHaveTextContent('person · sonderfunktion');
  });

  // LLH-1285: die Führungskraft trägt den Indikator, ihr Altzeichen ist vollständig.
  it('zeigt keinen Hinweis beim Altzeichen Person mit Führungskraft', () => {
    renderInspector({
      zeichen: {
        ...basis,
        ...OHNE_ALTFELDER,
        zeichen_spec: '{"v":1,"alt":{"grundzeichen":"person","funktion":"fuehrungskraft"}}',
      },
      darfSchreiben: false,
    });
    expect(document.querySelector('[data-lfh="zeichen-vereinfacht"]')).toBeNull();
  });

  it('zeigt den Platzhalter für ein unbekanntes Altsymbol, mit Hinweis', () => {
    renderInspector({
      zeichen: { ...basis, ...OHNE_ALTFELDER, grundzeichen: 'ohne', symbol: 'gibt-es-nicht' },
      darfSchreiben: false,
    });
    expect(document.querySelector('[data-lfh="zeichen-vereinfacht"]')).toHaveTextContent(
      'vereinfacht dargestellt · ohne · gibt-es-nicht',
    );
    expect(screen.getByText('Punkt')).toBeInTheDocument();
  });

  // LLH-1160: Seit Migration 0192 kommt eine Altzeile als Hülle in `zeichen_spec`.
  it('nennt die Alt-Kennung auch aus der Hülle einer Altzeile', () => {
    renderInspector({
      zeichen: {
        ...basis,
        ...OHNE_ALTFELDER,
        zeichen_spec: '{"v":1,"alt":{"grundzeichen":"person","funktion":"sonderfunktion"}}',
      },
      darfSchreiben: false,
    });
    expect(document.querySelector('[data-lfh="zeichen-vereinfacht"]')).toHaveTextContent(
      'vereinfacht dargestellt · person · sonderfunktion',
    );
  });

  it('eine Umbenennung lässt die Hülle einer Altzeile stehen', () => {
    const zeichen: FreiesZeichen = {
      ...basis,
      ...OHNE_ALTFELDER,
      zeichen_spec: '{"v":1,"alt":{"grundzeichen":"gefahr","farbe":"#cc0000"}}',
    };
    const { onAendern } = renderInspector({ zeichen });
    const feld = screen.getByLabelText('Bezeichnung');
    fireEvent.change(feld, { target: { value: 'Neu' } });
    fireEvent.blur(feld);
    expect(onAendern).toHaveBeenCalledWith({ label: 'Neu' }, expect.anything());
  });

  it('zeigt keinen Hinweis bei einem vollständig dargestellten Zeichen', () => {
    renderInspector({ zeichen: specZeile({ kind: 'person' }), darfSchreiben: false });
    expect(document.querySelector('[data-lfh="zeichen-vereinfacht"]')).toBeNull();
  });
});

describe('FreiesZeichenInspector — Als Begriff speichern (LLH-2593)', () => {
  /** Ein Zeichen aus dem Baukasten, das kein Eintrag des festen Katalogs trägt. */
  const eigenesZeichen = specZeile(mitDetail(katalog('rtw'), 'organisation', 'polizei'), {
    label: 'GW-San',
  });
  let begriffe: ZeichenBegriff[] = [];
  let gesendet: unknown = null;

  beforeEach(() => {
    begriffe = [];
    gesendet = null;
    server.use(
      meHandler(adminFixture()),
      http.get('/api/symbol-terms', () => HttpResponse.json(begriffe)),
      http.post('/api/symbol-terms', async ({ request }) => {
        gesendet = await request.json();
        const neu: ZeichenBegriff = { id: 7, ...(gesendet as Omit<ZeichenBegriff, 'id'>) };
        begriffe = [neu];
        return HttpResponse.json(neu, { status: 201 });
      }),
    );
  });

  it('Vorbedingung: das Zeichen steht in keinem Katalog', () => {
    expect(katalogEintraegeZu(eigenesZeichen.zeichen_spec)).toEqual([]);
  });

  it('legt das Zeichen vorbelegt als Begriff an; danach nennt die Auswahl ihn, ohne Knopf', async () => {
    const user = userEvent.setup();
    renderInspector({ zeichen: eigenesZeichen });
    await user.click(await screen.findByRole('button', { name: 'Als Begriff speichern …' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Begriff anlegen')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Kürzel')).toHaveValue('GW-San');
    expect(within(dialog).getByLabelText('Name')).toHaveValue('');
    expect(dialog.querySelector('[data-lfh="zeichen-begriff-vorschau"] svg')).not.toBeNull();
    await user.type(within(dialog).getByLabelText('Name'), 'Gerätewagen Sanität');
    await user.click(within(dialog).getByRole('button', { name: 'Anlegen' }));
    await waitFor(() =>
      expect(gesendet).toEqual({
        kuerzel: 'GW-San',
        name: 'Gerätewagen Sanität',
        suchwoerter: [],
        beschreibung: zeichenName(leseEntwurf(eigenesZeichen.zeichen_spec!)),
        zeichen_spec: eigenesZeichen.zeichen_spec,
      }),
    );
    expect(await screen.findByText('GW-San als Begriff gespeichert')).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Als Begriff speichern …' }),
      ).not.toBeInTheDocument(),
    );
    expect(screen.getByText(/Gerätewagen Sanität/)).toBeInTheDocument();
  });

  it('eine lange Bezeichnung passt nicht ins Kürzel: das Kürzel bleibt leer', async () => {
    const user = userEvent.setup();
    renderInspector({ zeichen: { ...eigenesZeichen, label: 'Gerätewagen am Haupteingang Nord' } });
    await user.click(await screen.findByRole('button', { name: 'Als Begriff speichern …' }));
    expect(within(await screen.findByRole('dialog')).getByLabelText('Kürzel')).toHaveValue('');
  });

  it('ein Zeichen des festen Katalogs bekommt keinen Knopf', async () => {
    renderInspector({ zeichen: specZeile(katalog('rtw')) });
    await screen.findByRole('button', { name: 'Anheften' });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('button', { name: 'Als Begriff speichern …' })).toBeNull();
  });

  it('ohne Admin-Rolle kein Weg', async () => {
    server.use(meHandler(benutzerFixture()));
    renderInspector({ zeichen: eigenesZeichen });
    await screen.findByRole('button', { name: 'Anheften' });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('button', { name: 'Als Begriff speichern …' })).toBeNull();
  });

  it('lesend kein Weg, auch für Admins', async () => {
    renderInspector({ zeichen: eigenesZeichen, darfSchreiben: false });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('button', { name: 'Als Begriff speichern …' })).toBeNull();
  });
});
