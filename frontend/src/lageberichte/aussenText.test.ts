import { describe, expect, it } from 'vitest';
import { aussenSatz, namenGrund } from './aussenText';

describe('aussenSatz (LLH-2334)', () => {
  it('nennt Links und Monitore mit Zahl, Einzahl und Mehrzahl', () => {
    expect(aussenSatz({ links: 2, monitors: 1 })).toBe(
      'Geht mit der Freigabe nach außen: an 2 Lagebild-Links und 1 externen Monitor. Keine Namen.',
    );
    expect(aussenSatz({ links: 1, monitors: 3 })).toBe(
      'Geht mit der Freigabe nach außen: an 1 Lagebild-Link und 3 externe Monitore. Keine Namen.',
    );
  });

  it('nennt nur die Art, die es gibt', () => {
    expect(aussenSatz({ links: 0, monitors: 2 })).toBe(
      'Geht mit der Freigabe nach außen: an 2 externe Monitore. Keine Namen.',
    );
    expect(aussenSatz({ links: 1, monitors: 0 })).toBe(
      'Geht mit der Freigabe nach außen: an 1 Lagebild-Link. Keine Namen.',
    );
  });

  it('sagt ohne Empfänger, dass später ausgegebene Links sie zeigen', () => {
    expect(aussenSatz({ links: 0, monitors: 0 })).toBe(
      'Geht mit der Freigabe an Lagebild-Links und externe Monitore, sobald welche ausgegeben sind. Keine Namen.',
    );
  });
});

describe('aussenSatz mit Spiegeln (LLH-2586)', () => {
  const hub = 'Kreis Musterstadt';

  it('nennt hier und Spiegel getrennt', () => {
    expect(
      aussenSatz({
        links: 1,
        monitors: 0,
        mirrors: [{ instance: hub, links: 2, monitors: 1 }],
      }),
    ).toBe(
      'Geht mit der Freigabe nach außen: hier an 1 Lagebild-Link, über „Kreis Musterstadt“ an 2 Lagebild-Links und 1 externen Monitor. Keine Namen.',
    );
  });

  it('nennt nur den Spiegel, wenn hier nichts ausgegeben ist', () => {
    expect(
      aussenSatz({ links: 0, monitors: 0, mirrors: [{ instance: hub, links: 2, monitors: 0 }] }),
    ).toBe(
      'Geht mit der Freigabe nach außen: über „Kreis Musterstadt“ an 2 Lagebild-Links. Keine Namen.',
    );
  });

  it('lässt einen Spiegel ohne Empfänger weg', () => {
    expect(
      aussenSatz({ links: 1, monitors: 0, mirrors: [{ instance: hub, links: 0, monitors: 0 }] }),
    ).toBe('Geht mit der Freigabe nach außen: an 1 Lagebild-Link. Keine Namen.');
    expect(
      aussenSatz({ links: 0, monitors: 0, mirrors: [{ instance: hub, links: 0, monitors: 0 }] }),
    ).toBe(
      'Geht mit der Freigabe an Lagebild-Links und externe Monitore, sobald welche ausgegeben sind. Keine Namen.',
    );
  });

  it('verweist auf einen Spiegel, der noch keine Zahl genannt hat', () => {
    expect(aussenSatz({ links: 1, monitors: 0, mirrors: [{ instance: hub }] })).toBe(
      'Geht mit der Freigabe nach außen: an 1 Lagebild-Link, dazu, was „Kreis Musterstadt“ ausgibt. Keine Namen.',
    );
    expect(
      aussenSatz({ links: 0, monitors: 0, mirrors: [{ instance: hub }, { instance: 'ELW 1' }] }),
    ).toBe(
      'Geht mit der Freigabe an Lagebild-Links und externe Monitore, sobald welche ausgegeben sind, dazu, was „Kreis Musterstadt“ und „ELW 1“ ausgeben. Keine Namen.',
    );
  });
});

describe('namenGrund (LLH-2334)', () => {
  it('nennt einen oder mehrere Namen, ohne Treffer nichts', () => {
    expect(namenGrund(['Müller'])).toBe(
      'Die Zusammenfassung enthält einen Namen aus dem Einsatz: Müller.',
    );
    expect(namenGrund(['Müller', 'Schmidt'])).toBe(
      'Die Zusammenfassung enthält Namen aus dem Einsatz: Müller, Schmidt.',
    );
    expect(namenGrund([])).toBeNull();
  });
});
