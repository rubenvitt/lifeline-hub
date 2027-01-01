import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { queueLeerenFuerTests } from '../../offline/queue';
import { resetStand, stand } from './betroffeneUmgebung';
import { saveGliederung } from './gliederungStore';
import { gesichtet, person } from './personFixture';

/** Drei Personen, R-001 nicht gesichtet. Vor jedem Test. */
export const resetBlick = async () => {
  await queueLeerenFuerTests();
  saveGliederung('sichtung');
  resetStand();
  stand.personen = [
    person(1, { name: 'Muster', vorname: 'Ida', zustand: 'Kopfplatzwunde' }),
    person(2, { ...gesichtet('sk3'), name: 'Beispiel' }),
    person(3, { ...gesichtet('sk2', '18:10'), name: 'Probe' }),
  ];
};
export const blick = () => screen.getByRole('complementary');
export const inBlick = () => within(blick());
export const openBlick = async (name: RegExp) => {
  await userEvent.click(await screen.findByRole('button', { name }));
  return blick();
};
export const flaeche = (name: string) => inBlick().getByRole('radio', { name });
/** Die Taste zum Sichten, gesperrt oder nicht. */
export const sichten = () =>
  inBlick().getByRole('button', { name: /sichten$|vormerken$|beantragen$/ });
export const waehle = (name: string) => userEvent.click(flaeche(name));
/** Jeder Aufruf an einer einzelnen Person. */
export const einzelne = () => stand.abrufe.filter((a) => /persons\/\d/.test(a));
export const reload = () => act(() => stand.client.invalidateQueries());
export const quittung = (text: string | RegExp) => screen.findByText(text);
export const taste = (name: string | RegExp) => inBlick().getByRole('button', { name });
export const tippe = (name: string | RegExp) => userEvent.click(taste(name));
export const feld = (name: string | RegExp) => inBlick().getByRole('textbox', { name });
/** Keine Handlung hat die Person geladen: Jeder solche Abruf stünde im Protokoll der Zugriffe. */
export const geladene = () => stand.abrufe.filter((a) => /^GET \/persons\/\d/.test(a));
