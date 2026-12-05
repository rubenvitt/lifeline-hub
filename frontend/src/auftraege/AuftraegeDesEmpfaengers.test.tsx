import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import type { Auftrag } from '../api/types';
import { renderMitProviders } from '../test/utils';
import { freigabenFixture } from '../test/fixtures';
import AuftraegeDesEmpfaengers, { offeneAuftraegeSortiert } from './AuftraegeDesEmpfaengers';

const api = vi.hoisted(() => ({ listeOffeneAuftraege: vi.fn() }));
vi.mock('../api/auftraege', async (orig) => ({
  ...(await orig<typeof import('../api/auftraege')>()),
  listeOffeneAuftraege: api.listeOffeneAuftraege,
}));

function auftrag(teil: Partial<Auftrag> & { id: number }): Auftrag {
  return {
    einsatz_id: 1,
    lfd_nr: teil.id,
    auftrag_text: `Auftrag ${teil.id}`,
    bearbeitungsstatus: 'offen',
    ist_ueberfaellig: false,
    erteilt_at: '2026-12-05 10:00:00',
    empfaenger: [],
    ...teil,
  } as Auftrag;
}

describe('offeneAuftraegeSortiert (LLH-2411)', () => {
  it('nur offene und in Arbeit; überfällige zuerst, dann jüngste, Gleichstand höhere id', () => {
    const sortiert = offeneAuftraegeSortiert([
      auftrag({ id: 1, erteilt_at: '2026-12-05 09:00:00' }),
      auftrag({ id: 2, erteilt_at: '2026-12-05 11:00:00', bearbeitungsstatus: 'in_arbeit' }),
      auftrag({ id: 3, erteilt_at: '2026-12-05 08:00:00', ist_ueberfaellig: true }),
      auftrag({ id: 4, bearbeitungsstatus: 'vollzogen' }),
      auftrag({ id: 5, bearbeitungsstatus: 'abgenommen' }),
      auftrag({ id: 6, bearbeitungsstatus: 'aufgehoben' }),
      auftrag({ id: 7, erteilt_at: '2026-12-05 11:00:00' }),
    ]);
    expect(sortiert.map((a) => a.id)).toEqual([3, 7, 2, 1]);
  });
});

describe('AuftraegeDesEmpfaengers — Block „Aufträge“ an Einheit und Abschnitt (LLH-2411)', () => {
  beforeEach(() => {
    api.listeOffeneAuftraege.mockReset();
  });

  it('zeigt die offenen Aufträge der Einheit mit Link und den Sprung auf die gefilterte Liste', async () => {
    api.listeOffeneAuftraege.mockResolvedValue([
      auftrag({ id: 11, lfd_nr: 4, auftrag_text: 'Deich sichern' }),
      auftrag({ id: 12, lfd_nr: 5, auftrag_text: 'Sandsäcke holen' }),
    ]);
    renderMitProviders(
      <AuftraegeDesEmpfaengers
        einsatzId={1}
        empf="einheit:7"
        name="Einheit"
        freigaben={freigabenFixture()}
      />,
    );
    const link = await screen.findByRole('link', { name: /#4 Deich sichern/ });
    expect(link.getAttribute('href')).toBe('/einsaetze/1/auftraege?auftrag=11');
    expect(screen.getByText('2 offen')).toBeTruthy();
    const alle = screen.getByRole('link', { name: /Alle Aufträge dieser Einheit/ });
    expect(alle.getAttribute('href')).toBe('/einsaetze/1/auftraege?empf=einheit%3A7');
    expect(api.listeOffeneAuftraege).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ einheitId: 7 }),
    );
  });

  it('am Abschnitt filtert es auf den Abschnitt und nennt ihn im Sprung', async () => {
    api.listeOffeneAuftraege.mockResolvedValue([]);
    renderMitProviders(
      <AuftraegeDesEmpfaengers
        einsatzId={1}
        empf="abschnitt:3"
        name="Abschnitt"
        freigaben={freigabenFixture()}
      />,
    );
    expect(await screen.findByText('Keine offenen Aufträge.')).toBeTruthy();
    const alle = screen.getByRole('link', { name: /Alle Aufträge dieses Abschnitts/ });
    expect(alle.getAttribute('href')).toBe('/einsaetze/1/auftraege?empf=abschnitt%3A3');
    expect(api.listeOffeneAuftraege).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ abschnittId: 3 }),
    );
  });

  it('ohne Freigabe der Aufträge nennt es den Grund und fragt nichts ab', async () => {
    renderMitProviders(
      <AuftraegeDesEmpfaengers
        einsatzId={1}
        empf="einheit:7"
        name="Einheit"
        freigaben={freigabenFixture({ auftraege: { zugriff: false } })}
      />,
    );
    await waitFor(() => expect(screen.getByText(/Aufträge ·/)).toBeTruthy());
    expect(api.listeOffeneAuftraege).not.toHaveBeenCalled();
  });
});
