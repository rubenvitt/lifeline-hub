import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DEFAULT_KONVENTIONEN } from '../../anzeige/format';
import { renderMitProviders } from '../../test/utils';
import { EtbEintragOffen } from './EtbEintragOffen';
import { eintrag } from './etbFixture';

const KONV = { ...DEFAULT_KONVENTIONEN, zeitzone: 'Europe/Berlin' };
const anhang = { id: 31, dateiname: 'deich.pdf', groesse: 2048, mime: 'application/pdf' };

const zeige = (teil: Parameters<typeof eintrag>[1]) =>
  renderMitProviders(
    <EtbEintragOffen
      eintrag={eintrag(196, teil)}
      einsatzId={7}
      konventionen={KONV}
      grundeintrag={{ id: 190, lfd_nr: 190 }}
      darfOriginal={false}
    />,
  );

describe('EtbEintragOffen', () => {
  it('nennt, wer wann eingetragen hat', () => {
    const { container } = zeige({ received_at: '2026-01-01 11:41:00' });
    expect(container.textContent).toContain('Eingetragen von Vitt, S2, um 1241');
  });

  it('nennt den Tag, wenn an einem anderen eingetragen wurde', () => {
    const { container } = zeige({ received_at: '2026-01-02 11:41:00' });
    expect(container.textContent).toContain('Eingetragen von Vitt, S2, 021241');
  });

  it('nennt die Veranlassung', () => {
    const { container } = zeige({ veranlassung: 'Anruf der Leitstelle' });
    expect(container.textContent).toContain('Veranlassung: Anruf der Leitstelle');
  });

  it.each(['lagebericht_id', 'befehl_id'])(
    'gliedert ein freigegebenes Dokument (%s) wie die alte Seite, ohne rohes HTML',
    (feld) => {
      const { container } = zeige({
        inhalt: '# Lage 1400\n\n## Wetter\n- **Regen**\n- <img src=x onerror=alert(1)>\n',
        [feld]: 5,
      });
      expect(screen.getByRole('heading', { name: 'Lage 1400', level: 3 })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Wetter', level: 4 })).toBeInTheDocument();
      expect(screen.getAllByRole('listitem')[0]).toHaveTextContent(/^Regen$/);
      expect(container.querySelector('img')).toBeNull();
    },
  );

  it('gliedert keinen anderen Eintrag: Sein Wortlaut steht in der Zeile', () => {
    const { container } = zeige({ inhalt: '# Pegel' });
    expect(container).not.toHaveTextContent('Pegel');
  });

  it('führt zu allem, was dazugehört', () => {
    zeige({ auftrag_id: 6, berichtigt_durch: [{ id: 200, lfd_nr: 200 }] } as never);
    expect(screen.getByRole('link', { name: 'berichtigt durch Nr. 200' })).toHaveAttribute(
      'href',
      expect.stringContaining('eintrag=200'),
    );
    expect(screen.getByRole('link', { name: 'berichtigt Nr. 190' })).toHaveAttribute(
      'href',
      expect.stringContaining('eintrag=190'),
    );
    expect(screen.getByRole('link', { name: 'Auftrag' })).toHaveAttribute(
      'href',
      expect.stringContaining('auftrag=6'),
    );
  });

  it('lädt eine Datei unter ihrem Namen', () => {
    zeige({ anhaenge: [anhang] } as never);
    const datei = screen.getByRole('link', { name: /deich\.pdf.*Nr\. 196 herunterladen/ });
    expect(datei).toHaveAttribute('download', 'deich.pdf');
    expect(datei).toHaveTextContent('deich.pdf, 2,0 KB');
  });
});
