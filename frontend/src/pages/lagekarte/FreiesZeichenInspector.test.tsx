import { describe, it, expect, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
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

/** Öffnet den Baukasten über „Zeichen tauschen …“. */
const tauschen = () => fireEvent.click(screen.getByRole('button', { name: 'Zeichen tauschen …' }));
/** Ein Wortknopf des Baukastens über seinen sichtbaren Wortlaut. */
const wortknopf = (gruppe: string, wortlaut: string) =>
  within(screen.getByRole('radiogroup', { name: gruppe }))
    .getByText(wortlaut)
    .closest<HTMLElement>('[role="radio"]')!;

describe('FreiesZeichenInspector', () => {
  it('zeigt Bezeichnung und „Zeichen tauschen …“, ohne der Karte den Fokus zu nehmen', () => {
    renderInspector();
    const feld = screen.getByLabelText('Bezeichnung');
    expect(feld).toHaveValue('Zug 1');
    expect(feld).not.toHaveFocus();
    expect(screen.getByRole('button', { name: 'Zeichen tauschen …' })).toBeInTheDocument();
    // Kein Picker mehr im Paneel (LLH-2578).
    expect(screen.queryByRole('radiogroup', { name: 'Grundzeichen' })).toBeNull();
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

  it('ohne Bezeichnung nennt die Rückfrage das Zeichen wie der Kartenkopf', async () => {
    renderInspector({ zeichen: { ...basis, label: null } });
    await userEvent.click(screen.getByRole('button', { name: 'Löschen' }));
    expect(await offeneRueckfrage()).toHaveTextContent('„Taktisches Zeichen“ löschen?');
  });

  it('zeigt KEINEN „Im Fach-Modul öffnen"-Link', () => {
    renderInspector();
    expect(screen.queryByText(/Fach-Modul/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('read-only (darfSchreiben=false): keine Edit-Controls, zeigt die Werte', () => {
    renderInspector({ darfSchreiben: false });
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Löschen' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Zeichen tauschen …' })).not.toBeInTheDocument();
    // Werte als Text, aus der wirksamen Zeichenbeschreibung.
    expect(screen.getByText('Taktische Formation')).toBeInTheDocument();
    expect(screen.getByText('Feuerwehr')).toBeInTheDocument();
    expect(screen.getByText('Zug')).toBeInTheDocument();
  });
});

describe('FreiesZeichenInspector — Zeichen tauschen (LLH-2578)', () => {
  it('öffnet den Baukasten mit dem Zeichen als Vorlage; „Übernehmen“ sendet nur das Zeichen', () => {
    const { onAendern } = renderInspector({
      zeichen: specZeile({ kind: 'formation', organization: 'feuerwehr', strength: 'zug' }),
    });
    tauschen();
    expect(wortknopf('Was ist es?', 'Einheit')).toHaveAttribute('aria-checked', 'true');
    expect(wortknopf('Organisation', 'Feuerwehr')).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(wortknopf('Stärke', 'Gruppe'));
    fireEvent.click(screen.getByRole('button', { name: 'Übernehmen' }));
    expect(onAendern).toHaveBeenCalledTimes(1);
    const gesendet = vi.mocked(onAendern).mock.calls[0][0];
    // Bezeichnung und Ort bleiben: nur die Zeichenbeschreibung geht raus.
    expect(Object.keys(gesendet)).toEqual(['zeichen_spec']);
    expect(gesendeteSpec(gesendet)).toEqual({
      kind: 'formation',
      organization: 'feuerwehr',
      strength: 'gruppe',
    });
  });

  it('ein fremder Serverstand während des Tauschens verwirft die eigenen Griffe nicht', () => {
    const { onAendern, serverstand } = renderInspector({ zeichen: specZeile({ kind: 'person' }) });
    tauschen();
    fireEvent.click(wortknopf('Stärke', 'Trupp'));
    serverstand(specZeile({ kind: 'hazard' }, { geaendert_at: 'fremd' }));
    expect(wortknopf('Stärke', 'Trupp')).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Übernehmen' }));
    expect(gesendeteSpec(vi.mocked(onAendern).mock.calls[0][0])).toEqual({
      kind: 'person',
      strength: 'trupp',
    });
  });

  it('unverändert übernommen oder abgebrochen: nichts senden', () => {
    const { onAendern } = renderInspector({ zeichen: specZeile({ kind: 'person' }) });
    tauschen();
    fireEvent.click(screen.getByRole('button', { name: 'Übernehmen' }));
    tauschen();
    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(onAendern).not.toHaveBeenCalled();
  });
});

describe('FreiesZeichenInspector — Bezeichnung', () => {
  it('schreibt beim bloßen Öffnen und Schließen nichts', () => {
    const { onAendern, unmount } = renderInspector();
    unmount();
    expect(onAendern).not.toHaveBeenCalled();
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

  it('eine getippte Bezeichnung geht beim Verlassen raus, genau einmal', () => {
    const { onAendern, unmount } = renderInspector();
    const feld = screen.getByLabelText('Bezeichnung');
    fireEvent.change(feld, { target: { value: 'Zug 2' } });
    fireEvent.blur(feld);
    unmount();
    expect(onAendern).toHaveBeenCalledTimes(1);
    expect(onAendern).toHaveBeenCalledWith({ label: 'Zug 2' });
  });

  it('Enter übernimmt den Wortlaut', () => {
    const { onAendern } = renderInspector();
    const feld = screen.getByLabelText('Bezeichnung');
    fireEvent.change(feld, { target: { value: 'Zug 3' } });
    fireEvent.keyDown(feld, { key: 'Enter' });
    expect(onAendern).toHaveBeenCalledWith({ label: 'Zug 3' });
    expect(feld).toHaveValue('Zug 3');
  });

  it('leer übernommen entfernt die Bezeichnung', () => {
    const { onAendern } = renderInspector();
    const feld = screen.getByLabelText('Bezeichnung');
    fireEvent.change(feld, { target: { value: '  ' } });
    fireEvent.blur(feld);
    expect(onAendern).toHaveBeenCalledWith({ label: null });
  });

  it('holt Getipptes nach, wenn der Inspector schließt, ohne das Feld zu verlassen', () => {
    const { onAendern, unmount } = renderInspector();
    fireEvent.change(screen.getByLabelText('Bezeichnung'), { target: { value: 'Zug 4' } });
    unmount();
    expect(onAendern).toHaveBeenCalledWith({ label: 'Zug 4' });
  });

  // Nach „Löschen" holt der Abbau nichts nach — ein PATCH auf das gelöschte Zeichen endete in 404.
  it('„Löschen" verwirft Getipptes, statt es beim Abbau nachzuholen', () => {
    const { onAendern, onLoeschen, unmount } = renderInspector();
    const feld = screen.getByLabelText('Bezeichnung');
    fireEvent.change(feld, { target: { value: 'Zug 5' } });
    const loeschen = screen.getByRole('button', { name: 'Löschen' });
    // Im Browser verlässt der Weg zum Knopf erst das Feld.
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
  it('speichert ein Altzeichen beim Tauschen als Zeichenbeschreibung', () => {
    const { onAendern } = renderInspector();
    tauschen();
    fireEvent.click(wortknopf('Was ist es?', 'Person'));
    fireEvent.click(screen.getByRole('button', { name: 'Übernehmen' }));
    expect(onAendern).toHaveBeenCalledTimes(1);
    const gesendet = vi.mocked(onAendern).mock.calls[0][0];
    // Nur `zeichen_spec`: keine Altfelder im Body.
    expect(Object.keys(gesendet)).toEqual(['zeichen_spec']);
    expect(gesendeteSpec(gesendet)).toMatchObject({ kind: 'person', organization: 'feuerwehr' });
  });

  // Review LFH-836: Eine Umbenennung ist keine Änderung am Zeichen. Schickte sie die wirksame
  // Spec mit, verlöre eine Altzeile ihre Alt-Kennung und Alt-Farbe (design.md D6).
  it('eine reine Umbenennung eines Altzeichens sendet nur die Bezeichnung', () => {
    const { onAendern } = renderInspector();
    const feld = screen.getByLabelText('Bezeichnung');
    fireEvent.change(feld, { target: { value: 'Zug 2' } });
    fireEvent.blur(feld);
    expect(onAendern).toHaveBeenCalledTimes(1);
    expect(onAendern).toHaveBeenCalledWith({ label: 'Zug 2' });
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
    expect(onAendern).toHaveBeenCalledWith({ label: 'Neu' });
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
    expect(onAendern).toHaveBeenCalledWith({ label: 'Neu' });
  });

  it('zeigt keinen Hinweis bei einem vollständig dargestellten Zeichen', () => {
    renderInspector({ zeichen: specZeile({ kind: 'person' }), darfSchreiben: false });
    expect(document.querySelector('[data-lfh="zeichen-vereinfacht"]')).toBeNull();
  });
});
