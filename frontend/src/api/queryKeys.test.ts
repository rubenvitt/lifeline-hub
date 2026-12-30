import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { ZAEHLER_LISTEN_KEYS } from '../einsatz/useModulZaehler';
import {
  EINSATZ_KEYS,
  EINSATZ_STREAM_EVENTS,
  EINSATZ_STREAM_ZIELE,
  NICHT_LIVE_KEYS,
  ORG_STREAM_EVENTS,
  einsatzKeys,
  globalKeys,
  istKeyDesEinsatzes,
  istLagebildOfflineKey,
  istRueckmeldungenKey,
  istFesteEtbAnsicht,
} from './queryKeys';

// Das Event→Keys-Registry ist die EINE Quelle für Listener, Invalidierung und lagged-Abgleich
// von useEinsatzLiveStream; diese Tests pinnen die Zuordnung.

describe('EINSATZ_KEYS', () => {
  it('trägt wire-korrekte Prefix-Strings (erstes Query-Key-Element)', () => {
    expect(EINSATZ_KEYS.uhs).toBe('einsatz-uhs');
    expect(EINSATZ_KEYS.personen).toBe('einsatz-personen');
    expect(EINSATZ_KEYS.gefahrengebiete).toBe('gefahrengebiete');
    expect(EINSATZ_KEYS.gefahrenmatrix).toBe('gefahrenmatrix');
    expect(EINSATZ_KEYS.br).toBe('einsatz-br');
    expect(EINSATZ_KEYS.brDetail).toBe('einsatz-br-detail');
    expect(EINSATZ_KEYS.brVerlauf).toBe('einsatz-br-verlauf');
    // Als HANDGESCHRIEBENES Literal, nicht über `EINSATZ_KEYS.…`, sonst prüfte der Pin die
    // Konstante gegen sich selbst. Ein geänderter Query-Key trifft still ein anderes Cache-Fach.
    expect(EINSATZ_KEYS.lagebesprechung).toBe('einsatz-lagebesprechung');
    expect(EINSATZ_KEYS.fernmeldewesen).toBe('einsatz-fernmeldewesen');
    expect(EINSATZ_KEYS.modulZaehler).toBe('einsatz-modul-zaehler');
    expect(EINSATZ_KEYS.dokumente).toBe('einsatz-dokumente');
    expect(EINSATZ_KEYS.abloesungen).toBe('einsatz-abloesungen');
    expect(EINSATZ_KEYS.kraefteZeitachse).toBe('einsatz-kraefte-zeitachse');
    expect(EINSATZ_KEYS.betreuung).toBe('einsatz-betreuung');
    expect(EINSATZ_KEYS.evakuierung).toBe('einsatz-evakuierung');
    expect(EINSATZ_KEYS.verpflegung).toBe('einsatz-verpflegung');
    expect(EINSATZ_KEYS.infotelefon).toBe('einsatz-infotelefon');
    expect(EINSATZ_KEYS.schadenAnhaenge).toBe('einsatz-schaden-anhaenge');
    expect(EINSATZ_KEYS.personAnhaenge).toBe('einsatz-person-anhaenge');
    expect(EINSATZ_KEYS.tierAnhaenge).toBe('einsatz-tier-anhaenge');
    expect(EINSATZ_KEYS.uhsAnhaenge).toBe('einsatz-uhs-anhaenge');
    expect(EINSATZ_KEYS.uhsAnhangZugriffe).toBe('einsatz-uhs-anhang-zugriffe');
    expect(EINSATZ_KEYS.uhsPlanBild).toBe('einsatz-uhs-plan-bild');
  });
});

describe('EINSATZ_STREAM_EVENTS (LFH-122)', () => {
  // `person` und `personal` sind getrennte Wire-Events. Die Betreuungsübersicht hängt mit dran,
  // weil „davon namentlich n“ am Verbleib der Personen hängt.
  // LFH-757: dazu die Anhangliste einer Person, nie das auditierte Detail.
  it('bildet person auf die Personen-Registrierung, Auswahl, Betreuungsübersicht und Anhänge ab', () => {
    expect(EINSATZ_STREAM_EVENTS.person).toEqual([
      EINSATZ_KEYS.personen,
      EINSATZ_KEYS.personenAuswahl,
      EINSATZ_KEYS.modulZaehler,
      EINSATZ_KEYS.betreuung,
      EINSATZ_KEYS.personAnhaenge,
      // Bisher verwendete Rettungsmittel (LLH-1332).
      EINSATZ_KEYS.personenTransportmittel,
      // Registrierliste der Betreuungsstelle (LLH-1612): Kostform, Verbleib, Storno.
      EINSATZ_KEYS.registrierliste,
      // Stand der offenen Detailseite, protokollfrei (LLH-1832); das Detail selbst nicht.
      EINSATZ_KEYS.personStand,
      'einsatz-alarme',
      'einsatz-uebernahmen',
    ]);
  });

  it('bildet personal auf den Dispositions-Fan-out in exakter Reihenfolge ab', () => {
    expect(EINSATZ_STREAM_EVENTS.personal).toEqual([
      EINSATZ_KEYS.personal,
      EINSATZ_KEYS.einheiten,
      EINSATZ_KEYS.abschnitte,
      EINSATZ_KEYS.fuehrungskraefte,
      EINSATZ_KEYS.modulZaehler,
      // Statuswechsel und Nachtrag an einer Person schreiben ihre Zeitachse (LFH-552).
      EINSATZ_KEYS.kraefteZeitachse,
      // Die Kräftesummen des Lagemonitors (LFH-892).
      EINSATZ_KEYS.lagemonitor,
      // Die Stärke der UHS aus den Positionen ihrer Kräfte (LFH-1045).
      EINSATZ_KEYS.uhs,
      EINSATZ_KEYS.uhsDetail,
      // Der Zustand jeder Person einer Vorlage im Einsatz (LLH-1049).
      EINSATZ_KEYS.einheitAusVorlage,
    ]);
  });

  it('fahrzeug invalidiert auch die Einheiten — deren Status ist aus den Fahrzeugen abgeleitet (LFH-609)', () => {
    expect(EINSATZ_STREAM_EVENTS.fahrzeug).toEqual([
      EINSATZ_KEYS.fahrzeuge,
      EINSATZ_KEYS.einheiten,
      // Die Einheitenliste ist eine gezählte Menge, wer sie invalidiert, zieht den Modulzähler mit.
      EINSATZ_KEYS.modulZaehler,
      // Ein markierter Fahrzeugstatus schreibt die Zeitachse der Einheit (LFH-552).
      EINSATZ_KEYS.kraefteZeitachse,
      // Der Zustand jedes Fahrzeugs einer Vorlage im Einsatz (LLH-1049).
      EINSATZ_KEYS.einheitAusVorlage,
      // „Im Einsatz“ der Verbleib-Maske (LLH-1332).
      EINSATZ_KEYS.personenTransportmittel,
    ]);
  });

  it('bildet einheit auf den Fan-out in exakter Reihenfolge ab', () => {
    expect(EINSATZ_STREAM_EVENTS.einheit).toEqual([
      EINSATZ_KEYS.einheiten,
      EINSATZ_KEYS.fuehrungskraefte,
      EINSATZ_KEYS.personal,
      EINSATZ_KEYS.fahrzeuge,
      EINSATZ_KEYS.material,
      EINSATZ_KEYS.modulZaehler,
      // Einheitsname und Auflösung wirken auf die Ablösungsschichten.
      EINSATZ_KEYS.abloesungen,
      // Handstatus, Nachtrag und Streichung an einer Einheit (LFH-552).
      EINSATZ_KEYS.kraefteZeitachse,
      // Die Kräftesummen des Lagemonitors (LFH-892).
      EINSATZ_KEYS.lagemonitor,
      // „in «2. Zug»“ an den Kräften einer Vorlage (LLH-1049).
      EINSATZ_KEYS.einheitAusVorlage,
      // Die Empfängerliste der Verpflegung ist eine Projektion der Einheiten (LLH-1055 D4).
      EINSATZ_KEYS.verpflegung,
      // Die Wahl der versorgenden Einheit am Patienten (LLH-1567).
      EINSATZ_KEYS.personenEinheiten,
    ]);
  });

  it('bildet betreuung auf Betreuung und Verpflegung ab (LFH-639, LLH-1295)', () => {
    // Die Empfängerliste der Verpflegung trägt die Betreuungsstellen, und ein Storno löst den
    // Bezug von Ausgaben; fehlt `verpflegung`, friert die Empfängerwahl am Tresen ein.
    expect(EINSATZ_STREAM_EVENTS.betreuung).toEqual([
      EINSATZ_KEYS.betreuung,
      EINSATZ_KEYS.verpflegung,
      // Registrieren und Abmelden senden `betreuung` (LLH-1612).
      EINSATZ_KEYS.registrierliste,
      // Stand einer Stelle, die aus der Übersicht fiel (LLH-1832).
      EINSATZ_KEYS.betreuungsstelleStand,
    ]);
  });

  it('bildet abschnitt auf Abschnitte, Führungskräfte, Modulzähler, Ablösung, Betreuung, Evakuierung, Einheiten, Dokumente, Lagemonitor, BR-Liste und Verpflegung ab (LFH-612/635/639, LLH-1095, LLH-1055, LLH-1034, LLH-1501)', () => {
    // Bezirke, Stellen, Einheiten, Dokumente und die Liste der Bereitstellungsräume tragen den
    // Abschnittsnamen per Join; fehlen sie hier, zeigt die Seite still den alten Namen. Der
    // Lagemonitor zeigt die Abschnittsflächen (LLH-1153).
    expect(EINSATZ_STREAM_EVENTS.abschnitt).toEqual([
      EINSATZ_KEYS.abschnitte,
      EINSATZ_KEYS.fuehrungskraefte,
      EINSATZ_KEYS.modulZaehler,
      EINSATZ_KEYS.abloesungen,
      EINSATZ_KEYS.betreuung,
      EINSATZ_KEYS.evakuierung,
      EINSATZ_KEYS.einheiten,
      EINSATZ_KEYS.dokumente,
      EINSATZ_KEYS.lagemonitor,
      EINSATZ_KEYS.br,
      // Die Empfängerliste der Verpflegung trägt die Abschnitte (LLH-1055 D4).
      EINSATZ_KEYS.verpflegung,
    ]);
  });

  it('abloesung trifft Schichten und die Kräfte-Zeitachse — der Vollzug beendet die Periode (LFH-552)', () => {
    expect(EINSATZ_STREAM_EVENTS.abloesung).toEqual([
      'einsatz-abloesungen',
      'einsatz-kraefte-zeitachse',
      'einsatz-alarme',
      'einsatz-uebernahmen',
    ]);
  });

  // Erledigen und Übernehmen eines Alarms senden nur das Ereignis ihrer Sache.
  it.each(['meldung', 'auftrag', 'abloesung', 'person'] as const)(
    '%s lädt offene Alarme und Übernahmen neu',
    (event) => {
      expect(EINSATZ_STREAM_EVENTS[event]).toEqual(
        expect.arrayContaining(['einsatz-alarme', 'einsatz-uebernahmen']),
      );
    },
  );

  it('bildet die 1:1-Events auf genau einen Key ab', () => {
    expect(EINSATZ_STREAM_EVENTS.karte_bild).toEqual([EINSATZ_KEYS.kartenbilder]);
    // Das DTO trägt keine Nachforderungsdaten, also kein Fan-out.
    expect(EINSATZ_STREAM_EVENTS.verpflegung).toEqual([EINSATZ_KEYS.verpflegung]);
    expect(EINSATZ_STREAM_EVENTS.infotelefon).toEqual(['einsatz-infotelefon']);
  });

  // Ablegen und Entfernen einer Datei verteilen `schaden`; die Marker der Karte hängen am Schaden.
  it('schaden invalidiert Schadensliste, Marker, Anhanglisten und Detail', () => {
    expect(EINSATZ_STREAM_EVENTS.schaden).toEqual([
      'einsatz-schaeden',
      'einsatz-schaden-marker',
      'einsatz-schaden-anhaenge',
      // Das offene Detail sperrt sich beim Storno (LLH-1832).
      'einsatz-schaden',
    ]);
  });

  // LFH-758: dasselbe an Tieren und UHS; das UHS-Zugriffsprotokoll bleibt draußen.
  it('tier und uhs invalidieren ihre Listen und Anhanglisten, nie das Zugriffsprotokoll', () => {
    // Das Detail ist live, damit es sich beim Storno sperrt (LLH-1832).
    expect(EINSATZ_STREAM_EVENTS.tier).toEqual([
      'einsatz-tiere',
      // Die Marker der Karte hängen am Tier (LLH-2492).
      'einsatz-tier-marker',
      'einsatz-tier-anhaenge',
      'einsatz-tier',
    ]);
    // Dazu das Detail mit den Plätzen und die Belegung je UHS des Lagemonitors (LFH-892).
    expect(EINSATZ_STREAM_EVENTS.uhs).toEqual([
      'einsatz-uhs',
      'einsatz-uhs-detail',
      'einsatz-uhs-anhaenge',
      'einsatz-lagemonitor',
      'einsatz-personen-uhs',
    ]);
    expect(NICHT_LIVE_KEYS).toContain('einsatz-uhs-anhang-zugriffe');
  });

  it('das UHS-Detail folgt Plätzen und Material, damit der UHS-Laptop nicht veraltet (LFH-892)', () => {
    // Dazu die letzten Buchungen der Zählseite am UHS-Gerät (LLH-2536).
    expect(EINSATZ_STREAM_EVENTS.material).toEqual([
      'einsatz-material',
      'einsatz-uhs-detail',
      'einsatz-material-bewegungen',
    ]);
    expect(NICHT_LIVE_KEYS).not.toContain('einsatz-uhs-detail');
  });

  it('bildet die Cross-Modul-Fan-outs korrekt ab', () => {
    expect(EINSATZ_STREAM_EVENTS.lage_zone).toEqual([
      EINSATZ_KEYS.zonen,
      EINSATZ_KEYS.gefahrengebiete,
      EINSATZ_KEYS.lagemonitor,
    ]);
    // Warnstufe, Bestätigung und Name eines Gebiets stehen im Lagebild des Monitors (LLH-1746).
    expect(EINSATZ_STREAM_EVENTS.gefahr).toEqual([
      EINSATZ_KEYS.gefahrenmatrix,
      EINSATZ_KEYS.gefahrengebiete,
      EINSATZ_KEYS.lagemonitor,
    ]);
    expect(EINSATZ_STREAM_EVENTS.meldung).toEqual([
      EINSATZ_KEYS.meldungen,
      EINSATZ_KEYS.lagemeldungen,
      EINSATZ_KEYS.modulZaehler,
      'einsatz-alarme',
      'einsatz-uebernahmen',
    ]);
    // Vorschläge aus dem Maschinen-Eingang haben ein eigenes, gebündeltes Ereignis (LLH-2180):
    // eine Flut lädt nicht mehr Meldungen und Lagemeldungen neu.
    expect(EINSATZ_STREAM_EVENTS.meldung_vorschlag).toEqual([
      EINSATZ_KEYS.meldungVorschlaege,
      EINSATZ_KEYS.modulZaehler,
    ]);
    expect(EINSATZ_STREAM_EVENTS.bereitstellungsraum).toEqual([
      EINSATZ_KEYS.br,
      EINSATZ_KEYS.brDetail,
      EINSATZ_KEYS.brVerlauf,
      EINSATZ_KEYS.brErwartet,
      EINSATZ_KEYS.brStammTreffer,
    ]);
  });

  // LLH-1111: die Lagebesprechung ist ein eigenes Modul. Ihr Ereignis trifft Stand und Verlauf
  // (gleicher Prefix); `einsatz` zieht sie mit, weil der Termin auch im Einsatzkopf steht.
  it('bildet lagebesprechung und einsatz auf das eigene Modul ab', () => {
    expect(EINSATZ_STREAM_EVENTS.lagebesprechung).toEqual(['einsatz-lagebesprechung']);
    expect(EINSATZ_STREAM_EVENTS.einsatz).toEqual([
      'einsatz',
      'einsatz-lagebesprechung',
      'einsatz-fuehrungsstelle',
      // LLH-1491: Führung je Einsatz, jeder Wechsel meldet den Kopf.
      'einsatz-fuehrung',
      // LLH-1421: die Vorgabe je Funktion meldet sich über `kopf_geaendert`.
      'einsatz-benachrichtigung-vorgaben',
      // LLH-1570: Programmpunkte der Veranstaltung und der Lagemonitor, der die nächsten zeigt.
      'einsatz-programmpunkte',
      'einsatz-lagemonitor',
      // LLH-2716: Drehbuch und Besetzung der Übung.
      'einsatz-uebung',
      // LLH-1492: die eigenen Anträge am Spiegel, ihre Zähler stehen im Kopf.
      'einsatz-antraege',
      // LLH-1646: nicht übernommene Erfassungen, ihr Zähler steht im Kopf.
      'einsatz-bruchstelle',
      // Ein Abschluss lässt nur noch ungesehene Alarme offen.
      'einsatz-alarme',
      // LLH-2739: Rückmeldungen der Divera-Alarme, nur als Zahl.
      'einsatz-alarm-rueckmeldungen',
    ]);
  });

  // LLH-1180: Kommunikationsplan und Skizze gehören dem Fernmeldewesen. Sein Ereignis trifft nur
  // den eigenen Prefix. Seit i6k6mzed (design.md D2) lösen Aufträge und Erinnerungen über die
  // Mitgliedschaft auf: `mitglieder` zieht sie mit. Ein Ereignis `stab` gibt es nicht mehr.
  it('bildet fernmeldewesen auf das eigene Modul ab, mitglieder auf Aufträge und Erinnerungen', () => {
    expect(EINSATZ_STREAM_EVENTS.fernmeldewesen).toEqual(['einsatz-fernmeldewesen']);
    expect(EINSATZ_STREAM_EVENTS).not.toHaveProperty('stab');
    expect(EINSATZ_STREAM_EVENTS).not.toHaveProperty('presse');
    expect(EINSATZ_STREAM_EVENTS.mitglieder).toEqual([
      'einsatz-mitglieder',
      'einsatz-auftraege',
      'einsatz-erinnerungen',
      'einsatz-modul-zaehler',
    ]);
  });

  it('mappt jedes Wire-Event auf mindestens einen Key', () => {
    for (const [ev, keys] of Object.entries(EINSATZ_STREAM_EVENTS)) {
      expect(keys.length, ev).toBeGreaterThan(0);
    }
  });

  // Vollständigkeit ist eine REGEL: wer die Liste eines gezählten Moduls invalidiert, invalidiert
  // den Modulzähler mit. Die gezählten Listen-Keys kommen aus dem Hook (`ZAEHLER_LISTEN_KEYS`).
  it('invalidiert den Modulzähler bei jedem Ereignis, das eine gezählte Liste invalidiert', () => {
    const gezaehlt = new Set<string>(Object.values(ZAEHLER_LISTEN_KEYS));
    const betroffen = Object.entries(EINSATZ_STREAM_EVENTS).filter(([, keys]) =>
      (keys as readonly string[]).some((k) => gezaehlt.has(k)),
    );
    // Gegenprobe gegen eine leere Menge — sonst wäre die Schleife trivial grün.
    expect(betroffen.map(([ev]) => ev)).toEqual(
      expect.arrayContaining([
        'etb',
        'person',
        'einheit',
        // Der Einheitenstatus leitet sich aus den Fahrzeugen ab.
        'fahrzeug',
        'abschnitt',
        'meldung',
        'auftrag',
        'erinnerung',
        'chat',
        'dokument',
        // i6k6mzed: die Auflösung S1–S6 ändert Aufträge und Erinnerungen.
        'mitglieder',
      ]),
    );
    for (const [ev, keys] of betroffen) {
      expect(keys, ev).toContain(EINSATZ_KEYS.modulZaehler);
    }
  });

  it('enthält KEIN sofortmeldung (Seiteneffekt) und KEIN lagged (abgeleitet)', () => {
    expect(EINSATZ_STREAM_EVENTS).not.toHaveProperty('sofortmeldung');
    expect(EINSATZ_STREAM_EVENTS).not.toHaveProperty('lagged');
  });
});

// Factory-Output-Tests: ein falscher Shape wäre eine stille tote Invalidierung.
describe('einsatzKeys (Factory-Output)', () => {
  it('baut die 2-elementigen Listen-/Prefix-Keys als [prefix, einsatzId]', () => {
    expect(einsatzKeys.einsatz(1)).toEqual(['einsatz', 1]);
    expect(einsatzKeys.einstellungen(1)).toEqual(['einsatz-einstellungen', 1]);
    expect(einsatzKeys.mitglieder(1)).toEqual(['einsatz-mitglieder', 1]);
    expect(einsatzKeys.sprechgruppen(1)).toEqual(['einsatz-sprechgruppen', 1]);
    expect(einsatzKeys.personen(1)).toEqual(['einsatz-personen', 1]);
    expect(einsatzKeys.personal(1)).toEqual(['einsatz-personal', 1]);
    expect(einsatzKeys.fuehrungskraefte(1)).toEqual(['einsatz-fuehrungskraefte', 1]);
    expect(einsatzKeys.einheiten(1)).toEqual(['einsatz-einheiten', 1]);
    expect(einsatzKeys.abschnitte(1)).toEqual(['einsatz-abschnitte', 1]);
    expect(einsatzKeys.fahrzeuge(1)).toEqual(['einsatz-fahrzeuge', 1]);
    expect(einsatzKeys.material(1)).toEqual(['einsatz-material', 1]);
    expect(einsatzKeys.uhs(1)).toEqual(['einsatz-uhs', 1]);
    expect(einsatzKeys.schaeden(1)).toEqual(['einsatz-schaeden', 1]);
    expect(einsatzKeys.tiere(1)).toEqual(['einsatz-tiere', 1]);
    expect(einsatzKeys.tierMarker(1)).toEqual(['einsatz-tier-marker', 1]);
    expect(einsatzKeys.zonen(1)).toEqual(['einsatz-zonen', 1]);
    expect(einsatzKeys.gefahrengebiete(1)).toEqual(['gefahrengebiete', 1]);
    expect(einsatzKeys.lageberichte(1)).toEqual(['einsatz-lageberichte', 1]);
    expect(einsatzKeys.kartenbilder(1)).toEqual(['einsatz-kartenbilder', 1]);
    expect(einsatzKeys.br(1)).toEqual(['einsatz-br', 1]);
    expect(einsatzKeys.befehle(1)).toEqual(['einsatz-befehle', 1]);
    expect(einsatzKeys.chatKanaele(1)).toEqual(['einsatz-chat-kanaele', 1]);
    expect(einsatzKeys.chatNachrichten(1)).toEqual(['einsatz-chat-nachrichten', 1]);
    expect(einsatzKeys.erinnerungen(1)).toEqual(['einsatz-erinnerungen', 1]);
    expect(einsatzKeys.meldungen(1)).toEqual(['einsatz-meldungen', 1]);
    expect(einsatzKeys.lagemeldungen(1)).toEqual(['einsatz-lagemeldungen', 1]);
    expect(einsatzKeys.auftraege(1)).toEqual(['einsatz-auftraege', 1]);
    expect(einsatzKeys.nachforderungen(1)).toEqual(['einsatz-nachforderungen', 1]);
    expect(einsatzKeys.etb(1)).toEqual(['etb', 1]);
    expect(einsatzKeys.dokumente(1)).toEqual(['einsatz-dokumente', 1]);
    expect(einsatzKeys.pegel(1)).toEqual(['einsatz-pegel', 1]);
    expect(einsatzKeys.pegelVorhersage(1, 7)).toEqual(['einsatz-pegel', 1, 'vorhersage', 7]);
    // Verlauf als Sub-Key des Pegel-Prefix, Wetter als eigener Prefix.
    expect(einsatzKeys.pegelVerlauf(1)).toEqual(['einsatz-pegel', 1, 'verlauf']);
    expect(einsatzKeys.wetter(1)).toEqual(['einsatz-wetter', 1]);
  });

  it('baut die 3-elementigen Detail-Keys als [prefix, einsatzId, id]', () => {
    expect(einsatzKeys.person(1, 2)).toEqual(['einsatz-person', 1, 2]);
    // null reicht unverändert durch (enabled-Guard-Queries).
    expect(einsatzKeys.person(1, null)).toEqual(['einsatz-person', 1, null]);
    expect(einsatzKeys.einsatz(null)).toEqual(['einsatz', null]);
    expect(einsatzKeys.modulOverrides(1)).toEqual(['einsatz-modul-overrides', 1]);
    // null wie bei `einsatz`: die Kommandopalette lädt nur im Einsatzkontext.
    expect(einsatzKeys.modulOverrides(null)).toEqual(['einsatz-modul-overrides', null]);
    expect(einsatzKeys.modulVorgaben(1)).toEqual(['einsatz-modul-vorgaben', 1]);
    expect(einsatzKeys.modulVorgabenAlle()).toEqual(['einsatz-modul-vorgaben']);
    expect(einsatzKeys.modulFreigaben(1)).toEqual(['einsatz-modul-freigaben', 1]);
    expect(einsatzKeys.modulFreigaben(null)).toEqual(['einsatz-modul-freigaben', null]);
    // Prefix über alle Einsätze: Invalidierung nach einer Org-Vorgabe (LFH-669).
    expect(einsatzKeys.modulFreigabenAlle()).toEqual(['einsatz-modul-freigaben']);
    expect(einsatzKeys.personAudit(1, 2)).toEqual(['einsatz-person-audit', 1, 2]);
    expect(einsatzKeys.personenListenzugriffe(1)).toEqual(['einsatz-personen-listenzugriffe', 1]);
    expect(einsatzKeys.personenBestaetiger(1)).toEqual(['einsatz-personen-bestaetiger', 1]);
    expect(einsatzKeys.mitgliedAuswahl(1)).toEqual(['einsatz-mitglieder-auswahl', 1]);
    expect(einsatzKeys.einsatzleitungKandidaten(1)).toEqual([
      'einsatz-einsatzleitung-kandidaten',
      1,
    ]);
    expect(einsatzKeys.uhsDetail(1, 2)).toEqual(['einsatz-uhs-detail', 1, 2]);
    expect(einsatzKeys.schaden(1, 2)).toEqual(['einsatz-schaden', 1, 2]);
    expect(einsatzKeys.schadenAnhaenge(1, 2)).toEqual(['einsatz-schaden-anhaenge', 1, 2]);
    expect(einsatzKeys.personAnhaenge(1, 2)).toEqual(['einsatz-person-anhaenge', 1, 2]);
    expect(einsatzKeys.tierAnhaenge(1, 2)).toEqual(['einsatz-tier-anhaenge', 1, 2]);
    expect(einsatzKeys.uhsAnhaenge(1, 2)).toEqual(['einsatz-uhs-anhaenge', 1, 2]);
    expect(einsatzKeys.uhsAnhangZugriffe(1, 2)).toEqual(['einsatz-uhs-anhang-zugriffe', 1, 2]);
    // LFH-999: das Planbild hängt am sha256, ein Live-Ereignis lädt es nicht neu.
    expect(einsatzKeys.uhsPlanBild(1, 2, 'ab')).toEqual(['einsatz-uhs-plan-bild', 1, 2, 'ab']);
    expect(NICHT_LIVE_KEYS).toContain('einsatz-uhs-plan-bild');
    expect(einsatzKeys.tier(1, 2)).toEqual(['einsatz-tier', 1, 2]);
    expect(einsatzKeys.brDetail(1, 2)).toEqual(['einsatz-br-detail', 1, 2]);
    expect(einsatzKeys.brVerlauf(1, 2)).toEqual(['einsatz-br-verlauf', 1, 2]);
    expect(einsatzKeys.brErwartet(1, 2)).toEqual(['einsatz-br-erwartet', 1, 2]);
    expect(einsatzKeys.brStammTreffer(1, 2)).toEqual(['einsatz-br-stamm-treffer', 1, 2]);
    expect(einsatzKeys.brStammTreffer(1, 2, 'florian')).toEqual([
      'einsatz-br-stamm-treffer',
      1,
      2,
      'florian',
    ]);
    expect(einsatzKeys.befehl(1, 2)).toEqual(['einsatz-befehl', 1, 2]);
    expect(einsatzKeys.lagebericht(1, 2)).toEqual(['einsatz-lagebericht', 1, 2]);
  });

  it('baut die variadischen Filter-/Kontext-Keys exakt wie die bisherigen Inline-Literale', () => {
    expect(einsatzKeys.gefahrenmatrix(1, 7)).toEqual(['gefahrenmatrix', 1, 7]);
    expect(einsatzKeys.gefahrenmatrix(1, null)).toEqual(['gefahrenmatrix', 1, null]);
    expect(einsatzKeys.chatNachrichtenKanal(1, 5)).toEqual(['einsatz-chat-nachrichten', 1, 5]);
    expect(einsatzKeys.chatNachrichtenKanal(1, null)).toEqual([
      'einsatz-chat-nachrichten',
      1,
      null,
    ]);
    expect(einsatzKeys.meldungenPhase(1, 'offen', 'alle')).toEqual([
      'einsatz-meldungen',
      1,
      'offen',
      'alle',
    ]);
    expect(einsatzKeys.meldungenPhase(1, 'abgeschlossen', 'extern')).toEqual([
      'einsatz-meldungen',
      1,
      'abgeschlossen',
      'extern',
    ]);
    expect(einsatzKeys.meldungKennzahlen(1, 'alle')).toEqual([
      'einsatz-meldungen',
      1,
      'kennzahlen',
      'alle',
    ]);
    expect(einsatzKeys.meldungEinzeln(1, 9)).toEqual(['einsatz-meldungen', 1, 'einzeln', 9]);
    expect(einsatzKeys.erinnerungenPhase(1, 'offen')).toEqual(['einsatz-erinnerungen', 1, 'offen']);
    expect(einsatzKeys.erinnerungKennzahlen(1)).toEqual(['einsatz-erinnerungen', 1, 'kennzahlen']);
    expect(einsatzKeys.personenAuswahl(1)).toEqual(['einsatz-personen-auswahl', 1]);
    // Ohne Suchbegriff steht `''` (oxgob5gk, D9): Meldebild, Kräfteübersicht und Gerät teilen so
    // den Eintrag des ungefilterten Boards.
    expect(einsatzKeys.auftraegePhase(1, 'offen', 'alle', 'alle')).toEqual([
      'einsatz-auftraege',
      1,
      'offen',
      'alle',
      'alle',
      '',
    ]);
    expect(einsatzKeys.auftraegePhase(1, 'abgeschlossen', 'extern', 'einheit:3', 'H12')).toEqual([
      'einsatz-auftraege',
      1,
      'abgeschlossen',
      'extern',
      'einheit:3',
      'H12',
    ]);
    expect(einsatzKeys.auftragKennzahlen(1, 'alle', 'alle')).toEqual([
      'einsatz-auftraege',
      1,
      'kennzahlen',
      'alle',
      'alle',
      '',
    ]);
    expect(einsatzKeys.auftragKennzahlen(1, 'alle', 'alle', 'H12')).toEqual([
      'einsatz-auftraege',
      1,
      'kennzahlen',
      'alle',
      'alle',
      'H12',
    ]);
    expect(einsatzKeys.auftragEinzeln(1, 9)).toEqual(['einsatz-auftraege', 1, 'einzeln', 9]);
    expect(einsatzKeys.tiereHalter(1, 2)).toEqual(['einsatz-tiere', 1, 'halter', 2]);
    expect(einsatzKeys.schaedenGeschaedigt(1, 2)).toEqual([
      'einsatz-schaeden',
      1,
      'geschaedigt',
      2,
    ]);
    // Lagebesprechung (LLH-1111): eigenes Modul, der Verlauf liegt UNTER dem Prefix des Stands —
    // das `lagebesprechung`-Ereignis invalidiert beide.
    expect(einsatzKeys.lagebesprechung(1)).toEqual(['einsatz-lagebesprechung', 1]);
    expect(einsatzKeys.lagebesprechungen(1)).toEqual(['einsatz-lagebesprechung', 1, 'verlauf']);
    // Fernmeldewesen (LLH-1180): Kommunikationsplan und Skizze unter EINEM eigenen Prefix.
    expect(einsatzKeys.fernmeldewesenKommunikationsplan(1)).toEqual([
      'einsatz-fernmeldewesen',
      1,
      'kommunikationsplan',
    ]);
    expect(einsatzKeys.fernmeldewesenSkizze(1)).toEqual(['einsatz-fernmeldewesen', 1, 'skizze']);
    // Liste und Vorgaben UNTER dem Ablösungs-Prefix: das `abloesung`-Ereignis trifft beide.
    expect(einsatzKeys.abloesungen(1)).toEqual(['einsatz-abloesungen', 1]);
    expect(einsatzKeys.abloesungListe(1, 'laufend')).toEqual([
      'einsatz-abloesungen',
      1,
      'liste',
      'laufend',
    ]);
    expect(einsatzKeys.abloesungVorgaben(1)).toEqual(['einsatz-abloesungen', 1, 'vorgaben']);
    expect(einsatzKeys.abloesungEinsatzVorgabe(1)).toEqual([
      'einsatz-abloesungen',
      1,
      'schichtmodell',
    ]);
    // Kräfte-Zeitachse (LFH-552): Listen und Einzelsichten UNTER einem Prefix, damit die vier
    // Ereignisse `einheit`/`personal`/`fahrzeug`/`abloesung` alle treffen.
    expect(einsatzKeys.kraefteZeitachse(1)).toEqual(['einsatz-kraefte-zeitachse', 1]);
    expect(einsatzKeys.kraefteZeitachseEinheiten(1)).toEqual([
      'einsatz-kraefte-zeitachse',
      1,
      'einheiten',
    ]);
    expect(einsatzKeys.kraefteZeitachsePersonal(1)).toEqual([
      'einsatz-kraefte-zeitachse',
      1,
      'personal',
    ]);
    // Grenzwerte (LLH-730) im Unterbereich des Moduls: die Modulsperre räumt sie mit.
    expect(einsatzKeys.kraefteZeitachseGrenzwerte(1, 'einheiten')).toEqual([
      'einsatz-kraefte-zeitachse',
      1,
      'einheiten',
      'grenzwerte',
    ]);
    expect(einsatzKeys.kraefteZeitachseGrenzwerte(1, 'personal')).toEqual([
      'einsatz-kraefte-zeitachse',
      1,
      'personal',
      'grenzwerte',
    ]);
    expect(einsatzKeys.kraefteZeitachseEinheit(1, 7)).toEqual([
      'einsatz-kraefte-zeitachse',
      1,
      'einheit',
      7,
    ]);
    expect(einsatzKeys.kraefteZeitachsePerson(1, 9)).toEqual([
      'einsatz-kraefte-zeitachse',
      1,
      'person',
      9,
    ]);
    expect(einsatzKeys.betreuung(1)).toEqual(['einsatz-betreuung', 1]);
    // Kopfzahl UNTER dem Betreuungs-Prefix. Der Stichtag ist der Wire-String, kein Objekt.
    expect(einsatzKeys.betreuungKopfzahl(1, '2026-09-23 12:00:00')).toEqual([
      'einsatz-betreuung',
      1,
      'kopfzahl',
      '2026-09-23 12:00:00',
    ]);
    // Ohne Stichtag ein fester Platzhalter statt eines Zeitstempels, sonst entstünde bei jedem
    // Rendern ein neuer Key.
    expect(einsatzKeys.betreuungKopfzahl(1)).toEqual(['einsatz-betreuung', 1, 'kopfzahl', 'jetzt']);
    // Verlauf UNTER dem Prefix seines Moduls, ohne eigenen Event-Eintrag (LLH-1034: Bezirke
    // gehören zur Evakuierung).
    expect(einsatzKeys.betreuungVerlauf(1, 9)).toEqual(['einsatz-betreuung', 1, 'verlauf', 9]);
    expect(einsatzKeys.evakuierung(1)).toEqual(['einsatz-evakuierung', 1]);
    expect(einsatzKeys.evakuierungVerlauf(1, 5)).toEqual(['einsatz-evakuierung', 1, 'verlauf', 5]);
    expect(einsatzKeys.verpflegung(1)).toEqual(['einsatz-verpflegung', 1]);
    expect(einsatzKeys.infotelefon(1)).toEqual(['einsatz-infotelefon', 1]);
    // Informationstelefon (LLH-732): Seitenkette, Zählung und Einzelabruf unter EINEM Prefix.
    expect(einsatzKeys.infotelefonListe(1, 'offen')).toEqual([
      'einsatz-infotelefon',
      1,
      'liste',
      'offen',
    ]);
    expect(einsatzKeys.infotelefonZaehler(1)).toEqual(['einsatz-infotelefon', 1, 'zaehler']);
    expect(einsatzKeys.infotelefonAnruf(1, 4)).toEqual(['einsatz-infotelefon', 1, 'anruf', 4]);
    expect(einsatzKeys.etbListe(1, { typ: 'x' })).toEqual(['etb', 1, { typ: 'x' }]);
    // Lesemarke UNTER dem ETB-Prefix: das `etb`-Ereignis invalidiert sie mit.
    expect(einsatzKeys.etbLesemarke(1)).toEqual(['etb', 1, 'lesemarke']);
    // Zählung UNTER dem ETB-Prefix, mit Filter im Key.
    expect(einsatzKeys.etbZaehler(1, { q: 'x' })).toEqual(['etb', 1, 'zaehler', { q: 'x' }]);
    expect(einsatzKeys.modulZaehler(1)).toEqual(['einsatz-modul-zaehler', 1]);
    // Die gerundeten Koordinaten sind Teil des Keys — Cache-Trefferquote hängt daran.
    expect(einsatzKeys.ortVorschau(1, 52.123, 13.456, 'uhs:5')).toEqual([
      'ort-vorschau',
      1,
      52.123,
      13.456,
      'uhs:5',
    ]);
    expect(einsatzKeys.ortSuche(1, 'Hauptstraße 12')).toEqual(['ort-suche', 1, 'Hauptstraße 12']);
    // Ortsfeld (LFH-1175): eigener Prefix, die Lagekarten-Suche fragt eine andere Route.
    expect(einsatzKeys.einsatzortSuche(1, 'Hauptstraße 12')).toEqual([
      'einsatzort-suche',
      1,
      'Hauptstraße 12',
    ]);
    expect(einsatzKeys.ortVorschau(1, null, null, null)).toEqual([
      'ort-vorschau',
      1,
      null,
      null,
      null,
    ]);
  });

  it('deckt jeden EINSATZ_KEYS-Prefix mit mindestens einer Factory-Funktion ab', () => {
    const abgedeckt = new Set(
      Object.values(einsatzKeys).map(
        (fn) => (fn as unknown as (...a: unknown[]) => unknown[])(1, 1)[0],
      ),
    );
    for (const prefix of Object.values(EINSATZ_KEYS)) {
      expect(abgedeckt, `kein Factory-Eintrag für Prefix ${prefix}`).toContain(prefix);
    }
  });
});

/**
 * ETB-Druckansicht: ein Druckbeleg ist ein SCHNAPPSCHUSS. Deshalb ein eigener Prefix außerhalb
 * von `etb` (das Live-Ereignis matcht per Prefix nur `['etb', …]`) und ein Eintrag in
 * `NICHT_LIVE_KEYS`.
 */
describe('einsatzKeys.etbDruck (LFH-22)', () => {
  it('baut den Key als [prefix, einsatzId, filter] mit handgeschriebenem Prefix', () => {
    expect(einsatzKeys.etbDruck(1, { typ: 'meldung' })).toEqual([
      'einsatz-etb-druck',
      1,
      { typ: 'meldung' },
    ]);
  });

  it('ist nicht live: kein Ereignis invalidiert ihn, NICHT_LIVE_KEYS führt ihn', () => {
    expect(NICHT_LIVE_KEYS as readonly string[]).toContain('einsatz-etb-druck');
    for (const prefixe of Object.values(EINSATZ_STREAM_EVENTS)) {
      expect(prefixe as readonly string[]).not.toContain('einsatz-etb-druck');
    }
    // Und der Prefix des Tagebuchs trifft ihn nicht (TanStack matcht per Präfix).
    expect(einsatzKeys.etbDruck(1, {})[0]).not.toBe(EINSATZ_KEYS.etb);
  });
});

/**
 * Druck der Modul-Listen (LFH-727, design.md D4): drei Schnappschüsse mit eigenem Prefix, nicht
 * live. Der Filter gehört NICHT in den Key — er wählt aus der geladenen Menge, und ein Wechsel darf
 * beim Personendruck keinen zweiten protokollierten Abruf auslösen.
 */
describe('Druck-Keys der Modul-Listen (LFH-727)', () => {
  it('baut die Keys als [prefix, einsatzId] mit handgeschriebenem Prefix', () => {
    expect(einsatzKeys.personenDruck(1)).toEqual(['einsatz-personen-druck', 1]);
    expect(einsatzKeys.tiereDruck(1)).toEqual(['einsatz-tiere-druck', 1]);
    expect(einsatzKeys.schaedenDruck(1)).toEqual(['einsatz-schaeden-druck', 1]);
  });

  it('ist nicht live: kein Ereignis invalidiert sie, NICHT_LIVE_KEYS führt sie', () => {
    for (const prefix of [
      'einsatz-personen-druck',
      'einsatz-tiere-druck',
      'einsatz-schaeden-druck',
    ]) {
      expect(NICHT_LIVE_KEYS as readonly string[]).toContain(prefix);
      for (const prefixe of Object.values(EINSATZ_STREAM_EVENTS)) {
        expect(prefixe as readonly string[]).not.toContain(prefix);
      }
    }
    // Und die Prefixe der Listen treffen sie nicht (TanStack matcht per Präfix).
    expect(einsatzKeys.personenDruck(1)[0]).not.toBe(einsatzKeys.personen(1)[0]);
    expect(einsatzKeys.tiereDruck(1)[0]).not.toBe(einsatzKeys.tiere(1)[0]);
    expect(einsatzKeys.schaedenDruck(1)[0]).not.toBe(einsatzKeys.schaeden(1)[0]);
  });
});

/**
 * Einsatzbericht: EIN Schnappschuss über alle Quellen (LFH-726, design.md D4). Eigener Prefix,
 * damit kein Modul-Ereignis den geöffneten Bericht per Präfix ändert.
 */
describe('einsatzKeys.einsatzberichtDruck (LFH-726)', () => {
  it('baut den Key als [prefix, einsatzId, auswahl] mit handgeschriebenem Prefix', () => {
    // Die Auswahl der Blöcke (LFH-902) bestimmt, welche Quellen geladen werden: eigener Stand je
    // Auswahl, wie der Filter im ETB-Druck.
    expect(einsatzKeys.einsatzberichtDruck(7, 'stammdaten,kraefte')).toEqual([
      'einsatz-einsatzbericht-druck',
      7,
      'stammdaten,kraefte',
    ]);
  });

  it('ist nicht live: kein Ereignis invalidiert ihn, NICHT_LIVE_KEYS führt ihn', () => {
    expect(NICHT_LIVE_KEYS as readonly string[]).toContain('einsatz-einsatzbericht-druck');
    for (const prefixe of Object.values(EINSATZ_STREAM_EVENTS)) {
      expect(prefixe as readonly string[]).not.toContain('einsatz-einsatzbericht-druck');
    }
  });
});

/**
 * Auftragsdruck (LLH-1171, design.md D2 der Change `ianaw5k1-auftrag-drucken`): ein Auftrag als
 * Schnappschuss. Eigener Prefix außerhalb von `auftraege`, sonst zöge ihn das Ereignis `auftrag`
 * per Präfix mit, und eine Quittung an einem anderen Gerät änderte das offene Blatt.
 */
describe('einsatzKeys.auftragDruck (LLH-1171)', () => {
  it('baut den Key als [prefix, einsatzId, auftragId] mit handgeschriebenem Prefix', () => {
    expect(einsatzKeys.auftragDruck(5, 31)).toEqual(['einsatz-auftrag-druck', 5, 31]);
  });

  it('ist nicht live: kein Ereignis invalidiert ihn, NICHT_LIVE_KEYS führt ihn', () => {
    expect(NICHT_LIVE_KEYS as readonly string[]).toContain('einsatz-auftrag-druck');
    for (const prefixe of Object.values(EINSATZ_STREAM_EVENTS)) {
      expect(prefixe as readonly string[]).not.toContain('einsatz-auftrag-druck');
    }
    expect(einsatzKeys.auftragDruck(5, 31)[0]).not.toBe(EINSATZ_KEYS.auftraege);
  });
});

/**
 * Offene Punkte vor dem Einsatzabschluss (LLH-1814): ein Abruf beim Öffnen des Dialogs, nicht live
 * und nicht auf der Platte (ohne Netz schließt niemand ab).
 */
describe('einsatzKeys.abschlussPruefung (LLH-1814)', () => {
  it('baut den Key als [prefix, einsatzId] mit handgeschriebenem Prefix', () => {
    expect(einsatzKeys.abschlussPruefung(5)).toEqual(['einsatz-abschluss-pruefung', 5]);
  });

  it('ist nicht live und nicht im Lagebild offline', () => {
    expect(NICHT_LIVE_KEYS as readonly string[]).toContain('einsatz-abschluss-pruefung');
    for (const prefixe of Object.values(EINSATZ_STREAM_EVENTS)) {
      expect(prefixe as readonly string[]).not.toContain('einsatz-abschluss-pruefung');
    }
    expect(istLagebildOfflineKey(einsatzKeys.abschlussPruefung(5))).toBe(false);
  });
});

/**
 * Druckansicht einer Person (LLH-1120): ein Schnappschuss mit eigenem Prefix außerhalb von
 * `person`, nicht live und nicht auf der Platte; jeder Abruf schreibt einen `druck`-Eintrag.
 */
describe('einsatzKeys.personDruck (LLH-1120)', () => {
  it('baut den Key als [prefix, einsatzId, personId] mit handgeschriebenem Prefix', () => {
    expect(einsatzKeys.personDruck(5, 10)).toEqual(['einsatz-person-druck', 5, 10]);
  });

  it('ist nicht live und liegt nicht unter dem Prefix des Details', () => {
    expect(NICHT_LIVE_KEYS as readonly string[]).toContain('einsatz-person-druck');
    for (const prefixe of Object.values(EINSATZ_STREAM_EVENTS)) {
      expect(prefixe as readonly string[]).not.toContain('einsatz-person-druck');
    }
    expect(einsatzKeys.personDruck(5, 10)[0]).not.toBe(EINSATZ_KEYS.person);
  });
});

/**
 * Registrierliste drucken (LLH-1616): Schnappschuss mit eigenem Prefix außerhalb von
 * `registrierliste`, nicht live und nicht auf der Platte; jeder Abruf protokolliert je Person.
 * Die Wahl „Unverträglichkeiten“ ist Teil des Keys: eine andere Fassung ist ein anderer Abruf.
 */
describe('einsatzKeys.registrierlisteDruck (LLH-1616)', () => {
  it('baut den Key als [prefix, einsatzId, stelleId, hasUnvertraeglichkeiten]', () => {
    expect(einsatzKeys.registrierlisteDruck(5, 3, false)).toEqual([
      'einsatz-registrierliste-druck',
      5,
      3,
      false,
    ]);
    expect(einsatzKeys.registrierlisteDruck(5, 3, true)).not.toEqual(
      einsatzKeys.registrierlisteDruck(5, 3, false),
    );
  });

  it('ist nicht live und liegt nicht unter dem Prefix der Bildschirmliste', () => {
    expect(NICHT_LIVE_KEYS as readonly string[]).toContain('einsatz-registrierliste-druck');
    for (const prefixe of Object.values(EINSATZ_STREAM_EVENTS)) {
      expect(prefixe as readonly string[]).not.toContain('einsatz-registrierliste-druck');
    }
    expect(einsatzKeys.registrierlisteDruck(5, 3, false)[0]).not.toBe(EINSATZ_KEYS.registrierliste);
  });
});

describe('istRueckmeldungenKey (LFH-610)', () => {
  it('trifft die Rückmeldungen jedes Einsatzes, aber keine Meldungsliste', () => {
    expect(istRueckmeldungenKey(['einsatz-meldungen', 7, 'rueckmeldungen'])).toBe(true);
    expect(istRueckmeldungenKey(['einsatz-meldungen', 7, 'intern'])).toBe(false);
    expect(istRueckmeldungenKey(['einsatz-meldungen', 7])).toBe(false);
    expect(istRueckmeldungenKey(['einsatz-auftraege', 7, 'rueckmeldungen'])).toBe(false);
    expect(einsatzKeys.meldungenRueckmeldungen(7)).toEqual([
      'einsatz-meldungen',
      7,
      'rueckmeldungen',
    ]);
  });
});

describe('istKeyDesEinsatzes (LFH-690)', () => {
  it('trifft jeden einsatz-scoped Key des einen Einsatzes, auch Detail- und Sub-Keys', () => {
    for (const key of [
      einsatzKeys.einsatz(7),
      einsatzKeys.etb(7),
      einsatzKeys.person(7, 3),
      einsatzKeys.meldungenRueckmeldungen(7),
      einsatzKeys.fahrzeuge(7),
      einsatzKeys.modulOverrides(7),
    ]) {
      expect(istKeyDesEinsatzes(key, 7), JSON.stringify(key)).toBe(true);
    }
  });

  it('lässt einen anderen Einsatz und die globalen Kataloge stehen (Gegenaussage)', () => {
    expect(istKeyDesEinsatzes(einsatzKeys.etb(8), 7)).toBe(false);
    expect(istKeyDesEinsatzes(einsatzKeys.einsatz(null), 7)).toBe(false);
    // `personalListe` trägt an Stelle 1 einen Filter, keine ID — und `personal` heißt als
    // globaler Prefix anders als `einsatz-personal`. Getroffen wird nur über den Prefix.
    expect(istKeyDesEinsatzes(globalKeys.personalListe('alle'), 7)).toBe(false);
    expect(istKeyDesEinsatzes(globalKeys.einsaetze(), 7)).toBe(false);
    // Ein fremder Prefix mit passender ID: kein Registry-Key, also kein Treffer.
    expect(istKeyDesEinsatzes(['irgendwas', 7], 7)).toBe(false);
  });
});

describe('einsatzKeys.schadenAnhaenge (LFH-21)', () => {
  // `new QueryClient()` statt `neuerQueryClient()`: dessen `gcTime: 0` räumte den
  // unbeobachteten Eintrag beim ersten `await` weg, und die Aussage würde trivial grün.
  it('das schaden-Ereignis invalidiert die Anhangliste eines Schadens per Prefix', async () => {
    const qc = new QueryClient();
    qc.setQueryData(einsatzKeys.schadenAnhaenge(1, 2), []);
    qc.setQueryData(['einsatz-schaden-anhaenge', 9, 2], []);
    for (const prefix of EINSATZ_STREAM_EVENTS.schaden) {
      await qc.invalidateQueries({ queryKey: [prefix, 1] });
    }
    expect(qc.getQueryState(['einsatz-schaden-anhaenge', 1, 2])?.isInvalidated).toBe(true);
    expect(
      qc.getQueryState(['einsatz-schaden-anhaenge', 9, 2])?.isInvalidated,
      'ein anderer Einsatz bleibt unberührt',
    ).toBe(false);
  });
});

describe('einsatzKeys.etbTimeline', () => {
  // `new QueryClient()`: siehe `einsatzKeys.schadenAnhaenge`.
  it('das etb-Ereignis invalidiert den Zeitverlauf per Prefix der Liste', async () => {
    const qc = new QueryClient();
    const key = einsatzKeys.etbTimeline(1, '2026-05-23T18:00:00Z', '2026-05-23T19:00:00Z');
    expect(key.slice(0, 2)).toEqual(einsatzKeys.etb(1));
    qc.setQueryData(key, {});
    for (const prefix of EINSATZ_STREAM_EVENTS.etb) {
      await qc.invalidateQueries({ queryKey: [prefix, 1] });
    }
    expect(qc.getQueryState(key)?.isInvalidated).toBe(true);
  });

  it('steht nicht im Lagebild offline: die Spanne wandert', () => {
    expect(istLagebildOfflineKey(einsatzKeys.etbTimeline(1, 'a', 'b'))).toBe(false);
  });
});

describe('einsatzKeys.speicherBelegung (LLH-2459)', () => {
  it('liegt nicht im Lagebild offline: die Liste trägt Dateinamen', () => {
    expect(einsatzKeys.speicherBelegung(1)).toEqual(['einsatz-speicher-belegung', 1]);
    expect(istLagebildOfflineKey(einsatzKeys.speicherBelegung(1))).toBe(false);
  });
});

describe('einsatzKeys.personAnhaenge (LFH-757)', () => {
  it('das person-Ereignis invalidiert die Anhangliste, nicht das Detail', async () => {
    const qc = new QueryClient();
    qc.setQueryData(einsatzKeys.personAnhaenge(1, 2), []);
    qc.setQueryData(einsatzKeys.person(1, 2), { id: 2 });
    for (const prefix of EINSATZ_STREAM_EVENTS.person) {
      await qc.invalidateQueries({ queryKey: [prefix, 1] });
    }
    expect(qc.getQueryState(['einsatz-person-anhaenge', 1, 2])?.isInvalidated).toBe(true);
    expect(
      qc.getQueryState(['einsatz-person', 1, 2])?.isInvalidated,
      'das Detail schreibt je Abruf eine Audit-Zeile und bleibt still',
    ).toBe(false);
  });

  it('steht nicht im Lagebild offline', () => {
    expect(istLagebildOfflineKey(einsatzKeys.personAnhaenge(1, 2))).toBe(false);
  });
});

describe('einsatzKeys.tierAnhaenge / uhsAnhaenge (LFH-758)', () => {
  it.each([
    ['tier', 'einsatz-tier-anhaenge'],
    ['uhs', 'einsatz-uhs-anhaenge'],
  ] as const)('das %s-Ereignis invalidiert die Anhangliste per Prefix', async (ereignis, key) => {
    const qc = new QueryClient();
    qc.setQueryData([key, 1, 2], []);
    qc.setQueryData([key, 9, 2], []);
    qc.setQueryData(['einsatz-uhs-anhang-zugriffe', 1, 2], []);
    for (const prefix of EINSATZ_STREAM_EVENTS[ereignis]) {
      await qc.invalidateQueries({ queryKey: [prefix, 1] });
    }
    expect(qc.getQueryState([key, 1, 2])?.isInvalidated).toBe(true);
    expect(qc.getQueryState([key, 9, 2])?.isInvalidated, 'anderer Einsatz').toBe(false);
    expect(
      qc.getQueryState(['einsatz-uhs-anhang-zugriffe', 1, 2])?.isInvalidated,
      'das Zugriffsprotokoll bleibt',
    ).toBe(false);
  });
});

// LFH-734: Org-Ereignisse → globale Prefixe. Literale, nicht die Konstanten: der Wire-Name und
// die Prefixe sind der Vertrag (ein still umbenannter Key träfe sonst ein anderes Cache-Fach).
describe('ORG_STREAM_EVENTS (LFH-734)', () => {
  it('einsatzliste frischt die Einsatzliste und die Admin-Listen auf', () => {
    expect(ORG_STREAM_EVENTS.einsatzliste).toEqual(['einsaetze', 'demo-daten', 'aufbewahrung']);
  });

  it('planung frischt die Planungen und den Demo-Stand auf (LLH-1585)', () => {
    expect(ORG_STREAM_EVENTS.planung).toEqual(['planungen', 'demo-daten']);
  });

  it('einsatzvorschlaege frischt die Vorschläge auf (LLH-1192)', () => {
    expect(ORG_STREAM_EVENTS.einsatzvorschlaege).toEqual(['einsatzvorschlaege']);
  });

  it('stammdaten frischt jeden Katalog, die Organisation und die Einsatzliste auf', () => {
    expect([...ORG_STREAM_EVENTS.stammdaten].sort()).toEqual(
      [
        'personal',
        'personal-status',
        'personal-vorschlaege',
        'fahrzeuge',
        'fahrzeug-status',
        'fahrzeug-vorschlaege',
        'material',
        'material-kategorien',
        'sprechgruppen',
        'qualifikationen',
        'einheit-typen',
        'einheit-vorlagen',
        // Verpflegungsplan der Organisation (LLH-1058).
        'verpflegung-vorlagen',
        'etb-bausteine',
        // Eigene Begriffe der Org im Wortkatalog der Zeichen (LLH-2579).
        'zeichen-begriffe',
        // Drehbücher des Trainingsmodus (LLH-2716).
        'drehbuecher',
        'stichwort-vorschlaege',
        // Einsatz-Vorlagen (LLH-1375).
        'einsatz-vorlagen',
        // Bestand der Bereitschaft (LLH-1820).
        'bereitschaft',
        'externe-stellen',
        'fuehrungsfunktionen',
        // Einsatzrollen mit ihren Rechten (LLH-2282).
        'einsatzrollen',
        'schichtmodelle',
        // Richtwerte des Unterkunftsrechners (LLH-1520).
        'unterkunft-richtwerte',
        'organisation',
        // Herkunft der Stammdaten (LLH-1493): eine Nachlieferung vom Hub ändert „vom Hub“.
        'stammdaten-herkunft',
        // Eine Übernahme aus Datei oder Schnappschuss (LLH-2121) erledigt den Hinweis „zum Prüfen“.
        'stammdaten-schnappschuesse',
        // Die Liste zeigt den Namen der Organisation und Labels der Führungsfunktionen.
        'einsaetze',
      ].sort(),
    );
  });

  it('trifft per einstelligem Prefix auch die Filter-Fächer', () => {
    const qc = new QueryClient();
    qc.setQueryData(['personal', 'alle'], { wert: 1 });
    qc.setQueryData(['sprechgruppen', 'alle'], { wert: 1 });
    qc.setQueryData(['externe-stellen', 'aktiv'], { wert: 1 });
    for (const key of ORG_STREAM_EVENTS.stammdaten) {
      void qc.invalidateQueries({ queryKey: [key] });
    }
    expect(qc.getQueryState(['personal', 'alle'])?.isInvalidated).toBe(true);
    expect(qc.getQueryState(['sprechgruppen', 'alle'])?.isInvalidated).toBe(true);
    expect(qc.getQueryState(['externe-stellen', 'aktiv'])?.isInvalidated).toBe(true);
  });
});

describe('EINSATZ_STREAM_ZIELE (LFH-931)', () => {
  const ziele = (event: keyof typeof EINSATZ_STREAM_ZIELE, p: Record<string, unknown>) =>
    EINSATZ_STREAM_ZIELE[event]?.(p, 7);

  it('ein Entwurfs-PATCH nur an Abschnitten trifft nur das Detail', () => {
    expect(ziele('lagebericht', { einsatz_id: 7, lagebericht_id: 3, nur_inhalt: true })).toEqual([
      { art: 'key', key: einsatzKeys.lagebericht(7, 3) },
    ]);
    expect(ziele('befehl', { einsatz_id: 7, befehl_id: 4, nur_inhalt: true })).toEqual([
      { art: 'key', key: einsatzKeys.befehl(7, 4) },
    ]);
  });

  it('eine geänderte Anlage trifft nur die Anlagen des Dokuments', () => {
    expect(ziele('lagebericht', { einsatz_id: 7, lagebericht_id: 3, anlagen: true })).toEqual([
      { art: 'key', key: einsatzKeys.lageberichtAnlagen(7, 3) },
    ]);
    expect(ziele('befehl', { einsatz_id: 7, befehl_id: 4, anlagen: true })).toEqual([
      { art: 'key', key: einsatzKeys.befehlAnlagen(7, 4) },
    ]);
  });

  it('ein Titelwechsel oder Statuswechsel trifft auch die Kopfliste', () => {
    expect(ziele('lagebericht', { einsatz_id: 7, lagebericht_id: 3 })).toEqual([
      { art: 'key', key: einsatzKeys.lageberichte(7) },
      { art: 'key', key: einsatzKeys.lagebericht(7, 3) },
    ]);
  });

  it('ohne Kennung fällt die Zuordnung auf die Prefixe zurück', () => {
    expect(ziele('lagebericht', { einsatz_id: 7 })).toBeNull();
    expect(ziele('schaden', { einsatz_id: 7 })).toBeNull();
    expect(ziele('person', { einsatz_id: 7 })).toBeNull();
    // Das Informationstelefon gleicht immer über den Prefix ab: Liste, Zählung, Einzelabruf.
    expect(EINSATZ_STREAM_ZIELE.infotelefon).toBeUndefined();
  });

  it('ein Anhang trifft nur die Anhangliste, sonst Zeile und Geschädigten-Listen', () => {
    expect(ziele('schaden', { einsatz_id: 7, schaden_id: 9, anhang: true })).toEqual([
      { art: 'key', key: einsatzKeys.schadenAnhaenge(7, 9) },
    ]);
    expect(ziele('schaden', { einsatz_id: 7, schaden_id: 9 })).toEqual([
      { art: 'zeile', ziel: 'schaeden', id: 9 },
      // LLH-1832: das offene Detail dieses Schadens gleicht mit ab (Storno-Sperre).
      { art: 'key', key: einsatzKeys.schaden(7, 9) },
      { art: 'key', key: einsatzKeys.schaedenGeschaedigtAlle(7) },
      { art: 'key', key: einsatzKeys.schaedenKennzahlenAlle(7) },
    ]);
  });

  // LLH-1682: die Personenlisten zeilenweise, die übrigen Abnehmer des Ereignisses wie bisher, die
  // Anhänge nur dieser Person.
  it('ein person-Ereignis mit Kennung trifft die Zeile und die übrigen Abnehmer', () => {
    expect(ziele('person', { einsatz_id: 7, person_id: 4 })).toEqual([
      { art: 'zeile', ziel: 'personen', id: 4 },
      // LLH-1832: der protokollfreie Stand der offenen Detailseite, nicht das Detail.
      { art: 'key', key: einsatzKeys.personStand(7, 4) },
      { art: 'key', key: einsatzKeys.modulZaehler(7) },
      { art: 'key', key: einsatzKeys.betreuung(7) },
      { art: 'key', key: einsatzKeys.personAnhaenge(7, 4) },
      { art: 'key', key: einsatzKeys.personenTransportmittel(7) },
      { art: 'key', key: einsatzKeys.registrierlisteAlle(7) },
      { art: 'key', key: einsatzKeys.alarme(7) },
      { art: 'key', key: einsatzKeys.uebernahmen(7) },
    ]);
  });

  it('jede gezielte Zuordnung trifft nur Keys ihres Ereignisses aus EINSATZ_STREAM_EVENTS', () => {
    const proben: Record<string, Record<string, unknown>[]> = {
      lagebericht: [
        { lagebericht_id: 1 },
        { lagebericht_id: 1, nur_inhalt: true },
        { lagebericht_id: 1, anlagen: true },
      ],
      befehl: [{ befehl_id: 1 }, { befehl_id: 1, anlagen: true }],
      schaden: [{ schaden_id: 1 }, { schaden_id: 1, anhang: true }],
      person: [{ person_id: 1 }],
    };
    for (const [event, payloads] of Object.entries(proben)) {
      const erlaubt: readonly string[] =
        EINSATZ_STREAM_EVENTS[event as keyof typeof EINSATZ_STREAM_EVENTS];
      for (const p of payloads) {
        for (const z of ziele(event as keyof typeof EINSATZ_STREAM_ZIELE, p) ?? []) {
          if (z.art === 'key') expect(erlaubt).toContain(z.key[0]);
        }
      }
    }
  });
});

describe('Storno-Sperre offener Detailseiten (LLH-1832)', () => {
  it('das Person-Detail bleibt nicht live, sein Stand ist es', () => {
    expect(NICHT_LIVE_KEYS).toContain(EINSATZ_KEYS.person);
    expect(EINSATZ_STREAM_EVENTS.person).not.toContain(EINSATZ_KEYS.person);
    expect(EINSATZ_STREAM_EVENTS.person).toContain(EINSATZ_KEYS.personStand);
  });

  it('Tier- und Schadendetail sind live', () => {
    expect(NICHT_LIVE_KEYS).not.toContain(EINSATZ_KEYS.tier);
    expect(NICHT_LIVE_KEYS).not.toContain(EINSATZ_KEYS.schaden);
    expect(EINSATZ_STREAM_EVENTS.tier).toContain(EINSATZ_KEYS.tier);
    expect(EINSATZ_STREAM_EVENTS.schaden).toContain(EINSATZ_KEYS.schaden);
  });

  it('der Stand einer Betreuungsstelle ist live über betreuung', () => {
    expect(EINSATZ_STREAM_EVENTS.betreuung).toContain(EINSATZ_KEYS.betreuungsstelleStand);
    expect(einsatzKeys.betreuungsstelleStand(7, 3)).toEqual([
      EINSATZ_KEYS.betreuungsstelleStand,
      7,
      3,
    ]);
  });
});

describe('einsatzKeys.einheitAusVorlage (LLH-1049)', () => {
  it('baut den Key als [prefix, einsatzId, vorlageId] mit handgeschriebenem Prefix', () => {
    expect(EINSATZ_KEYS.einheitAusVorlage).toBe('einsatz-einheit-aus-vorlage');
    expect(einsatzKeys.einheitAusVorlage(1, 7)).toEqual(['einsatz-einheit-aus-vorlage', 1, 7]);
  });

  // `new QueryClient()`: siehe `einsatzKeys.schadenAnhaenge`.
  it('ist live über einheit, fahrzeug und personal, und jedes davon trifft sie', async () => {
    for (const ereignis of ['einheit', 'fahrzeug', 'personal'] as const) {
      const qc = new QueryClient();
      qc.setQueryData(einsatzKeys.einheitAusVorlage(1, 7), {});
      qc.setQueryData(['einsatz-einheit-aus-vorlage', 9, 7], {});
      for (const prefix of EINSATZ_STREAM_EVENTS[ereignis]) {
        await qc.invalidateQueries({ queryKey: [prefix, 1] });
      }
      expect(qc.getQueryState(['einsatz-einheit-aus-vorlage', 1, 7])?.isInvalidated, ereignis).toBe(
        true,
      );
      expect(qc.getQueryState(['einsatz-einheit-aus-vorlage', 9, 7])?.isInvalidated).toBe(false);
    }
  });

  it('steht nicht im Lagebild offline: Bilden geht nur mit Server', () => {
    expect(istLagebildOfflineKey(einsatzKeys.einheitAusVorlage(1, 7))).toBe(false);
  });
});

describe('Registrierliste und Kostformen (LLH-1612)', () => {
  it('baut die Keys mit handgeschriebenem Prefix', () => {
    expect(EINSATZ_KEYS.registrierliste).toBe('einsatz-registrierliste');
    expect(einsatzKeys.registrierliste(1, 8)).toEqual(['einsatz-registrierliste', 1, 8]);
    expect(einsatzKeys.registrierlisteAlle(1)).toEqual(['einsatz-registrierliste', 1]);
    expect(einsatzKeys.betreuungKostformen(1)).toEqual(['einsatz-betreuung', 1, 'kostformen']);
  });

  it('die Registrierliste steht nicht im Lagebild offline, die Kostformen (nur Zahlen) schon', () => {
    expect(istLagebildOfflineKey(einsatzKeys.registrierliste(1, 8))).toBe(false);
    expect(istLagebildOfflineKey(einsatzKeys.betreuungKostformen(1))).toBe(true);
  });

  // `new QueryClient()`: siehe `einsatzKeys.schadenAnhaenge`.
  it('betreuung und person treffen die Registrierliste des Einsatzes, keine fremde', async () => {
    for (const ereignis of ['betreuung', 'person'] as const) {
      const qc = new QueryClient();
      qc.setQueryData(['einsatz-registrierliste', 1, 8], {});
      qc.setQueryData(['einsatz-registrierliste', 9, 8], {});
      for (const prefix of EINSATZ_STREAM_EVENTS[ereignis]) {
        await qc.invalidateQueries({ queryKey: [prefix, 1] });
      }
      expect(qc.getQueryState(['einsatz-registrierliste', 1, 8])?.isInvalidated, ereignis).toBe(
        true,
      );
      expect(qc.getQueryState(['einsatz-registrierliste', 9, 8])?.isInvalidated).toBe(false);
    }
  });
});

/**
 * Kennungen zum Koppeln der Ortung (LLH-2091): ein Abruf beim Öffnen des Dialogs, nicht live und
 * nicht im Lagebild ohne Netz (Kennungen fremder Geräte gehören nicht auf die Platte).
 */
describe('einsatzKeys.ortungKandidaten (LLH-2091)', () => {
  it('baut den Key als [prefix, einsatzId, efId] mit handgeschriebenem Prefix', () => {
    expect(einsatzKeys.ortungKandidaten(7, 10)).toEqual(['einsatz-ortung-kandidaten', 7, 10]);
  });

  it('ist nicht live und nicht offline: NICHT_LIVE_KEYS führt ihn, das Lagebild nimmt ihn nicht', () => {
    expect(NICHT_LIVE_KEYS as readonly string[]).toContain('einsatz-ortung-kandidaten');
    for (const prefixe of Object.values(EINSATZ_STREAM_EVENTS)) {
      expect(prefixe as readonly string[]).not.toContain('einsatz-ortung-kandidaten');
    }
    expect(istLagebildOfflineKey(einsatzKeys.ortungKandidaten(7, 10))).toBe(false);
  });
});

describe('istFesteEtbAnsicht — Ordnung (LLH-2289)', () => {
  it('die Zeit-Ordnung ist eine feste Ansicht und bleibt offline vorgehalten', () => {
    expect(istFesteEtbAnsicht(['etb', 1, { ordnung: 'zeit', limit: 50 }])).toBe(true);
    expect(istFesteEtbAnsicht(['etb', 1, { ordnung: 'zeit', q: 'x' }])).toBe(false);
  });
});
