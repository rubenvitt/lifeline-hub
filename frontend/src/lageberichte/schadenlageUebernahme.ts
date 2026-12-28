import type { AbrufZustand } from '../api/abrufZustand';
import { gefahrengebietName, ladeMatrix } from '../api/gefahren';
import type {
  GefahrBewertung,
  Gefahrengebiet,
  ModulFreigaben,
  PegelAnzeige,
  WetterAnzeige,
  WetterWarnung,
} from '../api/types';
import { wetterAbfrage } from '../api/wetter';
import { gemeinsamerDatenstand } from '../components/Datenstand';
import { istKeyFreigegeben, modulName } from '../einsatz/modulRegistry';
import { baueLagebild, kennzahlReihe, type Lagebild } from '../pages/lage-dashboard/lagebild';
import { ladeLagebasis, type GeladeneLagebasis } from '../pages/lage-dashboard/useLagebild';
import { pegelZeile, wasserstandMeter } from '../pegel/pegelKennzahl';
import { ZUSTAND_GRUND } from '../api/abrufZustand';
import { md } from '../lib/markdown';
import { ausKennzahl, sichtungText, warnstufeAngabe } from '../lagebesprechung/vorbereitung';
import { UNBESTAETIGT, istBeurteilt } from '../pages/gefahren/beurteilung';
import {
  erlaeuterungEinzeilig,
  gesetzteGefahren,
  zellTitel,
} from '../pages/gefahren/erlaeuterungen';
import { gefahrenMatrixAbfrage } from '../pages/gefahren/gefahrenMatrixAbfrage';
import { dwdWarnstufe, warnstufeFlaeche } from '../theme/statusFarben';
import {
  messStand,
  teilStand,
  teileWarnungen,
  VERALTET,
  type TeilStand,
} from '../wetter/wetterStand';
import {
  stationText,
  temperaturText,
  titelSchreibung,
  warnZeitraum,
  wetterSymbolWort,
  windText,
  zahlText,
} from '../wetter/wetterText';
import { gesperrt, ladeListe, type Geladen, type UebernahmeQuelle } from './uebernahmeQuelle';
import { datenstandAufServeruhr, serverJetztMs } from '../offline/serveruhr';

/** Welche Module die Teile lesen. Der Pegel hat keine Modulgrenze (wie im Dashboard). */
const MODUL = {
  personen: { key: 'personen', name: modulName('personen') },
  schaeden: { key: 'schaeden', name: modulName('schaeden') },
  gefahrenzonen: { key: 'gefahrenzonen', name: modulName('gefahrenzonen') },
  wetter: { key: 'wetter-pegel', name: modulName('wetter-pegel') },
} as const;

/** Die Kern-Reihe der Vorbereitung: ohne Lageplätze (Pegel, Evakuiert), siehe `VorbereitungPaneel`. */
const KERN_REIHE = kennzahlReihe([]);

const AUSFALL = '— (Ausfall)';

const frei = (m: keyof typeof MODUL, freigaben: ModulFreigaben) =>
  istKeyFreigegeben(MODUL[m].key, freigaben);

const grund = (zustand: Exclude<AbrufZustand, 'daten'>) => `— (${ZUSTAND_GRUND[zustand]})`;

function aufzaehlung(namen: string[]): string {
  return namen.length <= 1
    ? namen.join('')
    : `${namen.slice(0, -1).join(', ')} und ${namen[namen.length - 1]}`;
}

/**
 * „- Titel: Wert (Notiz)“ — dieselben Werte wie die Zeilen der Vorbereitung. Jede Notiz hier ist
 * aus Zählungen erzeugt (`baueLagebild`, `warnstufeAngabe`), nie Freitext; das Faktenblatt geht so
 * auch ans Sprachmodell (LLH-2581, ADR-0178). Eine neue Zeile mit Freitext-Notiz bricht das.
 */
function zeile(titel: string, a: { wert: string; notiz: string | null }): string {
  return `- ${titel}: ${md(a.wert)}${a.notiz ? ` (${md(a.notiz)})` : ''}`;
}

/**
 * Die Zeilen eines Lagebild-Teils: ohne Daten je Zeile „— (Grund)“, nie 0. Ohne Einsatz trägt
 * jede Zeile dessen Zustand.
 */
function lagebildZeilen(
  lb: Lagebild | null,
  zustand: AbrufZustand,
  zeilen: Array<[string, (l: Lagebild) => { wert: string; notiz: string | null }]>,
): string[] {
  return zeilen.map(([titel, angabe]) =>
    lb && zustand === 'daten'
      ? zeile(titel, angabe(lb))
      : `- ${titel}: ${grund(zustand === 'daten' ? 'laden' : zustand)}`,
  );
}

/** „(Station Bremen, 4,2 km · Messung <DTG> · veraltet)“ — Herkunft, Stand und Alter wie im Paneel. */
function standKlammer(
  vorne: string | null,
  wort: 'Stand' | 'Messung',
  stand: TeilStand,
  zeitpunkt: string,
  dtg: (iso: string) => string,
): string {
  const teile = [
    ...(vorne ? [md(vorne)] : []),
    `${wort} ${dtg(zeitpunkt)}`,
    ...(stand.art === 'veraltet' ? [VERALTET] : []),
  ];
  return `(${teile.join(' · ')})`;
}

function warnungsZeile(
  art: string,
  w: WetterWarnung,
  jetzt: number,
  dtg: (iso: string) => string,
): string {
  return (
    `  - ${art}: ${dwdWarnstufe[w.stufe].label} · ${md(titelSchreibung(w.ereignis))} · ` +
    warnZeitraum(w.beginn, w.ende, jetzt, undefined, dtg)
  );
}

/**
 * Wetter am Einsatzort nach den Regeln der Modulseite „Wetter & Pegel“ (`WetterPaneele`):
 * `teileWarnungen` trennt geltende und angekündigte; die abgelaufenen (LLH-2491) bleiben hier
 * ungenutzt. `teilStand` und
 * `messStand` entscheiden über Ausfall und Alter. Zeiten als DTG, weil der Vortrag ins ETB geht.
 * Beschreibung und Handlungsempfehlung des DWD bleiben draußen.
 */
function wetterZeilen(w: WetterAnzeige, jetzt: number, dtg: (iso: string) => string): string[] {
  const ws = teilStand(w.warnungen, 'warnungen', jetzt);
  const as = messStand(w.aktuell, jetzt);
  if (ws.art === 'kein_ort' && as.art === 'kein_ort') return ['- kein Einsatzort'];
  // Ohne Internet (LLH-2680) sind alle Teile abgeschaltet: eine Zeile.
  if (ws.art === 'abgeschaltet') return ['- Wetter: auf diesem Server abgeschaltet'];

  const ort = w.ort?.name?.trim() ? ` für ${md(w.ort.name.trim())}` : '';
  const warnungen = ((): string[] => {
    if (ws.art === 'kein_ort') return ['- Warnungen: kein Einsatzort'];
    if (ws.art === 'unbekannt' || !w.warnungen.abgerufen_at) return [`- Warnungen: ${AUSFALL}`];
    const klammer = standKlammer(null, 'Stand', ws, w.warnungen.abgerufen_at, dtg);
    const { giltJetzt, angekuendigt } = teileWarnungen(w.warnungen.daten ?? [], jetzt);
    if (giltJetzt.length + angekuendigt.length === 0) {
      return [`- Warnungen: keine gültigen${ort} ${klammer}`];
    }
    return [
      `- Warnungen${ort} ${klammer}`,
      ...giltJetzt.map((x) => warnungsZeile('gilt jetzt', x, jetzt, dtg)),
      ...angekuendigt.map((x) => warnungsZeile('angekündigt', x, jetzt, dtg)),
    ];
  })();

  const aktuell = ((): string => {
    if (as.art === 'kein_ort') return '- Aktuell: kein Einsatzort';
    if (as.art === 'abgeschaltet') return '- Aktuell: auf diesem Server abgeschaltet';
    const a = w.aktuell.daten;
    if (as.art === 'unbekannt' || !a) return `- Aktuell: ${AUSFALL}`;
    const werte = [
      temperaturText(a.temperatur_c),
      ...(a.symbol ? [wetterSymbolWort(a.symbol)] : []),
      `Wind ${windText(a.wind_kmh, a.boeen_kmh, a.windrichtung_grad)}`,
      ...(a.niederschlag_mm != null ? [`Niederschlag ${zahlText(a.niederschlag_mm, 1)} mm/h`] : []),
    ];
    const station = stationText(a.station.name, a.station.entfernung_m);
    return `- Aktuell: ${werte.join(' · ')} ${standKlammer(station, 'Messung', as, a.gemessen_at, dtg)}`;
  })();

  return [...warnungen, aktuell];
}

/**
 * Je maßgeblichem Pegel eine Zeile in der festgelegten Reihenfolge, nach `pegelZeile` (dieselben
 * Regeln wie Kennzahl und Modulseite). Messzeit und Prognose als DTG. Die leere Liste trifft nur den
 * Wettlauf mit dem Entfernen: ohne Entscheidung am Einsatz entfällt der Teil ganz.
 */
function pegelZeilen(pegel: readonly PegelAnzeige[], jetzt: number, dtg: (iso: string) => string) {
  if (pegel.length === 0) return ['- keine maßgeblichen Pegel festgelegt'];
  return pegel.map((p) => {
    const z = pegelZeile(p, jetzt);
    const name = md(z.gewaesser ? `${z.name} · ${z.gewaesser}` : z.name);
    const prognose =
      z.prognose && p.prognose
        ? [
            `Prognose ${wasserstandMeter(p.prognose.hoechststand_cm)} m bis ${dtg(p.prognose.zeitpunkt)}`,
          ]
        : [];
    if (z.fall === 'ausfall' || !p.messung) {
      return `- ${name}: ${[z.wert, z.stand, ...prognose].join(' · ')}`;
    }
    return `- ${name}: ${[
      `${z.wert} m`,
      ...(z.trend ? [z.trend] : []),
      `Messung ${dtg(p.messung.zeitpunkt)}`,
      ...(z.veraltet ? [VERALTET] : []),
      ...prognose,
    ].join(' · ')}`;
  });
}

/**
 * Je Gefahrengebiet seine gesetzten Gefahren mit Stufe und Erläuterung (LLH-1110, Spec
 * `lagevortrag-uebernahme`, „Inhalt der Gefahren-/Schadenlage“). Welche Zellen zählen und in
 * welcher Folge, sagt `gesetzteGefahren` (dieselbe Regel wie der Inspector der Lagekarte). Die
 * Erläuterung ist die Beurteilung der eigenen Führung und steht im Text; „gemeldet von“ nennt
 * Dritte und bleibt draußen (Fortschreibung LFH-869, `frontend/src/entwurf/AGENTS.md`).
 */
function gebietZeilen(gebiet: Gefahrengebiet, matrix: Geladen<GefahrBewertung[]>): string[] {
  const name = md(gefahrengebietName(gebiet.label, gebiet.id));
  const kopf = istBeurteilt(gebiet) ? `- ${name}` : `- ${name} (${UNBESTAETIGT})`;
  if (matrix.zustand !== 'daten') {
    return [`${kopf}: ${grund(matrix.zustand === 'gesperrt' ? 'gesperrt' : 'fehler')}`];
  }
  const gefahren = gesetzteGefahren(matrix.daten);
  if (gefahren.length === 0) return [`${kopf}: keine Gefahr über „keine“`];
  return [
    kopf,
    ...gefahren.map((z) => {
      const text = erlaeuterungEinzeilig(z);
      return (
        `  - ${zellTitel(z.gefahrentyp, z.schutzobjekt)}: ${warnstufeFlaeche[z.warnstufe].label}` +
        (text ? ` · ${md(text)}` : '')
      );
    }),
  ];
}

/**
 * „Aus dem Lagebild übernehmen“ im Abschnitt „Gefahren-/Schadenlage“ (LFH-872, Spec
 * `lagevortrag-uebernahme`). Betroffene, Sichtung, Schäden und Warnstufe aus `baueLagebild` über
 * `ladeLagebasis` (dieselbe Zusammenstellung wie Dashboard und Vorbereitung), im Wortlaut der
 * Vorbereitung. Keine Personen- oder Schadensfelder, nur Zahlen. Je Gefahrengebiet die gesetzten
 * Gefahren mit Erläuterung (LLH-1110), die Matrizen beim Klick über denselben Key wie die
 * Gefahrenseite.
 */
export const SCHADENLAGE_QUELLE: UebernahmeQuelle = {
  knopf: 'Aus dem Lagebild übernehmen',
  ersetzenTitel: 'Gefahren-/Schadenlage ersetzen?',
  ersetzenText: 'Vorhandener Text wird ersetzt.',
  verfuegbar: (freigaben) => {
    const gesperrteModule = (Object.keys(MODUL) as (keyof typeof MODUL)[]).filter(
      (m) => !frei(m, freigaben),
    );
    return gesperrteModule.length < Object.keys(MODUL).length
      ? { frei: true }
      : {
          frei: false,
          grund: `${aufzaehlung(gesperrteModule.map((m) => MODUL[m].name))} nicht freigegeben`,
        };
  },
  erzeuge: async ({ qc, einsatzId, freigaben, dtg }) => {
    const wetterFrei = frei('wetter', freigaben);
    const abfrage = wetterAbfrage(einsatzId);
    const [lage, wetter]: [GeladeneLagebasis, Geladen<WetterAnzeige | null>] = await Promise.all([
      ladeLagebasis(qc, einsatzId, freigaben, {
        quellen: ['personen', 'schaeden', 'gefahren'],
        mitPegel: true,
      }),
      wetterFrei
        ? ladeListe<WetterAnzeige | null>(qc, abfrage.queryKey, abfrage.queryFn, null)
        : Promise.resolve(gesperrt<WetterAnzeige | null>(null)),
    ]);
    // Die Matrizen erst nach der Gebietsliste: ohne Gebiete gibt es nichts zu fragen, und eine
    // gesperrte Quelle wird gar nicht erst gefragt (die Liste steht dann als `gesperrt`).
    const gebiete: Gefahrengebiet[] =
      lage.basis && lage.zustand.gefahren === 'daten' ? lage.basis.gefahren : [];
    const matrizen = await Promise.all(
      gebiete.map((g) => {
        // Key aus derselben Abfrage wie die Gefahrenseite; `ladeMatrix` hier direkt, weil
        // `queryOptions` die Abruffunktion als optional führt.
        const { queryKey } = gefahrenMatrixAbfrage(einsatzId, g.id);
        return ladeListe<GefahrBewertung[]>(qc, queryKey, () => ladeMatrix(einsatzId, g.id), []);
      }),
    );
    // Serveruhr (LLH-2417): das Alter der Lagedaten misst sich an Serverzeitpunkten.
    const jetzt = serverJetztMs();
    const lb = lage.basis
      ? baueLagebild(
          { ...lage.basis, evakuierung: { zustand: 'laden' } },
          jetzt,
          undefined,
          KERN_REIHE,
        )
      : null;
    const zustand = (q: 'personen' | 'schaeden' | 'gefahren' | 'pegel'): AbrufZustand =>
      lage.basis ? (lage.zustand[q] ?? 'laden') : lage.zustand.einsatz;

    const betroffene = lagebildZeilen(lb, zustand('personen'), [
      ['Betroffene', (l) => ausKennzahl(l, 'Betroffene')],
      ['Vermisste', (l) => ausKennzahl(l, 'Vermisste')],
      ['Sichtung', (l) => ({ wert: sichtungText(l.sk), notiz: null })],
    ]);
    const schaeden = [
      ...lagebildZeilen(lb, zustand('schaeden'), [
        ['Schäden offen', (l) => ausKennzahl(l, 'Schäden offen')],
      ]),
      ...lagebildZeilen(lb, zustand('gefahren'), [['Höchste Warnstufe', warnstufeAngabe]]),
    ];
    const gebieteZustand = zustand('gefahren');
    const gebieteTeil =
      gebieteZustand !== 'daten'
        ? [`- ${grund(gebieteZustand)}`]
        : gebiete.length === 0
          ? ['- keine Gefahrengebiete']
          : gebiete.flatMap((g, i) => gebietZeilen(g, matrizen[i]));
    const wetterTeil =
      wetter.zustand === 'daten' && wetter.daten
        ? wetterZeilen(wetter.daten, jetzt, dtg)
        : [`- ${grund(wetter.zustand === 'daten' ? 'fehler' : wetter.zustand)}`];
    // Der Teil „Pegel“ nur bei festgelegtem Pegel (LLH-1117, Spec `lagevortrag-uebernahme`): die
    // Entscheidung am Einsatz, wie die Pegel-Kennzahl im Lagebild (LFH-640), nie die Liste. Ohne
    // Einsatz ist sie unbekannt — dann bleibt der Teil mit dem Grund stehen, statt zu schweigen.
    const pegelFestgelegt = lage.basis ? lage.basis.einsatz.lagekennzahlen.includes('pegel') : true;
    const pegelZustand = zustand('pegel');
    const pegelTeil =
      pegelZustand === 'daten' && lage.basis
        ? pegelZeilen(lage.basis.pegel, jetzt, dtg)
        : [`- ${grund(pegelZustand === 'daten' ? 'laden' : pegelZustand)}`];

    // Der Datenstand ist Geräteuhr und steht im Bericht neben Serverzeiten (LLH-2417).
    const stand = datenstandAufServeruhr(
      gemeinsamerDatenstand(
        lage.stand ?? 0,
        wetter.stand ?? 0,
        ...matrizen.map((m) => m.stand ?? 0),
      ),
    );

    return [
      `**Stand:** ${dtg(stand.toISOString())}`,
      '',
      '**Betroffene**',
      ...betroffene,
      '',
      '**Schäden und Gefahren**',
      ...schaeden,
      '',
      '**Gefahrengebiete**',
      ...gebieteTeil,
      '',
      '**Wetter**',
      ...wetterTeil,
      '',
      ...(pegelFestgelegt ? ['**Pegel**', ...pegelTeil, ''] : []),
    ].join('\n');
  },
};
