import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderMitProviders } from '../test/utils';
import IosPushHubBand from './IosPushHubBand';
import type { EinsatzAnzeige, IosPushHubSperre } from '../api/types';

vi.mock('../auth/AuthContext', () => ({
  useAuth: vi.fn(),
  AuthProvider: ({ children }: { children?: unknown }) => children,
}));

import { useAuth } from '../auth/AuthContext';
import { adminFixture, authWertFixture, benutzerFixture } from '../test/fixtures';
import { einsatzKeys } from '../api/queryKeys';
import type { ModulFreigaben } from '../api/types';
import { QueryClient } from '@tanstack/react-query';
import { rechteFuer } from '../test/rechte';

/** Die Freigaben liegen im Cache des Einsatzrahmens; das Band fragt sie nicht selbst ab. */
function mitFreigaben(freigaben: ModulFreigaben): QueryClient {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData(einsatzKeys.modulFreigaben(7), freigaben);
  return queryClient;
}

const NORD: IosPushHubSperre = { hub_name: 'Hub Nord', since: '2026-11-23 08:15:00' };

const einsatz = (
  rolle: EinsatzAnzeige['meine_rolle'],
  sperren?: IosPushHubSperre[],
): EinsatzAnzeige =>
  ({
    id: 7,
    org_id: 1,
    status: 'aktiv',
    meine_rolle: rolle,
    meine_rechte: rechteFuer(rolle),
    ios_push_hub_gesperrt: sperren,
  }) as EinsatzAnzeige;

const TITEL = 'iOS-Push über den Hub „Hub Nord“ wird nicht zugestellt';

describe('IosPushHubBand (LLH-2074)', () => {
  beforeEach(() => {
    vi.mocked(useAuth).mockReturnValue(authWertFixture(benutzerFixture()));
  });

  it('die Einsatzleitung sieht die Sperre mit ihrer Folge', () => {
    renderMitProviders(<IosPushHubBand einsatz={einsatz('einsatzleitung', [NORD])} />);
    expect(screen.getByText(TITEL)).toBeInTheDocument();
    expect(screen.getByText(/Alarme erreichen iPhones von Hub-Konten nicht/)).toBeInTheDocument();
  });

  // LLH-2433 („Ein Hinweis trägt seinen Ausweg“): der andere Weg ist ein Sprung, kein Satz.
  it('führt mit einem Klick in den Kommunikationsplan', () => {
    renderMitProviders(<IosPushHubBand einsatz={einsatz('einsatzleitung', [NORD])} />);
    expect(screen.getByRole('link', { name: /Kommunikationsplan/ })).toHaveAttribute(
      'href',
      '/einsaetze/7/fernmeldewesen/kommunikationsplan',
    );
    expect(screen.queryByText(/Wichtiges auf anderem Weg absichern/)).toBeNull();
  });

  it('ohne Zugriff auf das Fernmeldewesen steht der Sprung gesperrt mit Grund da', () => {
    renderMitProviders(<IosPushHubBand einsatz={einsatz('einsatzleitung', [NORD])} />, {
      client: mitFreigaben({ fernmeldewesen: { sichtbar: true, zugriff: false } }),
    });
    expect(screen.queryByRole('link', { name: /Kommunikationsplan/ })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Kommunikationsplan (Keine Berechtigung)' }),
    ).toBeDisabled();
  });

  it('der Admin der Einsatz-Org sieht sie auch ohne Rolle im Einsatz', () => {
    vi.mocked(useAuth).mockReturnValue(authWertFixture(adminFixture({ org_id: 1 })));
    renderMitProviders(<IosPushHubBand einsatz={einsatz(null, [NORD])} />);
    expect(screen.getByText(TITEL)).toBeInTheDocument();
  });

  it('Führungspersonal und der Admin einer anderen Org sehen nichts', () => {
    const { unmount } = renderMitProviders(
      <IosPushHubBand einsatz={einsatz('fuehrungspersonal', [NORD])} />,
    );
    expect(screen.queryByText(TITEL)).toBeNull();
    unmount();
    vi.mocked(useAuth).mockReturnValue(authWertFixture(adminFixture({ org_id: 2 })));
    renderMitProviders(<IosPushHubBand einsatz={einsatz(null, [NORD])} />);
    expect(screen.queryByText(TITEL)).toBeNull();
  });

  it('ohne gesperrten Hub kein Band', () => {
    const { container } = renderMitProviders(
      <IosPushHubBand einsatz={einsatz('einsatzleitung')} />,
    );
    expect(container.querySelector('[data-lfh="ios-push-hub-band"]')).toBeNull();
  });

  it('nennt jeden gesperrten Hub', () => {
    renderMitProviders(
      <IosPushHubBand
        einsatz={einsatz('einsatzleitung', [NORD, { hub_name: 'Hub Süd', since: NORD.since }])}
      />,
    );
    expect(screen.getByText(TITEL)).toBeInTheDocument();
    expect(
      screen.getByText('iOS-Push über den Hub „Hub Süd“ wird nicht zugestellt'),
    ).toBeInTheDocument();
  });

  // LLH-2086: Der Hub-Name ist nicht eindeutig; zwei gleichnamige Hubs ergeben zwei Bänder ohne
  // doppelten React-Key.
  it('zwei gleichnamige Hubs ergeben zwei Bänder ohne doppelten Key', () => {
    const fehler = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      renderMitProviders(
        <IosPushHubBand
          einsatz={einsatz('einsatzleitung', [NORD, { ...NORD, since: '2026-11-23 09:00:00' }])}
        />,
      );
      expect(screen.getAllByText(TITEL)).toHaveLength(2);
      const keyWarnung = fehler.mock.calls.filter((c) =>
        c.some((a) => typeof a === 'string' && a.includes('same key')),
      );
      expect(keyWarnung).toEqual([]);
    } finally {
      fehler.mockRestore();
    }
  });
});
