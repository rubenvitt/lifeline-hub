import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setzeUngewoehnlichSperre } from '../../components/ungewoehnlichRiegel';
import { modulRegistry } from '../../einsatz/modulRegistry';
import { freigabenFixture } from '../../test/fixtures';
import { Bereiche, BereicheAmHandschuh } from './Bereiche';
import { buildBereiche } from './navigation';

const onNavigate = vi.fn();
const onBlatt = vi.fn();
beforeEach(() => {
  localStorage.clear();
  onNavigate.mockClear();
  onBlatt.mockClear();
});

const lageZu = Object.fromEntries(
  modulRegistry.filter((m) => m.kategorie === 'lage').map((m) => [m.key, { zugriff: false }]),
);
const build = (freigaben = freigabenFixture()) =>
  buildBereiche({ einsatzId: 7, benutzerId: 1, freigaben, zaehler: {}, vorrat: null });

const renderBereiche = (mehr: Partial<Parameters<typeof Bereiche>[0]> = {}) =>
  render(
    <Bereiche
      bereiche={build()}
      aktuell="fuehrung"
      ort="kopf"
      offen={null}
      onNavigate={onNavigate}
      onBlatt={onBlatt}
      {...mehr}
    />,
  );
const link = (name: string) => screen.getByRole('link', { name });

describe('Bereiche', () => {
  it('ein Griff führt in den Bereich, ein zweiter auf den aktuellen öffnet das Modulblatt', async () => {
    const { rerender } = renderBereiche();
    expect(link('Führung')).toHaveAttribute('aria-current', 'true');
    await userEvent.click(link('Kräfte'));
    expect(onNavigate).toHaveBeenCalledWith('/einsaetze/7/kraefteuebersicht');
    rerender(<p />);
    renderBereiche();
    await userEvent.click(link('Führung'));
    expect(onBlatt).toHaveBeenCalledWith(link('Führung'), 'fuehrung');
    expect(onNavigate).toHaveBeenCalledOnce();
  });

  it('solange die Rechte laden, trägt kein Bereich ein Schloss', () => {
    const laedt = buildBereiche({
      einsatzId: 7,
      benutzerId: 1,
      freigaben: undefined,
      zaehler: {},
      vorrat: null,
    });
    const { container } = renderBereiche({ bereiche: laedt });
    expect(screen.getAllByRole('link')).toHaveLength(5);
    expect(container.querySelector('.lfh-icon')).toBeNull();
    expect(container.querySelector('[aria-description]')).toBeNull();
  });

  it('ein Doppelklick auf einen anderen Bereich öffnet dort kein Blatt', async () => {
    setzeUngewoehnlichSperre(400);
    const { rerender } = renderBereiche();
    await userEvent.click(link('Kräfte'));
    rerender(
      <Bereiche
        bereiche={build()}
        aktuell="kraefte"
        ort="kopf"
        offen={null}
        onNavigate={onNavigate}
        onBlatt={onBlatt}
      />,
    );
    await userEvent.click(link('Kräfte'));
    expect(onBlatt).not.toHaveBeenCalled();
  });

  it('ging das Blatt anderswo zu, öffnet der nächste Griff es sofort wieder', async () => {
    setzeUngewoehnlichSperre(400);
    const { rerender } = renderBereiche();
    const show = (offen: 'fuehrung' | null) =>
      rerender(
        <Bereiche
          bereiche={build()}
          aktuell="fuehrung"
          ort="kopf"
          offen={offen}
          onNavigate={onNavigate}
          onBlatt={onBlatt}
        />,
      );
    await userEvent.click(link('Führung'));
    show('fuehrung');
    await userEvent.click(link('Führung'));
    expect(onBlatt).toHaveBeenCalledOnce();
    show(null);
    await userEvent.click(link('Führung'));
    expect(onBlatt).toHaveBeenCalledTimes(2);
  });

  it('ein Doppelklick auf den Bereich mit offenem Blatt schließt es nur', async () => {
    setzeUngewoehnlichSperre(400);
    const { rerender } = renderBereiche({ offen: 'fuehrung' });
    await userEvent.click(link('Führung'));
    rerender(
      <Bereiche
        bereiche={build()}
        aktuell="fuehrung"
        ort="kopf"
        offen={null}
        onNavigate={onNavigate}
        onBlatt={onBlatt}
      />,
    );
    await userEvent.click(link('Führung'));
    expect(onBlatt).toHaveBeenCalledOnce();
  });

  it('gleich nach einem Bereich nimmt ein anderer den Griff an', async () => {
    setzeUngewoehnlichSperre(400);
    renderBereiche();
    await userEvent.click(link('Kräfte'));
    await userEvent.click(link('Lage'));
    expect(onNavigate.mock.calls).toEqual([
      ['/einsaetze/7/kraefteuebersicht'],
      [expect.stringMatching(/^\/einsaetze\/7\/lage/)],
    ]);
  });

  it('ist ein Halt für Tab; Pfeile gehen darin weiter, Pfeil runter öffnet das Blatt', async () => {
    renderBereiche({ aktuell: 'lage' });
    await userEvent.tab();
    expect(link('Lage')).toHaveFocus();
    await userEvent.keyboard('{ArrowRight}');
    expect(link('Kommunikation')).toHaveFocus();
    await userEvent.keyboard('{ArrowRight}');
    expect(link('Führung')).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(onBlatt).toHaveBeenCalledWith(link('Führung'), 'fuehrung');
    await userEvent.tab();
    expect(document.body).toHaveFocus();
  });

  it('ohne freies Modul bleibt der Bereich mit Schloss stehen und öffnet das Blatt', async () => {
    renderBereiche({ bereiche: build(freigabenFixture(lageZu)) });
    const lage = screen.getByRole('button', { name: 'Lage' });
    expect(lage.querySelector('svg')).not.toBeNull();
    expect(lage).toHaveAccessibleDescription('kein Modul freigegeben');
    await userEvent.click(lage);
    expect(onBlatt).toHaveBeenCalledWith(lage, 'lage');
  });

  it('unten nimmt das Schloss dem Wort keinen Platz: Es steht am Zeichen', () => {
    renderBereiche({ bereiche: build(freigabenFixture(lageZu)), ort: 'unten', isKurz: true });
    const lage = screen.getByRole('button', { name: 'Lage' });
    expect(lage.querySelectorAll('svg')).toHaveLength(2);
    expect(lage.querySelector('.ll-bereich-text svg')).toBeNull();
  });

  it('am Handy steht das lange Wort gekürzt, der Name bleibt ganz', () => {
    renderBereiche({ ort: 'unten', isKurz: true });
    expect(link('Kommunikation')).toHaveTextContent('Kommunik.');
  });
});

describe('Bereiche am Handy mit Handschuh', () => {
  it('zwei Tasten: Überblick und Bereiche', async () => {
    render(
      <BereicheAmHandschuh
        ueberblick={{ pfad: '/einsaetze/7/ueberblick', isAktuell: false }}
        bereiche={build()}
        aktuell="lage"
        isOffen={false}
        onNavigate={onNavigate}
        onBlatt={onBlatt}
      />,
    );
    await userEvent.click(link('Überblick'));
    expect(onNavigate).toHaveBeenCalledWith('/einsaetze/7/ueberblick');
    await userEvent.click(screen.getByRole('button', { name: 'Bereiche, jetzt Lage' }));
    expect(onBlatt).toHaveBeenCalledOnce();
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });
});
