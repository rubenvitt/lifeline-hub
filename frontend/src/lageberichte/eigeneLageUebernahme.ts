import type { AbrufZustand } from '../api/abrufZustand';
import { ladeFuehrungsstelle, ladeMitglieder } from '../api/einsaetze';
import { listeAbschnitte } from '../api/einsatzabschnitte';
import { listeEinheiten } from '../api/einheiten';
import { listeEinsatzFahrzeuge, listEntlasseneFahrzeuge } from '../api/einsatzFahrzeuge';
import { listEinsatzMaterial, listEntlassenesMaterial } from '../api/einsatzMaterial';
import { listeEinsatzPersonal, listEntlassenesPersonal } from '../api/einsatzPersonal';
import { einsatzKeys } from '../api/queryKeys';
import type { ModulFreigaben } from '../api/types';
import { gemeinsamerDatenstand } from '../components/Datenstand';
import { istKeyFreigegeben } from '../einsatz/modulRegistry';
import {
  type BeendeteKraft,
  toEntlassene,
  toEntlasseneFahrzeuge,
  toHerausgenommenesMaterial,
} from '../kraefte/entlassene';
import { baueKraeftebild, rendereMeldebildMarkdown } from '../kraefte/kraeftebild';
import {
  buildFuehrungsorganisation,
  renderFuehrungsorganisationMarkdown,
  wurzelFuehrungsstelle,
} from '../pages/einsatzabschnitte/fuehrungsorganisation';
import { einsatzleiterDarstellung } from '../einsatz/einsatzleiter';
import { fuehrungsfunktionZeilen } from '../fuehrung/besetzungAusMitgliedern';
import { ZUSTAND_GRUND } from '../api/abrufZustand';
import { gesperrt, ladeListe, type Geladen, type UebernahmeQuelle } from './uebernahmeQuelle';
import { datenstandAufServeruhr } from '../offline/serveruhr';

/**
 * Die Listen der beiden Teile, mit dem Modul, das ihren Pfad freigibt (`PFAD_KEY`), und ob die
 * Führungsorganisation ohne sie nicht auskommt. Die Teilmengen werden hieraus gefiltert, nicht als
 * String-Arrays geschrieben: die hielte der Query-Key-Guard für Inline-Keys.
 */
const LISTE = {
  abschnitte: { modul: 'einsatzabschnitte', name: 'Abschnitte', organisation: true },
  einheiten: { modul: 'einheiten', name: 'Einheiten', organisation: false },
  personal: { modul: 'personal', name: 'Personal', organisation: false },
  fahrzeuge: { modul: 'fahrzeuge', name: 'Fahrzeuge', organisation: false },
  material: { modul: 'material', name: 'Material', organisation: false },
} as const;
type Liste = keyof typeof LISTE;

/**
 * Das Kräftemeldebild braucht alle fünf Listen (in der Reihenfolge von `LISTE`): sein Renderer rechnete eine fehlende als 0 und
 * bleibt unverändert („gleicher Text wie die Einzelübernahme“, design.md D3). Die
 * Führungsorganisation braucht nur die Abschnitte; fehlende Einheiten und Mitglieder führt ihr
 * Renderer selbst.
 */
const MELDEBILD = Object.keys(LISTE) as readonly Liste[];
const ORGANISATION = MELDEBILD.filter((l) => LISTE[l].organisation);

const nichtFrei = (listen: readonly Liste[], freigaben: ModulFreigaben) =>
  listen.filter((l) => !istKeyFreigegeben(LISTE[l].modul, freigaben)).map((l) => LISTE[l].name);

/** „— nicht freigegeben (Personal); nicht geladen (Material)“: je Grund die betroffenen Listen. */
function fehlt(zustaende: [Liste, AbrufZustand][]): string {
  const jeGrund = new Map<string, string[]>();
  for (const [liste, zustand] of zustaende) {
    if (zustand === 'daten') continue;
    const grund = ZUSTAND_GRUND[zustand];
    jeGrund.set(grund, [...(jeGrund.get(grund) ?? []), LISTE[liste].name]);
  }
  return `— ${[...jeGrund].map(([grund, namen]) => `${grund} (${namen.join(', ')})`).join('; ')}`;
}

const teilFehlt = (titel: string, zustaende: [Liste, AbrufZustand][]) =>
  `# ${titel}\n\n${fehlt(zustaende)}\n`;

/** Eine Nachweis-Liste oder `null` („nicht geladen“), wenn ihr Abruf scheiterte. */
const nachweis = <T>(liste: Geladen<T[]>, zu: (l: T[]) => BeendeteKraft[]) =>
  liste.zustand === 'daten' ? zu(liste.daten) : null;

/**
 * „Aus Meldebild und Führungsorganisation übernehmen“ im Abschnitt „Eigene Lage“ (LFH-870, Spec
 * `lagevortrag-uebernahme`). Beide Teile mit den Renderern der Einzelübernahmen, für den ganzen
 * Einsatz (ohne Filter), jeder mit dem Stand seiner ältesten Liste. Rechnet keine Zahl selbst.
 */
export const EIGENE_LAGE_QUELLE: UebernahmeQuelle = {
  knopf: 'Aus Kräfteübersicht und Führungsorganisation übernehmen',
  ersetzenTitel: 'Eigene Lage ersetzen?',
  ersetzenText: 'Vorhandener Text wird ersetzt.',
  verfuegbar: (freigaben) => {
    const meldebild = nichtFrei(MELDEBILD, freigaben);
    const organisation = nichtFrei(ORGANISATION, freigaben);
    if (meldebild.length === 0 || organisation.length === 0) return { frei: true };
    return {
      frei: false,
      grund:
        `Kräfteübersicht nicht freigegeben (${meldebild.join(', ')}), ` +
        `Führungsorganisation nicht freigegeben (${organisation.join(', ')})`,
    };
  },
  erzeuge: async ({ qc, einsatzId, freigaben, dtg }) => {
    const frei = (l: Liste) => istKeyFreigegeben(LISTE[l].modul, freigaben);
    // Nur was frei ist, geht an den Server: ein Abruf auf Verdacht endete in 403 (Spec
    // `modul-freigabe`). Abschnitte und Einheiten teilen sich beide Teile.
    const lade = <T>(l: Liste, key: readonly unknown[], fn: () => Promise<T[]>) =>
      frei(l) ? ladeListe<T[]>(qc, key, fn, []) : Promise.resolve(gesperrt<T[]>([]));
    const [
      abschnitte,
      einheiten,
      personal,
      entlassene,
      fahrzeuge,
      fahrzeugeEntlassene,
      material,
      materialEntlassen,
      mitglieder,
      fuehrungsstelle,
    ] = await Promise.all([
      lade('abschnitte', einsatzKeys.abschnitte(einsatzId), () => listeAbschnitte(einsatzId)),
      lade('einheiten', einsatzKeys.einheiten(einsatzId), () => listeEinheiten(einsatzId)),
      lade('personal', einsatzKeys.personal(einsatzId), () => listeEinsatzPersonal(einsatzId)),
      // Nachweis der beendeten Kräfte (LLH-1079, LLH-1235): fehlt eine Liste, sagt der Block
      // „nicht geladen“.
      lade('personal', einsatzKeys.personalEntlassene(einsatzId), () =>
        listEntlassenesPersonal(einsatzId),
      ),
      lade('fahrzeuge', einsatzKeys.fahrzeuge(einsatzId), () => listeEinsatzFahrzeuge(einsatzId)),
      lade('fahrzeuge', einsatzKeys.fahrzeugeEntlassene(einsatzId), () =>
        listEntlasseneFahrzeuge(einsatzId),
      ),
      lade('material', einsatzKeys.material(einsatzId), () => listEinsatzMaterial(einsatzId)),
      lade('material', einsatzKeys.materialEntlassene(einsatzId), () =>
        listEntlassenesMaterial(einsatzId),
      ),
      // Die Führungsfunktionen EL und S1–S7 aus den Mitgliedern (i6k6mzed, D7): kein Modul.
      ladeListe(qc, einsatzKeys.mitglieder(einsatzId), () => ladeMitglieder(einsatzId), null),
      // Die Führungsstelle braucht kein Modul (LFH-849); sie trägt den Einsatzleiter (LFH-1199)
      // und die Wurzel (LFH-1181). Gescheitert bleibt die Wurzel wie ohne sie, wie im Organigramm.
      ladeListe(
        qc,
        einsatzKeys.fuehrungsstelle(einsatzId),
        () => ladeFuehrungsstelle(einsatzId),
        null,
      ),
    ]);
    const listen: Record<Liste, Geladen<unknown[]>> = {
      abschnitte,
      einheiten,
      personal,
      fahrzeuge,
      material,
    };
    const zustaende = (teil: readonly Liste[]): [Liste, AbrufZustand][] =>
      teil.map((l) => [l, listen[l].zustand]);
    // Der Datenstand ist Geräteuhr und steht im Bericht neben Serverzeiten (LLH-2417).
    const stand = (...teil: Array<Geladen<unknown> | null>) =>
      dtg(
        datenstandAufServeruhr(gemeinsamerDatenstand(...teil.map((g) => g?.stand))).toISOString(),
      );

    const meldebild = zustaende(MELDEBILD).every(([, z]) => z === 'daten')
      ? rendereMeldebildMarkdown(
          baueKraeftebild(
            abschnitte.daten,
            einheiten.daten,
            personal.daten,
            fahrzeuge.daten,
            material.daten,
          ),
          stand(abschnitte, einheiten, personal, fahrzeuge, material),
          {
            personal: nachweis(entlassene, toEntlassene),
            fahrzeuge: nachweis(fahrzeugeEntlassene, toEntlasseneFahrzeuge),
            material: nachweis(materialEntlassen, toHerausgenommenesMaterial),
            dtg,
          },
        )
      : teilFehlt('Kräfteübersicht', zustaende(MELDEBILD));

    const organisation =
      abschnitte.zustand === 'daten'
        ? renderFuehrungsorganisationMarkdown(
            buildFuehrungsorganisation(
              abschnitte.daten,
              einheiten.zustand === 'daten' ? einheiten.daten : null,
            ),
            {
              stand: stand(
                abschnitte,
                einheiten.zustand === 'daten' ? einheiten : null,
                mitglieder,
              ),
              // Wie im Organigramm: gescheitert „nicht geladen“, ohne Träger keine Zeile.
              fuehrungsfunktionen:
                mitglieder.zustand === 'daten' && mitglieder.daten != null
                  ? fuehrungsfunktionZeilen(mitglieder.daten)
                  : 'fehler',
              einheitenZustand: einheiten.zustand,
              fuehrungsstelle: wurzelFuehrungsstelle(fuehrungsstelle.daten),
              einsatzleiter: einsatzleiterDarstellung(fuehrungsstelle),
              dtg,
            },
          )
        : teilFehlt('Führungsorganisation', zustaende(ORGANISATION));

    return `${meldebild}\n${organisation}`;
  },
};
