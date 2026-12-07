import { matchRoutes, type RouteObject } from 'react-router';
import { huellePlatform, inHuelle } from '../huelle/faehigkeiten';

/**
 * Der Rückmeldeweg (LLH-2285, vorher LLH-1549): „E-Mail schreiben“ in der Übersicht der Hilfe
 * öffnet eine E-Mail an {@link RUECKMELDUNG_EMAIL}, vorbefüllt mit Version, Oberfläche und dem
 * Bereich der App. Dieselben Angaben stehen daneben zum Kopieren, für Rechner ohne Mailprogramm.
 * Das GitHub-Formular verlangte eine Anmeldung bei GitHub und ist nicht mehr verlinkt.
 *
 * NUR DAS ROUTENMUSTER (`/einsatz/:id/etb`), nie der echte Pfad: Eine Mail wird weitergeleitet,
 * und Kennungen aus dem Einsatz verlassen die Installation nicht. Kein Name, kein Einsatz, kein
 * Server.
 */
export const RUECKMELDUNG_EMAIL = 'rueckmeldung@lifeline-hub.de';

/** Betreff der vorbefüllten E-Mail. */
const BETREFF = 'Rückmeldung';

let gemerkteRouten: RouteObject[] | null = null;

/**
 * Die Routen der App, einmal beim Start gesetzt (`main.tsx`). Ein Import von `appRouten` in die
 * Hilfe wäre ein Kreis (App → Hilfe → App); ohne gemerkte Routen fehlt der
 * Bereich, die Meldung geht trotzdem.
 */
export function merkeRouten(routen: RouteObject[]): void {
  gemerkteRouten = routen;
}

/** `/einsatz/:id/etb` zum Pfad `/einsatz/42/etb`; `''`, wenn keine Route passt. */
export function routenMuster(routen: RouteObject[], pfad: string): string {
  const treffer = matchRoutes(routen, pfad);
  if (!treffer) return '';
  let teile: string[] = [];
  for (const { route } of treffer) {
    const stueck = route.path;
    if (!stueck) continue;
    if (stueck.startsWith('/')) teile = [stueck.slice(1)];
    else teile.push(stueck);
  }
  return `/${teile.filter(Boolean).join('/')}`.replace(/\/{2,}/g, '/');
}

/**
 * Routenmuster zum Pfad über die beim Start gemerkten Routen; `''` ohne gemerkte Routen oder
 * ohne Treffer. Für den Absturzbericht (`api/clientFehler.ts`), der `App.tsx` aus demselben
 * Grund nicht importiert. Suche und Anker fallen weg, sie tragen Kennungen.
 */
export function gemerktesRoutenMuster(pfad: string): string {
  if (!gemerkteRouten) return '';
  return routenMuster(gemerkteRouten, pfad.split(/[?#]/)[0]);
}

/** Oberfläche je Plattform der Hülle (iOS: t39ltxxi, Android: LLH-1989, Desktop: LLH-1982). */
const OBERFLAECHE_JE_PLATTFORM: Readonly<Record<string, string>> = {
  ios: 'iOS-App',
  android: 'Android-App',
  macos: 'Desktop-App (macOS)',
  windows: 'Desktop-App (Windows)',
};

/**
 * Oberfläche nach der Plattform der Hülle. Eine Hülle ohne oder mit unbekannter Plattform
 * (Desktop-Hülle vor LLH-1982) heißt „Desktop-App“; am gekoppelten Gerät steht das Gerät davor.
 */
function oberflaecheText(huelle: boolean, platform: string | null, geraet: boolean): string {
  const bekannt = platform ? OBERFLAECHE_JE_PLATTFORM[platform] : undefined;
  const oberflaeche = bekannt ?? (huelle ? 'Desktop-App' : 'Browser');
  return geraet ? `Gekoppeltes Gerät · ${oberflaeche}` : oberflaeche;
}

/**
 * Die Angaben zur Rückmeldung, eine Zeile je Angabe; ohne passende Route fehlt der Bereich.
 * Stehen in der Hilfe zum Kopieren und im Text der vorbefüllten E-Mail.
 */
export function rueckmeldungsAngaben({
  version,
  pfad,
  routen = gemerkteRouten,
  huelle = inHuelle(),
  platform = huellePlatform(),
  geraet = false,
}: {
  version: string;
  pfad: string;
  routen?: RouteObject[] | null;
  huelle?: boolean;
  platform?: string | null;
  geraet?: boolean;
}): string {
  const zeilen = [
    `Version: ${version}`,
    `Oberfläche: ${oberflaecheText(huelle, platform, geraet)}`,
  ];
  const muster = routen ? routenMuster(routen, pfad) : '';
  if (muster) zeilen.push(`Bereich der App: ${muster}`);
  return zeilen.join('\n');
}

/**
 * `mailto:` an die Rückmeldeadresse mit Betreff und den Angaben im Text, dahinter Platz für die
 * Beobachtung. `encodeURIComponent` statt `URLSearchParams`: Mailprogramme lesen `+` nicht als
 * Leerzeichen.
 */
export function rueckmeldungsMailto(angaben: string): string {
  const betreff = encodeURIComponent(BETREFF);
  const text = encodeURIComponent(`${angaben}\n\n`);
  return `mailto:${RUECKMELDUNG_EMAIL}?subject=${betreff}&body=${text}`;
}
