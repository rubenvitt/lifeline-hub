/**
 * Tastenkürzel für den Reiter „Tastenkürzel“ der Hilfe-Seitenleiste (LLH-1824). Die globalen
 * Mutationskürzel kommen aus `TASTATUR_AKTIONEN`, damit Übersicht und Tastenweg nicht auseinander
 * laufen; die übrigen stehen hier und nennen nur Kürzel, die der Code wirklich auswertet.
 *
 * Ohne Kapiteltexte (Haupt-Chunk, `hauptChunk.guard.test.ts`).
 */

import {
  DIALOG_SCHNELLAKTIONEN,
  TASTATUR_AKTIONEN,
  TASTATUR_AKTION_REIHENFOLGE,
} from '../command-palette/befehle';

export interface KuerzelEintrag {
  /** Gleichwertige Tastenwege, je eine Marke („⌘ S“, „⌘ ↵“). */
  tasten: string[];
  wirkung: string;
}

export interface KuerzelGruppe {
  titel: string;
  /** Modul, dem die Gruppe gehört; sie steht oben, wenn man auf seiner Seite ist. */
  modulKey?: string;
  eintraege: KuerzelEintrag[];
}

const primaer = (apple: boolean, taste: string) => (apple ? `⌘ ${taste}` : `Strg + ${taste}`);

function ueberall(apple: boolean): KuerzelGruppe {
  const aktionen: KuerzelEintrag[] = [];
  for (const id of TASTATUR_AKTION_REIHENFOLGE) {
    const kuerzel = TASTATUR_AKTIONEN[id].kuerzel(apple);
    if (kuerzel !== null)
      aktionen.push({ tasten: kuerzel.split(' / '), wirkung: TASTATUR_AKTIONEN[id].label });
  }
  return {
    titel: 'Überall',
    eintraege: [
      { tasten: [primaer(apple, 'K')], wirkung: 'Sprungpalette öffnen' },
      { tasten: ['?', 'F1'], wirkung: 'Hilfe zu dieser Seite' },
      // Dialogzeilen der Palette mit eigenem Kürzel (LLH-2312, „Erinnerung anlegen“).
      ...DIALOG_SCHNELLAKTIONEN.map((d) => ({ tasten: [d.kuerzel(apple)], wirkung: d.label })),
      ...aktionen,
    ],
  };
}

function inDerPalette(apple: boolean): KuerzelGruppe {
  return {
    titel: 'In der Sprungpalette',
    eintraege: [
      { tasten: ['↵'], wirkung: 'Treffer öffnen' },
      { tasten: [primaer(apple, '↵')], wirkung: 'Im anderen Fenster öffnen' },
      { tasten: ['→'], wirkung: 'Vorschau zeigen' },
      { tasten: ['Esc'], wirkung: 'Zurück oder schließen' },
    ],
  };
}

const IN_LISTEN: KuerzelGruppe = {
  titel: 'In Listen',
  eintraege: [{ tasten: ['/'], wirkung: 'Ins Suchfeld springen' }],
};

/** Gelten auf der Seite des neuen Rahmens (`lebenslinie/meldungen/useKuerzel.ts`), in Liste und Akte. */
const MELDUNGEN: KuerzelGruppe = {
  titel: 'Meldungen, neue Oberfläche',
  modulKey: 'meldungen',
  eintraege: [
    { tasten: ['G'], wirkung: 'Gelesen' },
    { tasten: ['L'], wirkung: 'In die Lage' },
    { tasten: ['A'], wirkung: 'Auftrag erteilen' },
    { tasten: ['E'], wirkung: 'Erledigt' },
    { tasten: ['/'], wirkung: 'Ins Suchfeld springen' },
  ],
};

/** Gelten im Seitenblick des neuen Rahmens (`lebenslinie/betroffene/Seitenblick.tsx`), außerhalb von Feldern. */
const SEITENBLICK: KuerzelGruppe = {
  titel: 'Person neben der Liste, neue Oberfläche',
  modulKey: 'personen',
  eintraege: [
    { tasten: ['1', '2', '3', '4'], wirkung: 'SK I bis SK IV wählen' },
    { tasten: ['T'], wirkung: 'tot wählen' },
    { tasten: ['U'], wirkung: 'unverletzt wählen' },
    { tasten: ['↑ ↓'], wirkung: 'Vorige oder nächste Person' },
    { tasten: ['↵'], wirkung: 'Akte öffnen, wird protokolliert' },
  ],
};

function module(apple: boolean): KuerzelGruppe[] {
  return [
    {
      titel: 'ETB',
      modulKey: 'etb',
      eintraege: [
        { tasten: ['↵'], wirkung: 'Einzeiligen Eintrag erfassen (nicht am Touch-Gerät)' },
        { tasten: [primaer(apple, '↵')], wirkung: 'Eintrag erfassen' },
        { tasten: ['/'], wirkung: 'Felder und Bausteine, am Zeilenanfang auch der Typ' },
        { tasten: ['@'], wirkung: 'Funkrufname für Von oder An' },
      ],
    },
    SEITENBLICK,
    MELDUNGEN,
    { ...MELDUNGEN, titel: 'Lagemeldungen, neue Oberfläche', modulKey: 'lagemeldungen' },
    {
      titel: 'Fernmeldeskizze',
      modulKey: 'fernmeldewesen',
      eintraege: [
        { tasten: ['V'], wirkung: 'Verbinden mit …' },
        { tasten: ['↵'], wirkung: 'Eigenschaften des Elements' },
        { tasten: ['Tab'], wirkung: 'Nächstes Element' },
        { tasten: ['Umschalt + Tab'], wirkung: 'Voriges Element' },
        { tasten: ['← ↑ → ↓'], wirkung: 'Verschieben' },
        { tasten: ['Umschalt + Pfeil'], wirkung: 'In großen Schritten verschieben' },
        { tasten: ['Alt + Pfeil'], wirkung: 'Größe eines Bereichs ändern' },
        { tasten: ['Entf', 'Rücktaste'], wirkung: 'Lösen oder entfernen' },
        { tasten: ['Menütaste', 'Umschalt + F10'], wirkung: 'Menü des Elements' },
        { tasten: [primaer(apple, 'Z')], wirkung: 'Rückgängig' },
        { tasten: [primaer(apple, 'Y'), primaer(apple, 'Umschalt + Z')], wirkung: 'Wiederholen' },
        { tasten: ['+'], wirkung: 'Vergrößern' },
        { tasten: ['−'], wirkung: 'Verkleinern' },
        { tasten: ['0'], wirkung: 'Einpassen' },
        { tasten: ['Esc'], wirkung: 'Meldung quittieren, dann Auswahl aufheben' },
      ],
    },
    {
      titel: 'Fernmeldeskizze: Verbinden mit …',
      modulKey: 'fernmeldewesen',
      eintraege: [
        { tasten: ['A–Z'], wirkung: 'Liste filtern' },
        { tasten: ['↑ ↓'], wirkung: 'Treffer wählen' },
        { tasten: ['↵'], wirkung: 'Übernehmen, weiter zur Art oder Betriebsart' },
        { tasten: ['Esc'], wirkung: 'Einen Schritt zurück, im ersten Schritt schließen' },
      ],
    },
    {
      titel: 'Lagekarte',
      modulKey: 'lagekarte',
      eintraege: [
        { tasten: ['Z'], wirkung: 'Taktisches Zeichen setzen (Schnellwahl)' },
        { tasten: ['Esc'], wirkung: 'Zeichnen, Stempel, Messen oder Fokus beenden' },
      ],
    },
  ];
}

/**
 * Gruppen für die Übersicht. Die Gruppe des aktuellen Moduls steht vorn, dann „Überall“, die
 * Sprungpalette, Listen und die übrigen Module.
 */
export function kuerzelGruppen(apple: boolean, aktuellerModulKey: string | null): KuerzelGruppe[] {
  const alleModule = module(apple);
  const eigene = alleModule.filter((g) => g.modulKey === aktuellerModulKey);
  const andere = alleModule.filter((g) => g.modulKey !== aktuellerModulKey);
  return [...eigene, ueberall(apple), inDerPalette(apple), IN_LISTEN, ...andere];
}
