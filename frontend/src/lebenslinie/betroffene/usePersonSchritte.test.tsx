import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { einsatzKeys } from '../../api/queryKeys';
import type { Sichtung } from '../../api/types';
import { renderSeite, stand } from './betroffeneUmgebung';
import {
  einzelne,
  flaeche,
  inBlick,
  openBlick,
  quittung,
  resetBlick,
  sichten,
  waehle,
} from './blickUmgebung';
import { gesichtet, person } from './personFixture';
import { applySichtung } from './usePersonSchritte';

beforeEach(() => {
  localStorage.clear();
  return resetBlick();
});

describe('applySichtung', () => {
  const sk1 = {
    kategorie: 'sk1',
    gesichtet_at: gesichtet('sk1', '18:20').aktuelle_sichtung_at,
  } as Sichtung;

  it('trägt sie ein und macht aus „erfasst“ „betroffen“', () => {
    const neu = applySichtung(person(1, { status: 'erfasst' }), sk1);
    expect(neu).toMatchObject({ aktuelle_sichtung: 'sk1', status: 'betroffen' });
  });

  it('eine jüngere fremde bleibt stehen', () => {
    const neu = applySichtung(person(1, gesichtet('sk2', '18:30')), sk1);
    expect(neu.aktuelle_sichtung).toBe('sk2');
  });
});

describe('sichte', () => {
  it('macht eine gemerkte Akte alt, lädt sie aber nicht', async () => {
    renderSeite();
    await openBlick(/R-001/);
    const key = einsatzKeys.person(7, 101);
    stand.client.setQueryDefaults(key, { gcTime: Infinity });
    stand.client.setQueryData(key, { id: 101 });
    await waehle('SK I, akut');
    await userEvent.click(sichten());
    await quittung('R-001 auf SK I gesichtet');
    expect(stand.client.getQueryState(key)?.isInvalidated).toBe(true);
    await waitFor(() =>
      expect(stand.abrufe.filter((a) => a === 'GET /persons').length).toBeGreaterThan(1),
    );
    expect(einzelne()).toEqual(['POST /persons/101/triage']);
  });

  it('bekommt sie keine Antwort, ist sie vorgemerkt, und der Status wartet auf die Person', async () => {
    stand.ablehnung.sichte = 'netz';
    renderSeite();
    await openBlick(/R-001/);
    await waehle('tot');
    await userEvent.click(inBlick().getByRole('checkbox'));
    await userEvent.click(sichten());
    expect(await inBlick().findByRole('alert')).toHaveTextContent(
      'R-001 auf tot vorgemerkt. Status nicht auf verstorben gesetzt',
    );
    expect(stand.schritte).toEqual(['sichte 101 tot']);
    expect(screen.getByRole('button', { name: 'R-001 auf verstorben setzen' })).toBeVisible();
    expect(flaeche('tot')).not.toBeChecked();
  });
});
