import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderMitProviders } from '../test/utils';
import ModulAkkordeon, { akkordeonKopfStil } from './ModulAkkordeon';
import { kategorien } from './modulRegistry';
import { freigabenFixture } from '../test/fixtures';
import { dichten, farbenDunkel } from '../theme/tokens';
import { queryNavEintrag } from './navEintragTest';

function zeige(props: Partial<React.ComponentProps<typeof ModulAkkordeon>> = {}) {
  return renderMitProviders(
    <ModulAkkordeon
      einsatzId={1}
      kategorien={kategorien}
      offeneKategorie="erfassung"
      aktiverModulKey="etb"
      onKategorieKlick={() => {}}
      onModulKlick={() => {}}
      {...props}
    />,
  );
}

describe('ModulAkkordeon', () => {
  it('reicht Navigationszähler an die gemeinsame Modulliste durch', async () => {
    zeige({
      offeneKategorie: 'kommunikation',
      zaehler: { chat: { wert: 3, beschreibung: '3 ungelesene Chat-Nachrichten' } },
    });
    expect(
      screen.getByRole('link', { name: 'Chat, 3 ungelesene Chat-Nachrichten' }),
    ).toBeInTheDocument();
  });

  it('listet Kategorie-Kopfzeilen mit aria-expanded und nur unter der offenen die Module', () => {
    zeige();
    // Genau EINE Navigation, und sie heißt NICHT „Kategorien" — sonst wird
    // `getByRole('navigation', { name: 'Kategorien' })` mehrdeutig, sobald
    // Rail und Akkordeon in einem Zwischenzustand gleichzeitig im Baum stehen.
    expect(screen.getByRole('navigation', { name: 'Einsatz-Navigation' })).toBeInTheDocument();
    expect(screen.getAllByRole('navigation')).toHaveLength(1);

    // Je Kategorie eine Kopfzeile, genau eine davon aufgeklappt.
    const kopfzeilen = kategorien.map((k) => screen.getByRole('button', { name: k.label }));
    expect(kopfzeilen).toHaveLength(kategorien.length);
    expect(screen.getAllByRole('button', { expanded: true })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Betroffene & Schäden' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );

    // Module stehen nur unter der offenen Kategorie, als Links (LLH-1732); die Kopfzeilen bleiben
    // Knöpfe, sie klappen nur.
    expect(screen.getByRole('link', { name: 'Betroffene' })).toBeInTheDocument();
    expect(queryNavEintrag('Lagekarte')).not.toBeInTheDocument();
  });

  it('meldet den Klick auf eine Kopfzeile mit ihrem Kategorie-Schlüssel', async () => {
    const onKategorieKlick = vi.fn();
    zeige({ onKategorieKlick });
    await userEvent.click(screen.getByRole('button', { name: 'Lage' }));
    expect(onKategorieKlick).toHaveBeenCalledWith('lage');
  });

  it('meldet den Klick auf ein Modul mit dem Registry-Eintrag', async () => {
    const onModulKlick = vi.fn();
    zeige({ onModulKlick });
    await userEvent.click(screen.getByRole('link', { name: 'Betroffene' }));
    expect(onModulKlick).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'personen' }),
      '/einsaetze/1/personen',
    );
  });

  it('zeigt ohne offene Kategorie nur die Kopfzeilen', () => {
    zeige({ offeneKategorie: null });
    expect(screen.queryAllByRole('button', { expanded: true })).toHaveLength(0);
    expect(queryNavEintrag('Betroffene')).not.toBeInTheDocument();
  });

  it('reicht Sperre und Ausblendung der Modulliste durch (LFH-132/LFH-669)', () => {
    zeige({
      freigaben: freigabenFixture({
        schaeden: { zugriff: false },
        tiere: { sichtbar: false, zugriff: false },
      }),
    });
    expect(screen.getByRole('button', { name: 'Schäden' })).toBeDisabled();
    expect(queryNavEintrag('Tiere')).not.toBeInTheDocument();
  });

  it('bleibt in der Breite fluide — der Drawer gibt sie vor, nicht das Akkordeon', () => {
    // Eine feste Pixelbreite hier machte den Drawer-Token wirkungslos und
    // erzeugte auf dem Handschirm einen waagerechten Überlauf.
    const nav = zeige().container.querySelector('nav')!;
    expect(['', '100%']).toContain(nav.style.width);
  });
});

/**
 * Die Kopfzeile OHNE zu rendern (LFH-537): `test/utils.tsx` montiert ein nacktes
 * `ConfigProvider`, `useToken()` liefert dort den antd-Seed (`controlHeight: 32`). Ein Test am
 * gerenderten Knopf sähe deshalb 48 — mit `Math.max` wie mit einer festen 48 — und belegte die
 * Staffel nicht. Bauform wie `IconRail.test.tsx`; die Böden stehen als LITERALE da, sonst
 * prüfte der Test den Token gegen sich selbst.
 */
describe('ModulAkkordeon · Dichte der Kopfzeile', () => {
  const tokenFuer = (s: keyof typeof dichten) => ({
    controlHeight: dichten[s].zeilenhoehe,
    padding: dichten[s].abstand.md,
    marginSM: dichten[s].abstand.sm,
  });
  const hoehe = (s: keyof typeof dichten) =>
    akkordeonKopfStil(tokenFuer(s), farbenDunkel, { offen: false }).minHeight;

  it('hält den A1-Boden von 48 px und wächst in `handschuh` auf 72', () => {
    // `Math.max`, nicht `??`: mit `??` stände in `kompakt` 30, mit fester 48 in `handschuh` 48.
    // Der Drawer ist der Berührungsfall — genau dort darf die Handschuh-Stufe nicht fehlen.
    expect(hoehe('kompakt')).toBe(48);
    expect(hoehe('komfortabel')).toBe(48);
    expect(hoehe('handschuh')).toBe(72);
  });

  it('trägt ZWEI Angaben, nicht eine (LFH-365)', () => {
    // Konkreter Wert als LITERAL: waagerecht `padding` der Stufe (24 in `handschuh`).
    const stil = akkordeonKopfStil(tokenFuer('handschuh'), farbenDunkel, { offen: false });
    expect(stil.minHeight).toBe(72);
    expect(stil.padding).toBe('0 24px');
  });

  it('zeigt die offene Kategorie mit Fläche und Ortsmarke, die geschlossene gedämpft', () => {
    const offen = akkordeonKopfStil(tokenFuer('kompakt'), farbenDunkel, { offen: true });
    const zu = akkordeonKopfStil(tokenFuer('kompakt'), farbenDunkel, { offen: false });
    expect(offen.background).toBe(farbenDunkel.flaeche3);
    // Ortsmarke in der Bedienfarbe wie in Rail und Modulpanel (eon26eat D7).
    expect(offen.boxShadow).toBe(`inset 2px 0 0 ${farbenDunkel.bedien}`);
    expect(offen.color).toBe(farbenDunkel.text);
    expect(zu.background).toBe('transparent');
    expect(zu.boxShadow).toBe('none');
    expect(zu.color).toBe(farbenDunkel.gedaempft);
  });
});

describe('ModulAkkordeon · Sprungmarken', () => {
  it('führt die Marken des Fernmeldewesens im Drawer hinter „Fernmeldewesen“ (LLH-1180)', () => {
    zeige({
      offeneKategorie: 'kommunikation',
      aktiverModulKey: 'chat',
      freigaben: freigabenFixture(),
    });
    const knoepfe = screen.getAllByRole('link').map((b) => b.textContent);
    const modul = knoepfe.findIndex((t) => t?.startsWith('Fernmeldewesen'));
    expect(modul).toBeGreaterThanOrEqual(0);
    expect(knoepfe.slice(modul + 1, modul + 3)).toEqual(['Fernmeldeskizze', 'Kommunikationsplan']);
  });

  it('sperrt sie im Drawer mit dem Fernmeldewesen und lässt sie mit ausgeblendetem Fernmeldewesen weg', () => {
    const { unmount } = zeige({
      offeneKategorie: 'kommunikation',
      freigaben: freigabenFixture({ fernmeldewesen: { zugriff: false } }),
    });
    expect(screen.getByRole('button', { name: /^Kommunikationsplan, springt zu/ })).toBeDisabled();
    unmount();
    zeige({
      offeneKategorie: 'kommunikation',
      freigaben: freigabenFixture({ fernmeldewesen: { sichtbar: false, zugriff: false } }),
    });
    expect(screen.queryByRole('button', { name: /^Kommunikationsplan, springt zu/ })).toBeNull();
  });
});
