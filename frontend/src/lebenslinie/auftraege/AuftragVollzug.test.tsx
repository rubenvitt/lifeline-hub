import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Auftrag } from '../../api/types';
import { LESEN, rechteFuer } from '../../test/rechte';
import { setzeOnline } from '../../test/utils';
import { meldung } from '../meldungen/meldungFixture';
import {
  aendere,
  akte,
  amHandy,
  fuss,
  hell,
  ort,
  quittung,
  renderSeite,
  resetStand,
  stand,
} from './auftraegeUmgebung';
import { ABGENOMMEN, AUFGEHOBEN, auftrag, empfaenger, LAEUFT, VOLLZOGEN } from './auftragFixture';

// Die beiden Schritte mit Text, Vollzug und Aufheben, und der Fuß, der zu ihnen führt.

beforeEach(() => {
  localStorage.clear();
  resetStand();
});

const open = async (teil: Partial<Auftrag> = {}, ziel = 'auftraege?auftrag=1') => {
  stand.auftraege = [auftrag(1, teil), auftrag(2)];
  renderSeite(ziel);
  const a = await akte('Auftrag 1');
  await within(a).findByText('Auftragstext 1');
  await waitFor(() => expect(a.querySelector('.ll-akte-fuss')).not.toBeNull());
  return a;
};
const druecke = async (name: string | RegExp) =>
  userEvent.click(await screen.findByRole('button', { name }));
const waehle = async (name: string) => {
  await druecke('Mehr');
  await userEvent.click(await screen.findByRole('menuitem', { name }));
};
/** Die Taste im aufgeklappten Teil; die gleichnamige im Fuß ist dann verborgen, was jsdom nicht weiß. */
const sende = async (teil: string) =>
  userEvent.click(
    within(await screen.findByRole('group', { name: teil })).getByRole('button', { name: teil }),
  );
const feld = (name = 'Vollzugsmeldung') => screen.findByRole('textbox', { name });
const reload = () => act(() => stand.client.invalidateQueries());

describe('Fuß der Akte', () => {
  it.each([
    ['ohne Quittung', {}, ['Quittung eintragen', 'Vollzug melden']],
    [
      'ohne zwei Quittungen',
      { empfaenger: [empfaenger(1), empfaenger(2)] },
      ['Alle quittieren', 'Vollzug melden'],
    ],
    ['läuft', LAEUFT, ['Vollzug melden', 'Bearbeitung beginnen']],
    ['in Arbeit', { ...LAEUFT, bearbeitungsstatus: 'in_arbeit' as const }, ['Vollzug melden']],
    ['vollzogen', VOLLZOGEN, ['Abnehmen']],
  ])('%s: der nächste Schritt steht zuerst, höchstens zwei', async (_, teil, tasten) => {
    amHandy();
    await open(teil);
    await waitFor(() => expect(fuss()).toEqual(tasten));
    expect(hell()).toBe(tasten[0]);
  });

  it('stellt „Bearbeitung beginnen“ zum Stand, solange eine Quittung fehlt', async () => {
    amHandy();
    await open();
    const beimStand = () => document.querySelector<HTMLElement>('.ll-auftrag-fehlt');
    const taste = await waitFor(() =>
      within(beimStand()!).getByRole('button', { name: 'Bearbeitung beginnen' }),
    );
    await druecke('Mehr');
    expect(screen.queryByRole('menuitem', { name: 'Bearbeitung beginnen' })).toBeNull();
    await userEvent.keyboard('{Escape}');
    await userEvent.click(taste);
    await waitFor(() => expect(stand.schritte).toEqual(['beginne 1']));
    await waitFor(() => expect(within(beimStand()!).queryByRole('button')).toBeNull());
  });

  it('lässt „Bearbeitung beginnen“ im Fuß, wo der Schritt dort steht', async () => {
    amHandy();
    await open(LAEUFT);
    await waitFor(() => expect(fuss()).toContain('Bearbeitung beginnen'));
    expect(screen.getAllByRole('button', { name: 'Bearbeitung beginnen' })).toHaveLength(1);
  });

  it.each([
    ['abgenommen', ABGENOMMEN],
    ['aufgehoben', AUFGEHOBEN],
  ])('%s: kein Schritt, aber Drucken und Erinnern', async (_, teil) => {
    await open(teil);
    await waitFor(() => expect(fuss()).toEqual(['Mehr']));
    await druecke('Mehr');
    expect((await screen.findAllByRole('menuitem')).map((p) => p.textContent)).toEqual([
      'In 15 Minuten erinnern',
      'In 30 Minuten erinnern',
      'In 60 Minuten erinnern',
      'Drucken',
    ]);
    await userEvent.click(screen.getByRole('menuitem', { name: 'Drucken' }));
    await waitFor(() => expect(ort()).toBe('auftraege/1/druck'));
  });

  it('erinnern kann nur, wer Erinnerungen anlegen darf, auch wenn er Aufträge schreibt', async () => {
    const meine_rechte = rechteFuer('einsatzleitung');
    expect(meine_rechte).toContain('module:erinnerungen:write');
    stand.einsatz = {
      ...stand.einsatz,
      meine_rechte: meine_rechte.filter((r) => r !== 'module:erinnerungen:write'),
    };
    await open(VOLLZOGEN);
    await waitFor(() => expect(fuss()).toEqual(['Abnehmen', 'Mehr']));
    await druecke('Mehr');
    expect((await screen.findAllByRole('menuitem')).map((p) => p.textContent)).not.toContainEqual(
      expect.stringMatching(/erinnern/),
    );
  });

  it('ohne Schreibrecht steht der Grund da, und Drucken geht', async () => {
    stand.einsatz = { ...stand.einsatz, meine_rechte: LESEN };
    const a = await open(LAEUFT);
    expect(await within(a).findByText(/^Nur lesen, /)).toBeInTheDocument();
    expect(fuss()).toEqual(['Mehr']);
    await druecke('Mehr');
    expect(screen.getByRole('menuitem', { name: 'Drucken' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Zurücknehmen|eintragen/ })).toBeNull();
  });

  it('ohne Netz steht statt der Schritte der Grund', async () => {
    const a = await open(LAEUFT);
    act(() => setzeOnline(false));
    expect(await within(a).findByText('Ohne Verbindung nicht änderbar.')).toBeInTheDocument();
    expect(fuss()).toEqual(['Mehr']);
  });
});

describe('Vollzug melden', () => {
  it('klappt auf, der Fokus steht im Feld, und der Text ist Pflicht', async () => {
    await open(LAEUFT);
    await druecke('Vollzug melden');
    const f = await feld();
    expect(f).toHaveFocus();
    await sende('Vollzug melden');
    expect(f).toHaveAccessibleDescription(/Vollzugsmeldung fehlt/);
    expect(f).toHaveFocus();
    expect(stand.schritte).toEqual([]);
  });

  it('setzt den Text der verknüpften Meldung ein, hinter dem, was schon dasteht', async () => {
    const inhalt = 'Deich gesichert,\n 2 Mann bleiben';
    stand.meldungen = [meldung(5, { inhalt })];
    await open({ ...LAEUFT, meldung_id: 5, meldung_lfd_nr: 105 });
    await druecke('Vollzug melden');
    await userEvent.type(await feld(), 'Fertig.');
    await druecke('Text aus Meldung Nr. 105 einsetzen');
    await waitFor(async () => expect(await feld()).toHaveValue(`Fertig.\n${inhalt}`));
  });

  it('behält bei einer Ablehnung den Text und nennt den Grund', async () => {
    const a = await open(LAEUFT);
    stand.ablehnung = { vollziehe: 'Störung am Server' };
    await druecke('Vollzug melden');
    await userEvent.type(await feld(), 'Deich hält');
    await sende('Vollzug melden');
    expect(await within(a).findByRole('alert')).toHaveTextContent(
      'Auftrag 1 nicht vollzogen: Störung am Server',
    );
    expect(await feld()).toHaveValue('Deich hält');
  });
});

describe('Was jemand getippt hat', () => {
  it('lässt sich ohne Netz weiterschreiben; nur die Taste wartet', async () => {
    await open(LAEUFT);
    await druecke('Vollzug melden');
    await userEvent.type(await feld(), 'Deich');
    act(() => setzeOnline(false));
    const teil = screen.getByRole('group', { name: 'Vollzug melden' });
    expect(await within(teil).findByText('ohne Netz')).toBeInTheDocument();
    await userEvent.type(await feld(), ' hält');
    await sende('Vollzug melden');
    expect(stand.schritte).toEqual([]);
    expect(await feld()).toHaveValue('Deich hält');
  });

  it('bleibt bei einer anderen Frage, Suche und Eingrenzung, auch nach dem Schließen', async () => {
    await open(LAEUFT);
    await druecke('Vollzug melden');
    await userEvent.type(await feld(), 'Deich hält');
    // Mit offener Akte: eine andere Frage.
    await userEvent.click(screen.getByRole('button', { name: /^Quittung fehlt/ }));
    await waitFor(() => expect(ort()).toContain('frage=quittung'));
    expect(await feld()).toHaveValue('Deich hält');
    // Und von ganz woanders, mit einer anderen Adresse.
    act(() => stand.geh('/einsaetze/7/etb'));
    await screen.findByText('woanders');
    act(() => stand.geh('/einsaetze/7/auftraege?richtung=intern&q=text&auftrag=1'));
    expect(await feld()).toHaveValue('Deich hält');
  });

  it('gehört zu seinem Auftrag', async () => {
    await open(LAEUFT);
    await druecke('Vollzug melden');
    await userEvent.type(await feld(), 'Deich hält');
    act(() => stand.geh('/einsaetze/7/etb'));
    await screen.findByText('woanders');
    act(() => stand.geh('/einsaetze/7/auftraege?auftrag=2'));
    await akte('Auftrag 2');
    expect(screen.queryByRole('textbox', { name: 'Vollzugsmeldung' })).toBeNull();
  });

  it('bleibt lesbar, wenn jemand den Auftrag aufhebt: Tasten weg, Grund und Name stehen da', async () => {
    const a = await open(LAEUFT);
    await druecke('Vollzug melden');
    await userEvent.type(await feld(), 'Deich hält');
    aendere(1, () => AUFGEHOBEN);
    await reload();
    const teil = await within(a).findByRole('region', { name: 'Aufgehoben' });
    expect(teil).toHaveTextContent('Lage hat sich geändert');
    expect(teil).toHaveTextContent('M. Beispiel');
    expect(await feld()).toHaveValue('Deich hält');
    expect(await feld()).toHaveAttribute('readonly');
    expect(within(a).getByText(/inzwischen aufgehoben. Der Text ist nicht gesendet/)).toBeVisible();
    expect(
      within(a).queryByRole('button', { name: /Vollzug melden|eintragen|Abnehmen/ }),
    ).toBeNull();
    await druecke('Verwerfen');
    await waitFor(() =>
      expect(screen.queryByRole('textbox', { name: 'Vollzugsmeldung' })).toBeNull(),
    );
  });
});

describe('Der Text kam an, die Antwort nicht', () => {
  const ohneAntwort = async (was: 'vollziehe' | 'hebeAuf', name: string, teil: string) => {
    stand.antwortVerloren = was;
    await userEvent.type(await feld(name), ' Deich hält ');
    await sende(teil);
    await waitFor(() => expect(stand.schritte).toHaveLength(1));
    await reload();
  };

  it('Vollzug: schließt das Feld und behauptet nicht, er sei nicht gesendet', async () => {
    const a = await open(LAEUFT);
    await druecke('Vollzug melden');
    await ohneAntwort('vollziehe', 'Vollzugsmeldung', 'Vollzug melden');
    await within(a).findByRole('button', { name: 'Abnehmen' });
    await waitFor(() =>
      expect(screen.queryByRole('textbox', { name: 'Vollzugsmeldung' })).toBeNull(),
    );
    expect(a).toHaveTextContent('Deich hält');
    expect(document.body).not.toHaveTextContent(/nicht gesendet|nicht vollzogen/);
    // Auch nicht, wenn jemand den Vollzug zurücknimmt: Der Entwurf ist weg, nicht nur verborgen.
    aendere(1, () => ({ bearbeitungsstatus: 'offen', vollzogen_at: null, vollzugsmeldung: null }));
    await reload();
    await within(a).findByRole('button', { name: 'Vollzug melden' });
    expect(screen.queryByRole('textbox', { name: 'Vollzugsmeldung' })).toBeNull();
  });

  it('Aufheben: ebenso', async () => {
    const a = await open(LAEUFT);
    await waehle('Auftrag aufheben');
    await ohneAntwort('hebeAuf', 'Grund', 'Auftrag aufheben');
    await within(a).findByRole('region', { name: 'Aufgehoben' });
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Grund' })).toBeNull());
    expect(a).toHaveTextContent('Deich hält');
    expect(document.body).not.toHaveTextContent(/nicht gesendet|nicht aufgehoben/);
  });

  it('steht ein anderer Text am Auftrag, bleibt der eigene stehen', async () => {
    const a = await open(LAEUFT);
    await druecke('Vollzug melden');
    await userEvent.type(await feld(), 'Deich hält');
    aendere(1, () => ({ ...VOLLZOGEN, vollzugsmeldung: 'Deich hält nicht' }));
    await reload();
    expect(
      await within(a).findByText(/Vollzug ist inzwischen gemeldet. Der Text ist nicht gesendet/),
    ).toBeVisible();
    expect(await feld()).toHaveValue('Deich hält');
  });

  it('nach einem zurückgenommenen Vollzug lässt sich derselbe Text wieder schreiben', async () => {
    await open({ ...LAEUFT, vollzugsmeldung: 'Deich hält' });
    await druecke('Vollzug melden');
    await userEvent.type(await feld(), 'Deich hält');
    expect(await feld()).toHaveValue('Deich hält');
  });
});

describe('Aufheben', () => {
  it('verlangt den Grund und nennt die Folge, bevor es jemand tut', async () => {
    const a = await open(LAEUFT);
    await waehle('Auftrag aufheben');
    const f = await feld('Grund');
    expect(f).toHaveFocus();
    expect(within(a).getByText(/Lässt sich nicht zurücknehmen\./)).toBeInTheDocument();
    await sende('Auftrag aufheben');
    expect(f).toHaveAccessibleDescription(/Grund fehlt/);
    await userEvent.type(f, 'Lage geändert');
    await sende('Auftrag aufheben');
    await waitFor(() => expect(stand.schritte).toEqual(['hebeAuf 1 Lage geändert']));
    await waitFor(() => expect(quittung()).toContain('Auftrag 1 aufgehoben'));
    expect(screen.queryByRole('button', { name: /Zurücknehmen/ })).toBeNull();
  });
});

describe('Warum es nicht ging', () => {
  it('steht auch neben einem Sperrgrund', async () => {
    const a = await open(VOLLZOGEN);
    stand.ablehnung = { nimmAb: 'Störung am Server' };
    await druecke('Abnehmen');
    await within(a).findByText(/Störung am Server/);
    act(() => setzeOnline(false));
    await within(a).findByText('Ohne Verbindung nicht änderbar.');
    expect(within(a).getByRole('alert')).toHaveTextContent(
      'Auftrag 1 nicht abgenommen: Störung am Server',
    );
  });
});
