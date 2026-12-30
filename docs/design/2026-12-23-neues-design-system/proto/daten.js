// Übungslage „Starkregen Musterstadt“ aus den Demo-Daten der App, Mittwoch 23.12., 1858. Alle Namen erfunden.
const EINHEITEN = [
  { id: 'log', z: 'log', name: 'Logistiktrupp', ea: 'Ohne Abschnitt', st: '0/1/0//1', stand: 'Auf Anfahrt', auftrag: 'Stromerzeuger 8 kVA zur UHS Turnhalle verlegen und anschließen', fz: ['93-1'], kr: 'Exempel M.', rm: 1718 },
  { id: 'san', z: 'san', name: 'Sanitätszug Musterstadt', ea: 'Sanitätsdienst', st: '1/0/5//6', stand: 'Am Einsatzort', auftrag: 'Erkundung Kirchberg: Hangbereich oberhalb der Kirchstraße beobachten', fz: ['11-1'], kr: 'Mustermann M., Platzhalter N.', rm: 1813 },
  { id: 'rett', z: 'rett', name: 'Rettungsstaffel', ea: 'Sanitätsdienst', ober: 'san', st: '0/0/4//4', stand: 'Am Einsatzort', fz: ['83-1', '83-2'], kr: 'Probe A., Probe P., Vorlage S., Vorlage F.', rm: 1828 },
  { id: 'sg2', z: 'sangr', name: 'Sanitätsgruppe 2', ea: 'Sanitätsdienst', st: '0/0/0//0', stand: 'Ohne Status', fz: [], kr: '', rm: null, gelb: 'Noch nie gemeldet' },
  { id: 'uhsg', z: 'sangr', name: 'Sanitätsgruppe UHS', ea: 'Sanitätsdienst', st: '0/1/1//2', stand: 'In der UHS Turnhalle', fz: ['64-1', '85-1', '85-2'], kr: '', rm: 1848 },
  { id: 'betr', z: 'betr', name: 'Betreuungsgruppe', ea: 'Betreuung', st: '0/1/0//1', stand: 'Am Einsatzort', fz: ['19-1'], kr: 'Beispiel J.', rm: 1838 },
  { id: 'erk', z: 'erk', name: 'Erkundungstrupp Mühlbach', ea: 'Logistik', st: '0/0/2//2', stand: 'Am Einsatzort', fz: [], kr: 'Muster L., Exempel T.', rm: 1818 },
  { id: 'rh', z: 'rh', name: 'Rettungshunde\u00adgruppe', ea: 'Personensuche', st: '0/1/6//7', stand: 'Suche läuft', auftrag: 'Flächensuche am Ostufer des Mühlbachs', fz: [], kr: '', rm: 1845 },
  { id: 'rh1', z: 'rht', name: 'RH-Trupp Fläche\u00a01', ea: 'Personensuche', ober: 'rh', st: '0/0/2//2', stand: 'Suche Ostufer', fz: [], kr: '', rm: null, rot: 'Rückmeldung überfällig' },
  { id: 'rh2', z: 'rht', name: 'RH-Trupp Fläche\u00a02', ea: 'Personensuche', ober: 'rh', st: '0/0/2//2', stand: 'Ruhezeit', fz: [], kr: '', rm: 1813 },
  { id: 'rhm', z: 'rht', name: 'RH-Trupp Mantrailing', ea: 'Personensuche', ober: 'rh', st: '0/0/2//2', stand: 'An der Fußgängerbrücke', fz: [], kr: '', rm: 1825 },
];
const FZ = { '93-1': ['LKW Logistik', 3], '11-1': ['ELW 1', 4], '83-1': ['RTW', 4], '83-2': ['RTW', 7], '64-1': ['GW-San', 4], '85-1': ['KTW', 2], '85-2': ['KTW', 6], '19-1': ['MTW', 4] };
const FMS = { 1: 'Frei auf Funk', 2: 'Frei auf Wache', 3: 'Auf Anfahrt', 4: 'Am Einsatzort', 5: 'Sprechwunsch', 6: 'Nicht einsatzbereit', 7: 'Patient aufgenommen', 8: 'Am Transportziel' };
const ABSCHNITTE = ['Sanitätsdienst', 'Personensuche', 'Betreuung', 'Logistik', 'Ohne Abschnitt'];
/* platz: Nummer des Platzes in der UHS, null = wartet dort. In der UHS Turnhalle warten acht, alle fünf Plätze sind frei. */
const PERSONEN = [
  ['R-012', 'Unbekannt, Emil', '~30', 0, '', null, 1856], ['R-011', 'Exempel, Luise', 'w ~27', 3, 'Verstauchung Sprunggelenk', null, 1852],
  ['R-010', 'Beispiel, Moritz', 'm ~9', 2, 'Platzwunde am Kopf, ansprechbar', 'UHS Turnhalle', 1831], ['R-009', 'Muster, Ida', 'w ~41', 1, 'Bewusstlos, Verdacht auf Schädel-Hirn-Trauma', 'UHS Turnhalle', 1816],
  ['R-008', 'Vorlage, Bernd', 'm ~52', 3, 'Prellungen', null, 1745], ['R-007', 'Platzhalter, Paula', 'w ~88', 4, 'Schwerste Unterkühlung', 'UHS Turnhalle', 1726],
  ['R-006', 'Probe, Frieda', 'w ~34', 3, 'Unterkühlt', 'UHS Turnhalle', 1714], ['R-005', 'Exempel, Karl', 'm ~80', 2, 'Sturz auf der Treppe, Verdacht auf Hüftfraktur', 'UHS Turnhalle', 1656],
  ['R-004', 'Normalverbraucher, Otto', 'm ~45', 3, 'Leichte Schürfwunden', null, 1641], ['R-003', 'Musterfrau, Gisela', 'w ~58', 3, 'Schnittwunde am Bein', 'UHS Turnhalle', 1632],
  ['R-002', 'Beispielmann, Hans', 'm ~71', 2, 'Atemnot nach Kälteexposition', 'UHS Turnhalle', 1621], ['R-001', 'Mustermann, Erika', 'w ~64', 3, 'Unterkühlt, Prellung am Unterarm', 'UHS Turnhalle', 1614],
].map(([id, name, wer, sk, befund, ort, zeit]) => ({ id, name, wer, sk, befund, ort, zeit, platz: null }));
const PLAETZE = 5;
const inUhs = () => PERSONEN.filter((p) => p.ort === 'UHS Turnhalle');
const wartend = () => inUhs().filter((p) => !p.platz).sort((a, b) => (a.sk || 9) - (b.sk || 9) || a.zeit - b.zeit);
const frei = () => PLAETZE - inUhs().filter((p) => p.platz).length;
/* ETB: wer = 'Von an An' */
const ETB = [
  [1706, 166, 'Meldung', 'Rettungsstaffel an Einsatzleitung', 'Schwer verletzte Person aus dem Keller Mühlbachweg 34 geborgen, Transport in die UHS Turnhalle.', 'Sofortmeldung'],
  [1804, 181, 'Meldung', 'Einsatzleitung an Leitstelle Musterstadt', 'Nachforderung: 2 RTW', 'Nachforderung'], [1808, 182, 'Anordnung', 'Einsatzleitung an Sanitätszug Musterstadt', 'Erkundung Kirchberg: Hangbereich oberhalb der Kirchstraße beobachten und Veränderungen sofort melden.', 'Auftrag 5'],
  [1813, 183, 'Meldung', 'RH-Trupp Fläche 2 an Einsatzleitung', 'Westufer bis zum Wehr abgesucht, ohne Befund. Hund in Ruhezeit.', ''], [1818, 184, 'Meldung', 'Erkundungstrupp Mühlbach an Einsatzleitung', 'Logistik EA 3 übernommen, Stromerzeuger an der UHS Turnhalle läuft.', ''],
  [1823, 185, 'Meldung', 'Betreuungsgruppe an Einsatzleitung', 'Gesamtschule: 71 untergebracht, vorher 38, Kapazität 150.', ''], [1825, 186, 'Meldung', 'RH-Trupp Mantrailing an Einsatzleitung', 'Spur vom Wohnhaus bis zum Mühlbachufer verfolgt, sie endet an der Fußgängerbrücke.', ''],
  [1828, 187, 'Meldung', 'Rettungsstaffel an Einsatzleitung', 'RTW Musterstadt 83-2 mit Patientin auf dem Weg ins Krankenhaus, RTW 83-1 am Marktplatz.', ''], [1833, 188, 'Entscheidung', 'Einsatzleitung', 'Weitere Sanitätsgruppe über die Leitstelle nachgefordert. Die Betreuung richtet zusätzliche Plätze in der Gesamtschule ein.', ''],
  [1836, 189, 'Anordnung', 'Einsatzleitung an RH-Trupp Fläche 1', 'Flächensuche am Ostufer des Mühlbachs zwischen Fußgängerbrücke und Wehr, Befund sofort melden.', 'Auftrag 6'], [1838, 190, 'Meldung', 'Betreuungsgruppe an Einsatzleitung', 'Gesamtschule: 71 Personen in Betreuung, Verpflegung für den Abend angefordert.', ''],
  [1845, 191, 'Meldung', 'Rettungshundegruppe an Einsatzleitung', 'Fläche 1 sucht am Ostufer, Fläche 2 in Ruhezeit, Mantrailing an der Fußgängerbrücke.', ''], [1848, 192, 'Meldung', 'Sanitätsgruppe UHS an Einsatzleitung', 'UHS Turnhalle: acht Personen aufgenommen, zwei zum Transport bereit.', ''],
  [1853, 193, 'Lage', 'Einsatzleitung', 'Regen lässt nach, Pegel Mühlbach stagniert. Nächste Lagebesprechung ist angesetzt.', ''],
].map(([zeit, nr, art, wer, was, folge]) => ({ zeit, nr, art, wer, was, folge }));
const TICKS = [1532, 1538, 1549, 1552, 1553, 1601, 1614, 1617, 1621, 1623, 1632, 1636, 1640, 1641, 1642, 1656, 1658, 1704, 1706, 1707, 1709, 1714, 1717, 1726, 1728, 1733, 1735, 1745, 1748, 1757, 1758, 1803];
/* Marken der Zeitlinie: [zeit, Wort, art ''|'rot'|'fern', Seite] */
const MARKEN = [[1706, 'Sofortmeldung', '', 'meldungen'], [1833, 'Entscheidung', 'fern', 'etb'], [1918, 'Lagebesprechung', '', 'lagebesprechung'], [1945, 'Betreuungsgruppe trifft ein', 'fern', 'bereitstellung'], [2028, 'Ablösung Rettungsstaffel', 'fern', 'abloesung']];
/* Dinge, die als Wort im Satz stehen und in ihre Akte führen */
const DINGE = {
  einheit: (id) => ({ ...EINHEITEN.find((x) => x.id === id), seite: 'kraefte' }),
  person: (id) => ({ name: id, seite: 'betroffene' }),
};
const e = (id) => EINHEITEN.find((x) => x.id === id);
const p = (id) => PERSONEN.find((x) => x.id === id);

/* Zahlen, die mehrere Ansichten zeigen. Geändert wird nur hier, dann stimmen Überblick, Lagebild, Karte, Berichte und Druck überein. */
const HAUS = {
  schule: { id: 'schule', name: 'Gesamtschule', ort: 'Schulstraße 4, Mensa und vier Klassenräume', n: 71, max: 150, zeit: 1838, wie: 'gemeldet', betten: 60, auf: 1605, kurve: [[1605, 0], [1636, 12], [1704, 24], [1746, 38], [1823, 71], [1838, 71]], verlauf: [[1838, '71, Meldung der Betreuungsgruppe'], [1823, '71, vorher 38'], [1746, '38, vorher 24'], [1605, 'In Betrieb genommen']], leitung: 'J. Beispiel, Betreuungsgruppe' },
  nord: { id: 'nord', name: 'Sporthalle Nord', ort: 'Nordring 4, eine Halle', n: 14, max: 80, zeit: 1856, wie: 'gezählt am Meldekopf', betten: 0, auf: 1840, gemeldet: 14, kurve: [[1840, 0], [1848, 6], [1856, 14]], verlauf: [[1856, '14 Personen eingetroffen'], [1840, 'In Betrieb genommen, Meldekopf besetzt']], leitung: 'Hausmeister der Stadt, bis 1945' },
};
const EV = { raus: 96, plan: 120, wie: 'geschätzt', zeit: 1753, st: 1, bekannt: 6 };
/** Alle Kräfte im Einsatz: staerke() = '1/4/14//19', kraefteZahl() = 19 */
const staerke = () => { const q = EINHEITEN.filter((u) => !u.ober).map((u) => u.st.split('//')[0].split('/').map(Number)), s = [0, 1, 2].map((i) => q.reduce((n, x) => n + x[i], 0)); return `${s.join('/')}//${s[0] + s[1] + s[2]}`; };
const kraefteZahl = () => +staerke().split('//')[1];
/** Alarme, die eine Ansicht selbst auslöst: [{id,satz,ziel}] */
const ALARME = [];
/** Ist die zugesagte Betreuungsgruppe Kreis noch unterwegs? Setzt a-fahrzeuge.js */
const KOMMT = { betr: () => true };
