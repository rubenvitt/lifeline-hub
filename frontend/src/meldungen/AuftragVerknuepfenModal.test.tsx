import { describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { http, HttpResponse } from 'msw';
import { ApiError } from '../api/client';
import type { Auftrag, Meldung } from '../api/types';
import { server } from '../test/server';
import { optionenVon, oeffne, waehle } from '../test/auswahlListe';
import { renderMitProviders } from '../test/utils';
import AuftragVerknuepfenModal, { waehlbareAuftraege } from './AuftragVerknuepfenModal';

/**
 * LLH-2411: eine Meldung mit einem bestehenden Auftrag verknüpfen. Wählbar sind nur geltende
 * Aufträge ohne Meldung (ein Auftrag hat höchstens eine), offene zuerst.
 */
const auftrag = (over: Partial<Auftrag>): Auftrag =>
  ({
    id: 1,
    einsatz_id: 1,
    lfd_nr: 1,
    auftrag_text: 'Auftrag',
    bearbeitungsstatus: 'offen',
    erteilt_at: '2026-12-05 10:00:00',
    empfaenger: [],
    ...over,
  }) as Auftrag;

const empfaenger = (name: string) =>
  ({ id: 1, snap_anzeige: name }) as unknown as Auftrag['empfaenger'][number];

describe('waehlbareAuftraege (LLH-2411)', () => {
  it('lässt aufgehobene und schon verknüpfte weg, offene vor abgeschlossenen, dann jüngste', () => {
    const liste = [
      auftrag({ id: 1, bearbeitungsstatus: 'vollzogen', erteilt_at: '2026-12-05 12:00:00' }),
      auftrag({ id: 2, bearbeitungsstatus: 'aufgehoben' }),
      auftrag({ id: 3, meldung_id: 9 } as Partial<Auftrag>),
      auftrag({ id: 4, bearbeitungsstatus: 'offen', erteilt_at: '2026-12-05 09:00:00' }),
      auftrag({ id: 5, bearbeitungsstatus: 'in_arbeit', erteilt_at: '2026-12-05 11:00:00' }),
    ];
    expect(waehlbareAuftraege(liste).map((a) => a.id)).toEqual([5, 4, 1]);
  });
});

function Harness({ verknuepfe }: { verknuepfe: (taskId: number) => Promise<unknown> }) {
  const [offen, setOffen] = useState(true);
  const mutation = useMutation({ mutationFn: verknuepfe, onSuccess: () => setOffen(false) });
  return (
    <AuftragVerknuepfenModal
      offen={offen}
      einsatzId={1}
      meldung={{ id: 3, lfd_nr: 7 } as Meldung}
      senden={mutation.isPending}
      onAbbrechen={() => setOffen(false)}
      onVerknuepfen={(taskId) => mutation.mutateAsync(taskId)}
      speicherung={mutation}
    />
  );
}

function mitAuftraegen() {
  server.use(
    http.get('/api/incidents/1/tasks', () =>
      HttpResponse.json([
        auftrag({
          id: 31,
          lfd_nr: 4,
          auftrag_text: 'Sandsäcke füllen',
          empfaenger: [empfaenger('2. Zug')],
        }),
        auftrag({
          id: 32,
          lfd_nr: 5,
          auftrag_text: 'Pumpe holen',
          bearbeitungsstatus: 'aufgehoben',
        }),
      ]),
    ),
  );
}

describe('AuftragVerknuepfenModal (LLH-2411)', () => {
  it('bietet die wählbaren Aufträge mit Kennung, Text und Empfänger an und verknüpft den gewählten', async () => {
    mitAuftraegen();
    const verknuepfe = vi.fn().mockResolvedValue({});
    renderMitProviders(<Harness verknuepfe={verknuepfe} />);
    await oeffne('Auftrag');
    expect(optionenVon('Auftrag')).toEqual(['#4 Sandsäcke füllen · 2. Zug']);
    await waehle('Auftrag', '#4 Sandsäcke füllen · 2. Zug');
    await userEvent.click(screen.getByRole('button', { name: 'Verknüpfen' }));
    await vi.waitFor(() => expect(verknuepfe).toHaveBeenCalledWith(31, expect.anything()));
  });

  it('eine Ablehnung steht als Grund im Dialog, der Dialog bleibt offen', async () => {
    mitAuftraegen();
    const verknuepfe = vi
      .fn()
      .mockRejectedValue(new ApiError(409, 'Auftrag ist schon mit Meldung #2 verknüpft'));
    renderMitProviders(<Harness verknuepfe={verknuepfe} />);
    await waehle('Auftrag', '#4 Sandsäcke füllen · 2. Zug');
    await userEvent.click(screen.getByRole('button', { name: 'Verknüpfen' }));
    const dialog = screen.getByRole('dialog', { name: 'Meldung #7 mit Auftrag verknüpfen' });
    expect(await within(dialog).findByText('Nicht verknüpft')).toBeInTheDocument();
    expect(
      within(dialog).getByText('Auftrag ist schon mit Meldung #2 verknüpft'),
    ).toBeInTheDocument();
  });
});
