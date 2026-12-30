import { describe, expect, it } from 'vitest';
import { GLOBAL_KEYS, globalKeys } from './queryKeys';

/**
 * BYTE-PIN: jeder Accessor der `globalKeys`-Factory liefert BYTE-IDENTISCH sein Literal. Ein
 * geänderter Query-Key bricht nichts, er trifft still ein anderes Cache-Fach. Deshalb wird gegen
 * HANDGESCHRIEBENE Literale geprüft, nie gegen `GLOBAL_KEYS.x`.
 */

describe('globalKeys: Byte-Pin gegen die ersetzten Literale (LFH-307)', () => {
  it('Mandant/Organisation', () => {
    expect(globalKeys.einsaetze()).toEqual(['einsaetze']);
    expect(globalKeys.benutzer()).toEqual(['benutzer']);
    expect(globalKeys.organisation()).toEqual(['organisation']);
    expect(globalKeys.orgEinstellungen()).toEqual(['org-einstellungen']);
    expect(globalKeys.orgModulEinstellungen()).toEqual(['org-modul-einstellungen']);
    expect(globalKeys.authProvider()).toEqual(['auth-provider']);
    // Verwaltung, Menü und Einsatzliste lesen denselben Status; ein still umbenanntes Fach ließe
    // sie nach dem Import auf dem alten Stand stehen.
    expect(globalKeys.demoDaten()).toEqual(['demo-daten']);
    // Übersicht, Akte und Archiv-ETB hängen unter EINEM Prefix, damit Wiederherstellen und
    // Friständerung sie mit einem Invalidate treffen.
    expect(globalKeys.aufbewahrung()).toEqual(['aufbewahrung']);
    expect(globalKeys.aufbewahrungAkte(7)).toEqual(['aufbewahrung', 'akte', 7]);
    expect(globalKeys.aufbewahrungEtb(7, undefined)).toEqual(['aufbewahrung', 'etb', 7, 'alle']);
    expect(globalKeys.aufbewahrungEtb(7, 'system')).toEqual(['aufbewahrung', 'etb', 7, 'system']);
    // Löschersuchen (LFH-751) unter demselben Prefix: Antrag und Rücknahme treffen Liste, Akte und
    // Übersicht mit einem Invalidate.
    expect(globalKeys.aufbewahrungAntraege(7)).toEqual(['aufbewahrung', 'antraege', 7]);
    // Zugangsprotokoll (LFH-1097): beide Spuren unter EINEM Prefix, der Filter als drittes Glied.
    expect(globalKeys.zugangsprotokoll()).toEqual(['zugangsprotokoll']);
    expect(globalKeys.planungen()).toEqual(['planungen']);
    expect(globalKeys.planung(7)).toEqual(['planungen', 7]);
    // Druck einer Planung (LLH-1593) außerhalb von `planungen`: das Ereignis `planung` zieht ihn
    // nicht per Präfix mit.
    expect(globalKeys.planungDruck(7)).toEqual(['planung-druck', 7]);
    // Skizzen an der Karte ohne Einsatz (LLH-2583): Liste, Skizze und Zeichnungen unter `skizzen`,
    // der ungespeicherte Entwurf getrennt davon (nie per Präfix mit invalidiert).
    expect(globalKeys.skizzen()).toEqual(['skizzen']);
    expect(globalKeys.skizze(7)).toEqual(['skizzen', 7]);
    expect(globalKeys.skizzeZonen(7)).toEqual(['skizzen', 7, 'zonen']);
    expect(globalKeys.skizzeZeichen(7)).toEqual(['skizzen', 7, 'zeichen']);
    expect(globalKeys.skizzeEntwurf()).toEqual(['skizze-entwurf']);
    // Anbindungen für Fremdsysteme (LLH-1652), Verwaltung → Einstellungen.
    expect(globalKeys.anbindungen()).toEqual(['anbindungen']);
    // Verlauf der Zustellversuche eines Webhooks (LLH-1656), je Anbindung.
    expect(globalKeys.anbindungWebhookVersuche('z1')).toEqual(['anbindung-webhook-versuche', 'z1']);
    // Einwurf-Zugänge für Absender ohne Signatur (LLH-1654), auf derselben Seite.
    expect(globalKeys.einwurfZugaenge()).toEqual(['einwurf-zugaenge']);
    // Einsatzvorschläge aus Alarmmeldungen (LLH-1192): Liste und ein Vorschlag.
    expect(globalKeys.einsatzvorschlaege()).toEqual(['einsatzvorschlaege']);
    expect(globalKeys.einsatzvorschlag(7)).toEqual(['einsatzvorschlaege', 7]);
    // Code der Seite `/eingang` für Externe (LLH-2292), ohne Sitzung.
    expect(globalKeys.dokumentEingangCode()).toEqual(['dokument-eingang-code']);
    // Helfergeräte der Org und Stand des Org-QR (LLH-2393).
    expect(globalKeys.helferGeraete()).toEqual(['helfer-geraete']);
    expect(globalKeys.helferGeraeteOrgQr()).toEqual(['helfer-geraete-org-qr']);
    // Gruppen der Helfergeräte (LLH-2567).
    expect(globalKeys.helferGruppen()).toEqual(['helfer-gruppen']);
    // Drehbücher des Trainingsmodus (LLH-2716): Liste und ein Drehbuch.
    expect(globalKeys.drehbuecher()).toEqual(['drehbuecher']);
    expect(globalKeys.drehbuch(5)).toEqual(['drehbuecher', 5]);
    // Adapter, die der Hub selbst abruft (LLH-2018), und der Verlauf ihrer Abrufe je Adapter.
    expect(globalKeys.adapter()).toEqual(['adapter']);
    expect(globalKeys.adapterVersuche('a1')).toEqual(['adapter-versuche', 'a1']);
    // Offene Schnappschüsse des Stammdaten-Abrufs (LLH-1194).
    expect(globalKeys.stammdatenSchnappschuesse()).toEqual(['stammdaten-schnappschuesse']);
    // Seite des Lagebilds für Externe (LLH-1496), ohne den Schlüssel im Key.
    expect(globalKeys.lagebildExtern()).toEqual(['lagebild-extern']);
    expect(globalKeys.instanzkopplung()).toEqual(['instanzkopplung']);
    // Archiv-Schlüssel der Org (LLH-1494), Verwaltung → Einstellungen.
    expect(globalKeys.orgArchivSchluessel()).toEqual(['org-archiv-schluessel']);
    expect(globalKeys.archivEinspielen()).toEqual(['archiv-einspielen']);
    expect(globalKeys.instanzkopplungLetzteSchluessel()).toEqual([
      'instanzkopplung',
      'letzte-schluessel',
    ]);
    expect(globalKeys.stammdatenHerkunft()).toEqual(['stammdaten-herkunft']);
    expect(globalKeys.zugangsprotokollSeiten('anmeldungen', { konto: 'root' })).toEqual([
      'zugangsprotokoll',
      'anmeldungen',
      { konto: 'root' },
    ]);
    // Der Stand liegt serverseitig unter einem festen Schlüssel; ein anderer Query-Key träfe ein
    // leeres Cache-Fach.
    expect(globalKeys.benutzerEinstellungenVon(7)).toEqual(['benutzer-einstellungen', 7]);
    // Ohne Sitzung ist das Fach adressierbar, aber leer; die Abfrage ist dann abgeschaltet.
    expect(globalKeys.benutzerEinstellungenVon(null)).toEqual(['benutzer-einstellungen', null]);
    expect(globalKeys.versionsstand()).toEqual(['versionsstand']);
    expect(globalKeys.abgelehnteAntraegeVon(7)).toEqual(['abgelehnte-antraege', 7]);
    expect(globalKeys.abgelehnteAntraegeVon(null)).toEqual(['abgelehnte-antraege', null]);
    // ZWEI Benutzer, ZWEI Fächer: ein prozessweiter QueryClient überlebt den Schichtwechsel ohne
    // Neuladen.
    expect(globalKeys.benutzerEinstellungenVon(1)).not.toEqual(
      globalKeys.benutzerEinstellungenVon(2),
    );
    // Sitzungen (LFH-1092): eigene und fremde unter EINEM Prefix, damit ein Beenden beide trifft.
    expect(globalKeys.sitzungen()).toEqual(['sitzungen']);
    expect(globalKeys.sitzungenEigene()).toEqual(['sitzungen', 'eigene']);
    expect(globalKeys.sitzungenVon(7)).toEqual(['sitzungen', 'benutzer', 7]);
    // Passkeys (LLH-2174): eigene und fremde unter EINEM Prefix, dazu der Stand der Bestätigung.
    expect(globalKeys.passkeys()).toEqual(['passkeys']);
    expect(globalKeys.passkeysEigene()).toEqual(['passkeys', 'eigene']);
    expect(globalKeys.passkeysVon(7)).toEqual(['passkeys', 'benutzer', 7]);
    expect(globalKeys.bestaetigung()).toEqual(['bestaetigung']);
  });

  it('Stammdaten-Kataloge ohne Filter', () => {
    expect(globalKeys.qualifikationen()).toEqual(['qualifikationen']);
    expect(globalKeys.personalStatus()).toEqual(['personal-status']);
    expect(globalKeys.personalVorschlaege()).toEqual(['personal-vorschlaege']);
    expect(globalKeys.fahrzeugStatus()).toEqual(['fahrzeug-status']);
    expect(globalKeys.fahrzeugVorschlaege()).toEqual(['fahrzeug-vorschlaege']);
    expect(globalKeys.materialKategorien()).toEqual(['material-kategorien']);
    expect(globalKeys.einheitTypen()).toEqual(['einheit-typen']);
    expect(globalKeys.etbBausteine()).toEqual(['etb-bausteine']);
    expect(globalKeys.stichwortVorschlaege()).toEqual(['stichwort-vorschlaege']);
    expect(globalKeys.einsatzVorlagen()).toEqual(['einsatz-vorlagen']);
    expect(globalKeys.bereitschaft()).toEqual(['bereitschaft']);
    expect(globalKeys.fuehrungsfunktionen()).toEqual(['fuehrungsfunktionen']);
    expect(globalKeys.einsatzrollen()).toEqual(['einsatzrollen']);
    expect(globalKeys.einsatzrollenKatalog()).toEqual(['einsatzrollen', 'katalog']);
  });

  it('Dienstfilter-Listen: barer Prefix UND beide Filter-Fächer', () => {
    expect(globalKeys.personal()).toEqual(['personal']);
    expect(globalKeys.personalListe('alle')).toEqual(['personal', 'alle']);
    expect(globalKeys.personalListe('im-dienst')).toEqual(['personal', 'im-dienst']);
    expect(globalKeys.fahrzeuge()).toEqual(['fahrzeuge']);
    expect(globalKeys.fahrzeugeListe('alle')).toEqual(['fahrzeuge', 'alle']);
    expect(globalKeys.fahrzeugeListe('im-dienst')).toEqual(['fahrzeuge', 'im-dienst']);
    expect(globalKeys.material()).toEqual(['material']);
    expect(globalKeys.materialListe('alle')).toEqual(['material', 'alle']);
    expect(globalKeys.materialListe('im-dienst')).toEqual(['material', 'im-dienst']);
    expect(globalKeys.sprechgruppen()).toEqual(['sprechgruppen']);
    expect(globalKeys.sprechgruppenAlle()).toEqual(['sprechgruppen', 'alle']);
    expect(globalKeys.sprechgruppenAuchLokal()).toEqual(['sprechgruppen', 'auch-lokal']);
    expect(globalKeys.externeStellen()).toEqual(['externe-stellen']);
    expect(globalKeys.externeStellenListe('aktiv')).toEqual(['externe-stellen', 'aktiv']);
    expect(globalKeys.externeStellenListe('alle')).toEqual(['externe-stellen', 'alle']);
    expect(globalKeys.externeStelleKanaele(4)).toEqual(['externe-stellen', 'kanaele', 4]);
    expect(globalKeys.externeStellenKanaeleSammlung('email')).toEqual([
      'externe-stellen',
      'kanaele-sammlung',
      'email',
    ]);
    // Einheiten-Vorlagen (LLH-1042): der Prefix invalidiert beide Fächer.
    expect(globalKeys.einheitVorlagen()).toEqual(['einheit-vorlagen']);
    expect(globalKeys.einheitVorlagenListe('aktiv')).toEqual(['einheit-vorlagen', 'aktiv']);
    expect(globalKeys.einheitVorlagenListe('alle')).toEqual(['einheit-vorlagen', 'alle']);
    // Schichtmodelle (LLH-1122).
    expect(globalKeys.schichtmodelle()).toEqual(['schichtmodelle']);
    expect(globalKeys.unterkunftRichtwerte()).toEqual(['unterkunft-richtwerte']);
    // Verpflegungsplan (LLH-1058): Verwaltung liest alle, der Tag aus der Vorlage die aktiven.
    expect(globalKeys.verpflegungVorlagen()).toEqual(['verpflegung-vorlagen']);
    expect(globalKeys.verpflegungVorlagenListe('aktiv')).toEqual(['verpflegung-vorlagen', 'aktiv']);
    expect(globalKeys.verpflegungVorlagenListe('alle')).toEqual(['verpflegung-vorlagen', 'alle']);
  });

  it('PZC-Listen (LLH-2549)', () => {
    expect(globalKeys.pzcListen()).toEqual(['pzc-listen']);
  });

  it('Betrieb: Datenträgerprüfung (LFH-1100)', () => {
    expect(globalKeys.datentraeger()).toEqual(['datentraeger']);
  });

  it('Karte: barer Prefix und alle acht Bereiche', () => {
    expect(globalKeys.adminKarte()).toEqual(['admin-karte']);
    expect(globalKeys.karteConfig()).toEqual(['karte-config']);
    // Ortssuche ohne Einsatz (LFH-1175); nicht `ort-suche`, das ist der Einsatz-Prefix der Lagekarte.
    expect(globalKeys.orgOrtSuche('Hauptstraße 12')).toEqual(['org-ort-suche', 'Hauptstraße 12']);
    expect(globalKeys.orgOrtVorschau(52.52, 13.405)).toEqual(['org-ort-vorschau', 52.52, 13.405]);
    for (const b of [
      'katalog',
      'bau-status',
      'offline-karten',
      'baubare-regionen',
      'offline-katalog',
      'offline-vorhandene',
      'online-quellen',
      // LFH-993: Status der automatischen Aktualisierung.
      'aktualisierung',
    ] as const) {
      expect(globalKeys.adminKarteBereich(b)).toEqual(['admin-karte', b]);
    }
  });

  it('Fachebenen: einfache Quellen + kritis und energie mit BBox', () => {
    expect(globalKeys.fachebene('nina')).toEqual(['fachebene', 'nina']);
    expect(globalKeys.fachebene('dwd')).toEqual(['fachebene', 'dwd']);
    expect(globalKeys.fachebene('pegelonline')).toEqual(['fachebene', 'pegelonline']);
    expect(globalKeys.fachebene('hochwasser')).toEqual(['fachebene', 'hochwasser']);
    expect(globalKeys.fachebene('odl')).toEqual(['fachebene', 'odl']);
    // `null` MUSS im Key erhalten bleiben: auf `undefined` normalisiert entstünde ein zweites
    // Cache-Fach, und der `enabled`-Guard lüde gegen einen anderen Key als die Invalidierung.
    expect(globalKeys.fachebeneKritis(null)).toEqual(['fachebene', 'kritis', null]);
    expect(globalKeys.fachebeneKritis('1,2,3,4')).toEqual(['fachebene', 'kritis', '1,2,3,4']);
    // Dieselbe Form wie KRITIS, eigenes Fach je Quelle, kein neuer Prefix.
    expect(globalKeys.fachebeneEnergie(null)).toEqual(['fachebene', 'energie', null]);
    expect(globalKeys.fachebeneEnergie('1,2,3,4')).toEqual(['fachebene', 'energie', '1,2,3,4']);
    // Der bbox-lose Accessor ist für bbox-Quellen gesperrt, sonst entstünden zwei Fächer für
    // denselben Zustand. Die Sperre ist ein Typ, der Test hält sie über `tsc` fest.
    // @ts-expect-error — 'energie' ist aus `fachebene` ausgenommen (nur `fachebeneEnergie`)
    expect(globalKeys.fachebene('energie')).toEqual(['fachebene', 'energie']); // Copernicus-Bilder (LLH-2021): je Ausschnitt und Archiv-Schalter ein Fach, wie die Vektorebene.
    expect(globalKeys.fachebeneCopernicusBilder('1,2,3,4', true)).toEqual([
      'fachebene',
      'copernicus_bilder',
      '1,2,3,4',
      true,
    ]);
    expect(globalKeys.fachebeneCopernicusBilder(null, false)).not.toEqual(
      globalKeys.fachebeneCopernicus(null, false),
    );
    // @ts-expect-error — 'copernicus_bilder' ist aus `fachebene` ausgenommen
    expect(globalKeys.fachebene('copernicus_bilder')).toEqual(['fachebene', 'copernicus_bilder']);
  });

  it('LEERLAUF-SCHUTZ: die Registry hat die gemessenen 69 Prefixe und keine Dubletten', () => {
    const werte = Object.values(GLOBAL_KEYS);
    expect(werte).toHaveLength(69);
    expect(new Set(werte).size, 'zwei Properties tragen denselben Wire-String').toBe(69);
  });

  it('kollidiert nicht mit den einsatz-scoped Prefixen', async () => {
    // Die gleichnamigen Properties beider Registries sind im Wert-Raum getrennt
    // (`einsatz-personal` vs. `personal`); die Trennung liegt im WERT, nicht bloß in Konvention.
    const { EINSATZ_KEYS } = await import('./queryKeys');
    const doppelt = Object.values(GLOBAL_KEYS).filter((g) =>
      (Object.values(EINSATZ_KEYS) as string[]).includes(g),
    );
    expect(doppelt).toEqual([]);
  });
});
