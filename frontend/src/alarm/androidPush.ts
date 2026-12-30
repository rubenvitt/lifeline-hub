import { ApiError } from '../api/client';
import { ladeAndroidPushStand, meldeAndroidPushAb, meldeAndroidPushAn } from '../api/androidPush';
import { huelleHintergrund, type HuelleHintergrund } from '../huelle/faehigkeiten';
import { sicherEntfernen, sicherLesen, sicherSchreiben } from '../lib/sichererSpeicher';
import { stummeArten } from './eingaengeStumm';
import type { PushKanal } from './pushKanal';
import { MERKER_MIT_INHALT, type PushStand, type PushZustand } from './webPush';

/**
 * Meldungen bei geschlossener App in der Android-App (LLH-2633, ADR-0197): derselbe Schalter wie
 * Web Push und iOS-Push, aber der Empfang läuft über den Dauerdienst der App, ohne Google-Dienste.
 * Die Hülle liefert Kennung und Geheimnis je Server; die Seite meldet sie dem Server und schaltet
 * dann den Dienst ein.
 *
 * Wie bei iOS merkt sich der Browser je Person, dass der Schalter gewählt ist
 * ({@link androidPushMerker}); die nächste Sitzung meldet das Gerät still wieder an
 * ({@link abgleichen}), etwa nach einem Logout oder wenn der Dienst abgewiesen wurde. Das Geheimnis
 * steht in keinem Log und nie im Browserspeicher.
 */

export function androidPushMerker(benutzerId: number): string {
  return `lfh:android-push:${benutzerId}`;
}

type Zugang = Awaited<ReturnType<HuelleHintergrund['anmelden']>>;

function istVerweigert(e: unknown): boolean {
  return e instanceof Error && e.message === 'denied';
}

/** 404 (älterer Server) und 403 (Gerätekonto) heißen: hier gibt es den Schalter nicht. */
function ohneSchalter(e: unknown): boolean {
  return e instanceof ApiError && (e.status === 404 || e.status === 403);
}

function gleicheArten(a: readonly string[], b: readonly string[]): boolean {
  const menge = new Set(a);
  return menge.size === new Set(b).size && b.every((art) => menge.has(art));
}

let anmeldeKette: Promise<unknown> = Promise.resolve();

/** Meldet das Gerät am Server an und schaltet dann den Dienst ein; eine Anmeldung nach der anderen. */
function anmelden(h: HuelleHintergrund, z: Zugang, inhalt: boolean): Promise<void> {
  const schritt = anmeldeKette.then(async () => {
    await meldeAndroidPushAn({
      kennung: z.registration_id,
      geheimnis: z.secret,
      inhalt,
      stumm: [...stummeArten()],
    });
    await h.starten();
  });
  anmeldeKette = schritt.catch(() => undefined);
  return schritt;
}

async function zugang(h: HuelleHintergrund): Promise<Zugang | null> {
  try {
    return await h.anmelden();
  } catch (e) {
    if (istVerweigert(e)) return null;
    throw e;
  }
}

async function ladeStand(): Promise<PushStand> {
  const h = huelleHintergrund();
  if (h == null) return { zustand: 'fehlt', inhalt: false };
  let geraet: Awaited<ReturnType<HuelleHintergrund['stand']>>;
  try {
    geraet = await h.stand();
  } catch {
    return { zustand: 'fehlt', inhalt: false };
  }
  let stand: Awaited<ReturnType<typeof ladeAndroidPushStand>>;
  try {
    stand = await ladeAndroidPushStand(geraet.registration_id);
  } catch (e) {
    if (ohneSchalter(e)) return { zustand: 'fehlt', inhalt: false };
    throw e;
  }
  if (geraet.permission === 'denied') return { zustand: 'blockiert', inhalt: false };
  return stand.angemeldet && geraet.active
    ? { zustand: 'an', inhalt: stand.inhalt, akkuOptimiert: geraet.battery_optimized }
    : { zustand: 'aus', inhalt: false };
}

async function einschalten(benutzerId: number): Promise<PushZustand> {
  const h = huelleHintergrund();
  if (h == null) return 'fehlt';
  const z = await zugang(h);
  if (z == null) return 'blockiert';
  await anmelden(h, z, false);
  sicherSchreiben(androidPushMerker(benutzerId), '1');
  return 'an';
}

async function inhaltSetzen(benutzerId: number, an: boolean): Promise<boolean> {
  const h = huelleHintergrund();
  if (h == null) throw new Error('Kein Dauerdienst in dieser Hülle');
  const z = await zugang(h);
  if (z == null) throw new Error('Berechtigung verweigert');
  await anmelden(h, z, an);
  sicherSchreiben(androidPushMerker(benutzerId), an ? MERKER_MIT_INHALT : '1');
  return an;
}

/** Schalter aus: erst der Merker, damit ein halber Abbruch nicht wieder anmeldet. */
async function ausschalten(benutzerId: number): Promise<PushZustand> {
  sicherEntfernen(androidPushMerker(benutzerId));
  const h = huelleHintergrund();
  if (h == null) return 'aus';
  const { registration_id: kennung } = await h.stand();
  if (kennung != null) await meldeAndroidPushAb(kennung);
  await h.abmelden();
  return 'aus';
}

/**
 * Nach jeder bestätigten Anmeldung und jedem Umschalten von „Stumm auf diesem Gerät“: Hat diese
 * Person den Schalter auf diesem Gerät gewählt, meldet es das Gerät mit der aktuellen Wahl an und
 * schaltet den Dienst ein. Fragt nie nach der Freigabe und wirft nie. `nurBeiBedarf`
 * (Seitenstart): steht alles schon so, bleibt es stehen.
 */
async function abgleichen(
  benutzerId: number,
  { nurBeiBedarf = false }: { nurBeiBedarf?: boolean } = {},
): Promise<void> {
  try {
    const h = huelleHintergrund();
    const merker = h != null ? sicherLesen(androidPushMerker(benutzerId)) : null;
    if (h == null || merker == null) return;
    const geraet = await h.stand();
    if (geraet.permission !== 'granted') return;
    const z = await h.anmelden();
    const stand = await ladeAndroidPushStand(z.registration_id);
    const inhalt = merker === MERKER_MIT_INHALT;
    if (
      nurBeiBedarf &&
      geraet.active &&
      stand.angemeldet &&
      stand.an_dieser_sitzung &&
      stand.inhalt === inhalt &&
      gleicheArten(stand.stumm, stummeArten())
    ) {
      return;
    }
    await anmelden(h, z, inhalt);
  } catch {
    // Älterer Server, offline oder ohne Brücke: die App meldet weiter, solange sie offen ist.
  }
}

/** Öffnet die Akku-Einstellung des Systems (Hinweis am Schalter). */
export function androidAkkuEinstellungen(): void {
  void huelleHintergrund()
    ?.akkuEinstellungen()
    .catch(() => undefined);
}

export const androidPushKanal: PushKanal = {
  ladeStand,
  einschalten,
  ausschalten,
  inhaltSetzen,
  abgleichen,
};
