# Abdeckung: Ansichten, Dialoge und Regeln

Entwurf vom 23.12.2026. Kein Produktcode. Diese Datei sagt, wo jede heutige Ansicht, jeder Dialog und jede Regel im neuen Entwurf steht, und was gefehlt hat.

## Kern

- **Jede Route hat einen Entwurf.** 126 Routen aus `frontend/src/App.tsx`, 34 Module aus `einsatz/modulRegistry.ts` und 29 Seiten aus `admin/adminNav.tsx` sind zugeordnet, keine blieb übrig.
- **Jedes Fenster hat ein Urteil.** 203 Stellen in 146 Dateien öffnen selbst ein Fenster, eine Schublade, eine Rückfrage oder eine Schwebefläche. Jede steht mit Fundstelle in `ansichten/16-dialoge.md`.
- **Jeder Abschnitt der 18 `AGENTS.md` unter `frontend/` ist beurteilt.** Vor diesem Abgleich fehlten zwei Stellen: das Ende von `frontend/AGENTS.md` und ganz `frontend/e2e/AGENTS.md`.
- **Acht Lücken waren offen und sind jetzt mit einem kurzen Entwurf geschlossen** (Abschnitt 8). Die größten: der Helfer-Alarm bei den Kräften und die eigenen Seiten der App-Hüllen.
- **Was bleibt, sind keine fehlenden Seiten, sondern Bilder, Widersprüche und Belege** (Abschnitt 8).

## Wie geprüft wurde

Ein Skript hat die Quellen gelesen, nicht das Auge. Es liegt nicht im Repo.

1. **Routen, Module, Verwaltung:** Der Syntaxbaum von `App.tsx`, `modulRegistry.ts` und `adminNav.tsx` liefert die Liste. Zu jedem Eintrag gehört ein Abschnitt; das Skript bricht ab, wenn ein Eintrag fehlt, zu viel ist oder die Überschrift nicht existiert.
2. **Form:** Das Skript sucht die genannte Form am Anfang des Abschnitts. Bei 185 von 190 Einträgen stimmt sie oder es ist Rahmen oder Zustand; 5 nennen eine Spielart (Zählfläche, Tagesband, Kontakte als zweite Hälfte der Einheit).
3. **Dialoge:** Das Skript findet jede Stelle mit `Modal`, `Drawer`, `Popconfirm`, `modal.confirm` oder `Popover` und verlangt in `16-dialoge.md` eine Fundstelle derselben Datei, höchstens zwölf Zeilen entfernt.
4. **Regeln:** Jede `AGENTS.md` zerfällt in Blöcke (Absatz, Listenpunkt, Tabellenzeile). Für jeden Block sucht das Skript eine Zeilenangabe in `regeln/`.

Das belegt, dass alles **vorkommt**. Ob ein Urteil richtig ist, belegt es nicht. Die Zuordnung Route zu Abschnitt ist von Hand gesetzt und nur auf Überschrift und Form geprüft.

**Lesart.** „01 §2“ meint Abschnitt 2 in `ansichten/01-….md`. „Bild“ sagt, ob der Rundgang ein Bild der heutigen Seite hat (Führungswagen und Handy). „Rahmen“ und „Zustand“ sind keine Seitenformen, siehe `15-rahmen.md`. Urteile: *umgebaut* = gleiche Aufgabe, neue Gestalt; *zusammengelegt* = keine eigene Seite mehr, Adresse führt hin; *angeglichen* = Aufbau bleibt, Gesicht wechselt.

## 1. Routen außerhalb der Tabellen 2 bis 4

| Route | `App.tsx` | Datei und Abschnitt | Form | Urteil | Bild |
| --- | --- | --- | --- | --- | --- |
| `/login` | 347 | [15 §11](ansichten/15-rahmen.md#11-zugang) | Zugang | umgebaut | keins |
| `/hilfe` | 350 | [15 §9](ansichten/15-rahmen.md#9-hilfe-tastenkürzel-rundgang-willkommen) | Dokument | umgebaut | beide |
| `/hilfe/:kapitel` | 350 | [15 §9](ansichten/15-rahmen.md#9-hilfe-tastenkürzel-rundgang-willkommen) | Dokument | umgebaut | keins |
| `/koppeln` | 361 | [13 §13](ansichten/13-geraete.md#13-zugang-koppeln-kopplung-beendet-helfer-weichen) | Zugang | umgebaut | beide |
| `/kopplung-beendet` | 362 | [13 §13](ansichten/13-geraete.md#13-zugang-koppeln-kopplung-beendet-helfer-weichen) | Zugang | umgebaut | beide |
| `/helfer` | 364 | [13 §13](ansichten/13-geraete.md#13-zugang-koppeln-kopplung-beendet-helfer-weichen) | Zugang | umgebaut | beide |
| `/helfer-org` | 366 | [13 §13](ansichten/13-geraete.md#13-zugang-koppeln-kopplung-beendet-helfer-weichen) | Zugang | umgebaut | keins |
| `/extern` | 368 | [11 §4](ansichten/11-lagebild-berichte.md#4-lagebild-für-externe) | Anzeige | umgebaut | beide |
| `/eingang` | 377 | [11 §5](ansichten/11-lagebild-berichte.md#5-dateien-senden-eingang-und-die-qr-anzeige) | Erfassung | umgebaut | beide |
| `/geraet` | 387 | [13 §1](ansichten/13-geraete.md#1-hülle) | Rahmen | umgebaut | keins |
| `/geraet (index)` | 390 | [13 §1](ansichten/13-geraete.md#1-hülle) | Rahmen | leitet zur Startseite des Geräts |  |
| `/geraet/:id` | 391 | [13 §1](ansichten/13-geraete.md#1-hülle) | Rahmen | umgebaut | keins |
| `/geraet/:id (index)` | 393 | [13 §1](ansichten/13-geraete.md#1-hülle) | Rahmen | leitet zur Startseite des Geräts |  |
| `/geraet/:id/monitor` | 394 | [13 §12](ansichten/13-geraete.md#12-lagemonitor), [11 §2](ansichten/11-lagebild-berichte.md#2-anzeige-lagemonitor-und-großbilder) | Anzeige | umgebaut | keins |
| `/geraet/:id/br/:brId` | 396 | [13 §9](ansichten/13-geraete.md#9-bereitstellungsraum) | Tafel | umgebaut | keins |
| `/geraet/:id/meldungen` | 397 | [13 §11](ansichten/13-geraete.md#11-melden-abschnitt-einheit-bereitstellungsraum-verpflegung-uhs-laptop) | Erfassung | Bogen statt Seite, Adresse bleibt | keins |
| `/geraet/:id/material/nachschub` | 399 | [13 §5](ansichten/13-geraete.md#5-material-hilfsstelle-und-bereitstellungsraum) | Erfassung | umgebaut | keins |
| `/geraet/:id/material/:emId/weitergeben` | 401 | [13 §5](ansichten/13-geraete.md#5-material-hilfsstelle-und-bereitstellungsraum) | Erfassung | umgebaut | keins |
| `/geraet/:id/verpflegung` | 402 | [13 §10](ansichten/13-geraete.md#10-verpflegung) | Handlung | umgebaut | keins |
| `/geraet/:id/verpflegung/:zeitfensterId/ausgabe` | 404 | [13 §10](ansichten/13-geraete.md#10-verpflegung), [06 §6](ansichten/06-zeitplaene.md#6-ausgabe-zählfläche) | Erfassung | Zählfläche, umgebaut | keins |
| `/geraet/:id/patienten` | 410 | [13 §2](ansichten/13-geraete.md#2-hilfsstelle-tablet-patienten-und-grundriss-laptop) | Tafel | zusammengelegt zu „Hilfsstelle“ | keins |
| `/geraet/:id/patienten/:personId` | 411 | [13 §4](ansichten/13-geraete.md#4-person-am-gerät) | Akte | umgebaut | keins |
| `/geraet/:id/aufnahme` | 412 | [13 §3](ansichten/13-geraete.md#3-aufnahme-hilfsstelle-und-betreuungsstelle) | Erfassung | Haupttaste statt Reiter | keins |
| `/geraet/:id/uhs/:uhsId` | 413 | [13 §2](ansichten/13-geraete.md#2-hilfsstelle-tablet-patienten-und-grundriss-laptop) | Tafel | zusammengelegt zu „Hilfsstelle“ | keins |
| `/geraet/:id/stelle` | 414 | [13 §2](ansichten/13-geraete.md#2-hilfsstelle-tablet-patienten-und-grundriss-laptop) | Tafel | zusammengelegt zu „Hilfsstelle“ | keins |
| `/geraet/:id/material` | 418 | [13 §5](ansichten/13-geraete.md#5-material-hilfsstelle-und-bereitstellungsraum) | Bestand | umgebaut | keins |
| `/geraet/:id/material (index)` | 419 | [13 §5](ansichten/13-geraete.md#5-material-hilfsstelle-und-bereitstellungsraum) | Bestand | umgebaut | keins |
| `/geraet/:id/material/:emId` | 423 | [13 §5](ansichten/13-geraete.md#5-material-hilfsstelle-und-bereitstellungsraum) | Bestand | umgebaut | keins |
| `/geraet/:id/betroffene` | 427 | [13 §6](ansichten/13-geraete.md#6-betreuungsstelle), [07 §10](ansichten/07-betroffene.md#10-gekoppelte-geräte-patienten-uhs-betroffene-betreuungsstelle) | Bestand | zusammengelegt mit der Stelle | keins |
| `/geraet/:id/betroffene/aufnahme` | 428 | [13 §3](ansichten/13-geraete.md#3-aufnahme-hilfsstelle-und-betreuungsstelle) | Erfassung | Haupttaste statt Reiter | keins |
| `/geraet/:id/betroffene/:personId` | 429 | [13 §4](ansichten/13-geraete.md#4-person-am-gerät) | Akte | umgebaut | keins |
| `/geraet/:id/betreuung` | 430 | [13 §6](ansichten/13-geraete.md#6-betreuungsstelle) | Bestand | zusammengelegt mit den Betroffenen | keins |
| `/geraet/:id/betreuung/registrierliste/druck` | 432 | [17 §3](ansichten/17-druck-und-marke.md#3-listen-betroffene-pass-anmeldung-tiere-schäden-registrierliste) | Dokument | angeglichen | keins |
| `/geraet/:id/abschnitt` | 443 | [13 §7](ansichten/13-geraete.md#7-einsatzabschnitt) | Handlung | zusammengelegt mit den Aufträgen | keins |
| `/geraet/:id/karte` | 444 | [13 §7](ansichten/13-geraete.md#7-einsatzabschnitt), [10 §9](ansichten/10-karte.md#9-kleine-und-fremde-karten) | Karte | ganze Fläche | keins |
| `/geraet/:id/auftraege` | 455 | [13 §7](ansichten/13-geraete.md#7-einsatzabschnitt), [13 §8](ansichten/13-geraete.md#8-einheit-am-handy) | Handlung | zusammengelegt, Adresse bleibt | keins |
| `/geraet/:id/melden` | 456 | [13 §11](ansichten/13-geraete.md#11-melden-abschnitt-einheit-bereitstellungsraum-verpflegung-uhs-laptop) | Erfassung | Bogen statt Seite, Adresse bleibt | keins |
| `/geraet/:id/status` | 460 | [13 §8](ansichten/13-geraete.md#8-einheit-am-handy) | Handlung | zusammengelegt mit den Aufträgen | keins |
| `/geraet/:id/kontakte` | 461 | [13 §8](ansichten/13-geraete.md#8-einheit-am-handy) | Erfassung | umgebaut | keins |
| `/geraet/:id/*` | 463 | [13 §1](ansichten/13-geraete.md#1-hülle) | Rahmen | leitet zur Startseite des Geräts |  |
| `/geraet/*` | 466 | [13 §1](ansichten/13-geraete.md#1-hülle) | Rahmen | leitet zur Startseite des Geräts |  |
| `/app-anmeldung` | 470 | [15 §11](ansichten/15-rahmen.md#11-zugang) | Zugang | umgebaut | keins |
| `/einsaetze` | 476 | [03 §1](ansichten/03-einsatz-und-planung.md#1-einsätze-startseite-einsaetze-mit-geplant) | Bestand | zusammengelegt mit den Planungen | beide |
| `/neuigkeiten` | 477 | [15 §10](ansichten/15-rahmen.md#10-neuigkeiten) | Dokument | umgebaut | beide |
| `/karte` | 478 | [10 §8](ansichten/10-karte.md#8-karte-ohne-einsatz-skizze-planungskarte) | Karte | angeglichen | beide |
| `/karte/skizzen/:skizzeId` | 479 | [10 §8](ansichten/10-karte.md#8-karte-ohne-einsatz-skizze-planungskarte) | Karte | angeglichen | keins |
| `/planungen` | 480 | [03 §1](ansichten/03-einsatz-und-planung.md#1-einsätze-startseite-einsaetze-mit-geplant) | Bestand | Teil „Geplant“ der Einsatzliste | beide |
| `/planungen/:planungId` | 488 | [03 §10](ansichten/03-einsatz-und-planung.md#10-planung) | Plan | umgebaut | keins |
| `/planungen/:planungId/karte` | 496 | [10 §8](ansichten/10-karte.md#8-karte-ohne-einsatz-skizze-planungskarte) | Karte | angeglichen | keins |
| `/planungen/:planungId/druck` | 504 | [17 §6](ansichten/17-druck-und-marke.md#6-schichtplan-und-planung) | Dokument | angeglichen | keins |
| `/benutzer` | 515 | [15 §12](ansichten/15-rahmen.md#12-zustände-lädt-leer-gesperrt-kaputt-nicht-da) | Zustand | Umleitung, sagt den neuen Ort |  |
| `/stammdaten` | 516 | [15 §12](ansichten/15-rahmen.md#12-zustände-lädt-leer-gesperrt-kaputt-nicht-da) | Zustand | Umleitung, sagt den neuen Ort |  |
| `/profil` | 517 | [15 §8](ansichten/15-rahmen.md#8-profil-und-hinweise) | Einrichtung | zusammengelegt zu „Profil und Hinweise“ | beide |
| `/benachrichtigungen` | 518 | [15 §8](ansichten/15-rahmen.md#8-profil-und-hinweise) | Einrichtung | zusammengelegt zu „Profil und Hinweise“ | beide |
| `/admin` | 519 | [14 Neue Ordnung](ansichten/14-verwaltung.md#neue-ordnung) | Rahmen | neu geordnet | keins |
| `/admin (index)` | 522 | [14 Neue Ordnung](ansichten/14-verwaltung.md#neue-ordnung) | Rahmen | Umleitung auf „Stand“ |  |
| `/admin/uebersicht` | 523 | [14 §1](ansichten/14-verwaltung.md#1-stand-übersicht) | Handlung | umgebaut | beide |
| `/admin/{g.key}` | 527 | [14 Neue Ordnung](ansichten/14-verwaltung.md#neue-ordnung) | Rahmen | Umleitung auf die erste Seite der Gruppe |  |
| `/admin/{`${g.key}/${s.key}`}` | 532 | [14 Neue Ordnung](ansichten/14-verwaltung.md#neue-ordnung) | Rahmen | 29 Seiten, einzeln in Tabelle 3 |  |
| `/admin/benutzer` | 536 | [14 §5](ansichten/14-verwaltung.md#5-benutzer) | Bestand | umgebaut | beide |
| `/admin/demo-daten` | 538 | [14 §16](ansichten/14-verwaltung.md#16-üben-demo-daten) | Handlung | umgebaut | beide |
| `/admin/aufbewahrung` | 541 | [14 §14](ansichten/14-verwaltung.md#14-archiv-und-archivakte) | Bestand | umgebaut | beide |
| `/admin/aufbewahrung/:einsatzId` | 542 | [14 §14](ansichten/14-verwaltung.md#14-archiv-und-archivakte) | Akte | umgebaut | keins |
| `/admin/zugangsprotokoll` | 551 | [14 §15](ansichten/14-verwaltung.md#15-zugangsprotokoll) | Strom | umgebaut | beide |
| `/admin/stammdaten/fahrzeuge/:fahrzeugId` | 554 | [14 §2](ansichten/14-verwaltung.md#2-bestand-mit-akte-fahrzeuge-personal-material-externe-stellen) | Akte | Akte neben der Liste | beide |
| `/admin/stammdaten/personal/:personalId` | 555 | [14 §2](ansichten/14-verwaltung.md#2-bestand-mit-akte-fahrzeuge-personal-material-externe-stellen), [14 §2a](ansichten/14-verwaltung.md#2a-einlesen-und-prüfen) | Akte | Akte neben der Liste | beide |
| `/admin/stammdaten/einheiten/:vorlageId` | 556 | [14 §3](ansichten/14-verwaltung.md#3-einheiten-vorlage) | Akte | Akte neben dem Baum | nur Führungswagen |
| `/admin/einstellungen/anbindungen/:zugangId` | 561 | [14 §10](ansichten/14-verwaltung.md#10-verbindungen-zugänge-einwurf-adapter) | Akte | Akte neben der Liste | keins |
| `/admin/einstellungen/anbindungen/adapter/:adapterId` | 563 | [14 §10](ansichten/14-verwaltung.md#10-verbindungen-zugänge-einwurf-adapter), [14 §2a](ansichten/14-verwaltung.md#2a-einlesen-und-prüfen) | Akte | Akte neben der Liste | keins |
| `/einsaetze/:id` | 572 | [15 §1](ansichten/15-rahmen.md#1-kopf), [15 §2](ansichten/15-rahmen.md#2-navigation-31-module-ohne-seitenspalte), [15 §3](ansichten/15-rahmen.md#3-zeitlinie-und-schnellerfassung) | Rahmen | umgebaut | keins |
| `/einsaetze/:id (index)` | 576 | [15 §12](ansichten/15-rahmen.md#12-zustände-lädt-leer-gesperrt-kaputt-nicht-da) | Zustand | Umleitung ins Einstiegsmodul |  |
| `/einsaetze/:id/{m.route}` | 578 | [15 §12](ansichten/15-rahmen.md#12-zustände-lädt-leer-gesperrt-kaputt-nicht-da) | Zustand | 34 Module, einzeln in Tabelle 2; gesperrt und unfertig als Zeile |  |
| `/einsaetze/:id/unfallhilfsstellen/liste` | 594 | [08 §1](ansichten/08-stellen.md#1-hilfsstellen-übersicht) | Tafel | zusammengelegt mit der Übersicht | beide |
| `/einsaetze/:id/unfallhilfsstellen/:uhsId` | 595 | [08 §2](ansichten/08-stellen.md#2-hilfsstelle) | Akte | umgebaut | beide |
| `/einsaetze/:id/bereitstellungsraeume/liste` | 596 | [05 §4](ansichten/05-mittel.md#4-bereitstellungsräume) | Tafel | zusammengelegt mit der Übersicht | beide |
| `/einsaetze/:id/bereitstellungsraeume/:brId` | 597 | [05 §4](ansichten/05-mittel.md#4-bereitstellungsräume) | Akte | umgebaut | beide |
| `/einsaetze/:id/lageberichte/:lbId` | 598 | [11 §3](ansichten/11-lagebild-berichte.md#3-lageberichte-eine-fläche-statt-liste-und-detail) | Dokument | zusammengelegt mit der Liste | beide |
| `/einsaetze/:id/auftraege/befehle/:befehlId` | 599 | [01 §3](ansichten/01-fuehrung-handeln.md#3-einsatzbefehl) | Dokument | umgebaut | beide |
| `/einsaetze/:id/auftraege/:auftragId/druck` | 601 | [17 §5](ansichten/17-druck-und-marke.md#5-einzelauftrag-und-personenblatt) | Dokument | angeglichen | beide |
| `/einsaetze/:id/abloesung/schichtplan/druck` | 610 | [17 §6](ansichten/17-druck-und-marke.md#6-schichtplan-und-planung) | Dokument | angeglichen | beide |
| `/einsaetze/:id/einheiten/:einheitId` | 618 | [04 §4](ansichten/04-kraefte.md#4-akte-der-einheit-bisher-arbeitsplatz-auch-aufgelöst) | Akte | umgebaut | beide |
| `/einsaetze/:id/einheiten/aus-vorlage/:vorlageId` | 620 | [04 §5](ansichten/04-kraefte.md#5-einheit-bilden-dialog-vorlage-untereinheit) | Erfassung | zusammengelegt zu „Einheit bilden“ | keins |
| `/einsaetze/:id/personal/:epId` | 622 | [04 §6](ansichten/04-kraefte.md#6-akte-der-einsatzkraft) | Akte | umgebaut | beide |
| `/einsaetze/:id/personen/aufnahme` | 624 | [07 §4](ansichten/07-betroffene.md#4-person-erfassen-aufnahme) | Erfassung | umgebaut | beide |
| `/einsaetze/:id/etb/druck` | 626 | [02 §6](ansichten/02-etb.md#6-tagebuch-drucken), [17 §2](ansichten/17-druck-und-marke.md#2-das-blatt) | Dokument | umgebaut | beide |
| `/einsaetze/:id/personen/druck` | 635 | [17 §3](ansichten/17-druck-und-marke.md#3-listen-betroffene-pass-anmeldung-tiere-schäden-registrierliste), [07 §9](ansichten/07-betroffene.md#9-ausgeben-pass-csv-drucke-zugriffe) | Dokument | angeglichen | beide |
| `/einsaetze/:id/personen/pass-druck` | 643 | [17 §3](ansichten/17-druck-und-marke.md#3-listen-betroffene-pass-anmeldung-tiere-schäden-registrierliste), [07 §9](ansichten/07-betroffene.md#9-ausgeben-pass-csv-drucke-zugriffe) | Dokument | angeglichen | keins |
| `/einsaetze/:id/personen/anmeldung-druck` | 652 | [17 §3](ansichten/17-druck-und-marke.md#3-listen-betroffene-pass-anmeldung-tiere-schäden-registrierliste), [07 §9](ansichten/07-betroffene.md#9-ausgeben-pass-csv-drucke-zugriffe) | Dokument | angeglichen | keins |
| `/einsaetze/:id/tiere/druck` | 660 | [17 §3](ansichten/17-druck-und-marke.md#3-listen-betroffene-pass-anmeldung-tiere-schäden-registrierliste), [09 §6](ansichten/09-lage-gefahren.md#6-kleine-ansichten) | Dokument | angeglichen | keins |
| `/einsaetze/:id/schaeden/druck` | 668 | [17 §3](ansichten/17-druck-und-marke.md#3-listen-betroffene-pass-anmeldung-tiere-schäden-registrierliste), [09 §6](ansichten/09-lage-gefahren.md#6-kleine-ansichten) | Dokument | angeglichen | keins |
| `/einsaetze/:id/einsatzdaten/bericht` | 678 | [03 §5](ansichten/03-einsatz-und-planung.md#5-ausgeben-einsatzbericht-und-einsatzakte), [17 §4](ansichten/17-druck-und-marke.md#4-einsatzbericht-und-einsatzakte) | Dokument | zusammengelegt zu „Ausgeben“ | beide |
| `/einsaetze/:id/einsatzdaten/akte` | 686 | [03 §5](ansichten/03-einsatz-und-planung.md#5-ausgeben-einsatzbericht-und-einsatzakte), [17 §4](ansichten/17-druck-und-marke.md#4-einsatzbericht-und-einsatzakte) | Dokument | zusammengelegt zu „Ausgeben“ | beide |
| `/einsaetze/:id/fernmeldewesen/funkplan` | 696 | [12 §7](ansichten/12-kommunikation.md#7-fernmeldewesen) | Bestand | Umschalter auf der Seite Fernmeldewesen | beide |
| `/einsaetze/:id/fernmeldewesen/kommunikationsplan` | 697 | [15 §12](ansichten/15-rahmen.md#12-zustände-lädt-leer-gesperrt-kaputt-nicht-da) | Zustand | Umleitung bleibt |  |
| `/einsaetze/:id/verpflegung/:zeitfensterId/ausgabe` | 703 | [06 §6](ansichten/06-zeitplaene.md#6-ausgabe-zählfläche) | Erfassung | Zählfläche, umgebaut | beide |
| `/einsaetze/:id/verpflegung/aus-vorlage` | 706 | [06 §5](ansichten/06-zeitplaene.md#5-tag-aus-vorlage-zustand-des-tagesbands-keine-eigene-seite) | Plan | Zustand des Tagesbands statt Seite | keins |
| `/einsaetze/:id/stab/funkplan` | 709 | [15 §12](ansichten/15-rahmen.md#12-zustände-lädt-leer-gesperrt-kaputt-nicht-da) | Zustand | Umleitung bleibt |  |
| `/einsaetze/:id/stab/kommunikationsplan` | 713 | [15 §12](ansichten/15-rahmen.md#12-zustände-lädt-leer-gesperrt-kaputt-nicht-da) | Zustand | Umleitung bleibt |  |
| `/einsaetze/:id/stab/infotelefon` | 719 | [15 §12](ansichten/15-rahmen.md#12-zustände-lädt-leer-gesperrt-kaputt-nicht-da) | Zustand | Umleitung bleibt |  |
| `/einsaetze/:id/stab` | 723 | [15 §12](ansichten/15-rahmen.md#12-zustände-lädt-leer-gesperrt-kaputt-nicht-da) | Zustand | Umleitung bleibt |  |
| `/einsaetze/:id/stab/presse` | 724 | [15 §12](ansichten/15-rahmen.md#12-zustände-lädt-leer-gesperrt-kaputt-nicht-da) | Zustand | Umleitung bleibt |  |
| `/einsaetze/:id/stab/presse/mitteilungen/:mitteilungId` | 725 | [15 §12](ansichten/15-rahmen.md#12-zustände-lädt-leer-gesperrt-kaputt-nicht-da) | Zustand | Umleitung bleibt |  |
| `/einsaetze/:id/personen/:personId` | 729 | [07 §5](ansichten/07-betroffene.md#5-akte-eine-person) | Akte | umgebaut | beide |
| `/einsaetze/:id/personen/:personId/druck` | 730 | [17 §5](ansichten/17-druck-und-marke.md#5-einzelauftrag-und-personenblatt) | Dokument | angeglichen | keins |
| `/einsaetze/:id/tiere/:tierId` | 738 | [09 §4](ansichten/09-lage-gefahren.md#4-schaden-und-tier-detail-akte) | Akte | umgebaut | beide |
| `/einsaetze/:id/betreuung/:stelleId` | 739 | [08 §7](ansichten/08-stellen.md#7-betreuungsstelle), [08 §8](ansichten/08-stellen.md#8-registrierung) | Akte | umgebaut | beide |
| `/einsaetze/:id/betreuung/:stelleId/unterkunft` | 741 | [08 §9](ansichten/08-stellen.md#9-unterkunft-planen) | Erfassung | umgebaut | keins |
| `/einsaetze/:id/betreuung/:stelleId/registrierliste/druck` | 743 | [17 §3](ansichten/17-druck-und-marke.md#3-listen-betroffene-pass-anmeldung-tiere-schäden-registrierliste) | Dokument | angeglichen | keins |
| `/einsaetze/:id/schaeden/:schadenId` | 751 | [09 §4](ansichten/09-lage-gefahren.md#4-schaden-und-tier-detail-akte) | Akte | umgebaut | beide |
| `/einsaetze/:id/evakuierung/:bezirkId` | 753 | [08 §5](ansichten/08-stellen.md#5-bezirk) | Akte | umgebaut | beide |
| `/einsaetze/:id/*` | 756 | [15 §12](ansichten/15-rahmen.md#12-zustände-lädt-leer-gesperrt-kaputt-nicht-da) | Zustand | umgebaut | keins |
| `/*` | 761 | [15 §12](ansichten/15-rahmen.md#12-zustände-lädt-leer-gesperrt-kaputt-nicht-da) | Zustand | nennt die falsche Adresse, statt still weiterzuleiten | keins |

## 2. Module im Einsatz

| Modul | Adresse | Datei und Abschnitt | Form | Urteil | Bild |
| --- | --- | --- | --- | --- | --- |
| Überblick | `ueberblick` | [01 §1](ansichten/01-fuehrung-handeln.md#1-überblick) | Handlung | umgebaut | beide |
| ETB | `etb` | [02 §1](ansichten/02-etb.md#1-tagebuch), [02 §2](ansichten/02-etb.md#2-schreibzeile), [02 §3](ansichten/02-etb.md#3-eintrag-geöffnet), [02 §4](ansichten/02-etb.md#4-tageswechsel), [02 §5](ansichten/02-etb.md#5-übergabe) | Strom | umgebaut | beide |
| Einsatzdaten | `einsatzdaten` | [03 §3](ansichten/03-einsatz-und-planung.md#3-einsatzdaten), [03 §4](ansichten/03-einsatz-und-planung.md#4-einsatz-abschließen) | Akte | umgebaut | beide |
| Einsatzabschnitte | `einsatzabschnitte` | [03 §6](ansichten/03-einsatz-und-planung.md#6-führungsorganisation-heute-einsatzabschnitte) | Tafel | umgebaut, heißt Führungsorganisation | beide |
| Aufträge/Befehle | `auftraege` | [01 §2](ansichten/01-fuehrung-handeln.md#2-aufträge-und-befehle), [01 §6](ansichten/01-fuehrung-handeln.md#6-kleine-schritte-und-ableger) | Bestand | umgebaut, Reiter zusammengelegt | beide |
| Lagebesprechung | `lagebesprechung` | [01 §5](ansichten/01-fuehrung-handeln.md#5-lagebesprechung) | Dokument | umgebaut | beide |
| Dokumente | `dokumente` | [03 §7](ansichten/03-einsatz-und-planung.md#7-dokumente) | Bestand | umgebaut | beide |
| Kräfte | `kraefteuebersicht` | [04 §1](ansichten/04-kraefte.md#1-kräfte-tafel), [04 §3](ansichten/04-kraefte.md#3-kräfte-verlauf), [04 §7](ansichten/04-kraefte.md#7-kleine-vorgänge), [04 §8](ansichten/04-kraefte.md#8-helfer-alarmieren) | Tafel | umgebaut | beide |
| Einheiten | `einheiten` | [04 §1](ansichten/04-kraefte.md#1-kräfte-tafel) | Tafel | zusammengelegt mit Kräfte | beide |
| Personal | `personal` | [04 §2](ansichten/04-kraefte.md#2-kräfte-personen-bisher-auch-personal) | Bestand | zusammengelegt mit Kräfte | beide |
| Fahrzeuge | `fahrzeuge` | [05 §1](ansichten/05-mittel.md#1-fahrzeuge-mit-fms-tableau) | Bestand | umgebaut, mit FMS-Tableau | beide |
| Material | `material` | [05 §2](ansichten/05-mittel.md#2-material) | Bestand | umgebaut | beide |
| Verpflegung | `verpflegung` | [06 §4](ansichten/06-zeitplaene.md#4-verpflegung-tagesband-mit-handlungsteil) | Plan | umgebaut | beide |
| Bereitstellungsräume | `bereitstellungsraeume` | [05 §4](ansichten/05-mittel.md#4-bereitstellungsräume) | Tafel | umgebaut | beide |
| Nachforderungen | `nachforderungen` | [05 §3](ansichten/05-mittel.md#3-nachforderungen) | Handlung | umgebaut | beide |
| Ablösung | `abloesung` | [06 §1](ansichten/06-zeitplaene.md#1-ablösung-plan-mit-handlungskopf), [06 §2](ansichten/06-zeitplaene.md#2-akte-der-schicht-vollziehen-planen-posten-bearbeiten-akte-neben-dem-plan), [06 §3](ansichten/06-zeitplaene.md#3-nebenwege-der-ablösung) | Plan | umgebaut | beide |
| Betroffene | `personen` | [07 §1](ansichten/07-betroffene.md#1-betroffene-liste), [07 §2](ansichten/07-betroffene.md#2-seitenblick-neu), [07 §3](ansichten/07-betroffene.md#3-sichtung-ein-griff-überall), [07 §6](ansichten/07-betroffene.md#6-vermisste-und-abgleich), [07 §7](ansichten/07-betroffene.md#7-transport-heute-anmeldung), [07 §8](ansichten/07-betroffene.md#8-karte-der-betroffenen) | Bestand | umgebaut | beide |
| Unfallhilfsstellen | `unfallhilfsstellen` | [08 §1](ansichten/08-stellen.md#1-hilfsstellen-übersicht) | Tafel | umgebaut | beide |
| Evakuierung | `evakuierung` | [08 §4](ansichten/08-stellen.md#4-evakuierung), [08 §3](ansichten/08-stellen.md#3-muster-menge-melden-für-bezirk-und-betreuungsstelle) | Bestand | umgebaut | beide |
| Betreuung | `betreuung` | [08 §6](ansichten/08-stellen.md#6-betreuung), [08 §3](ansichten/08-stellen.md#3-muster-menge-melden-für-bezirk-und-betreuungsstelle) | Bestand | umgebaut | beide |
| Tiere | `tiere` | [09 §3](ansichten/09-lage-gefahren.md#3-schäden-und-tiere-liste-bestand), [09 §5](ansichten/09-lage-gefahren.md#5-schaden-erfassen-tier-erfassen-erfassung) | Bestand | umgebaut | beide |
| Schäden | `schaeden` | [09 §3](ansichten/09-lage-gefahren.md#3-schäden-und-tiere-liste-bestand), [09 §5](ansichten/09-lage-gefahren.md#5-schaden-erfassen-tier-erfassen-erfassung) | Bestand | umgebaut | beide |
| Lagebild | `lage-dashboard` | [11 §1](ansichten/11-lagebild-berichte.md#1-lagebild), [11 §6](ansichten/11-lagebild-berichte.md#6-diagramme) | Plan | umgebaut, heißt Lagebild | beide |
| Lagekarte | `lagekarte` | [10 §1](ansichten/10-karte.md#1-lagekarte-lesen), [10 §2](ansichten/10-karte.md#2-setzen-zeichen-flächen-echte-einheiten), [10 §3](ansichten/10-karte.md#3-auswahl-die-kurze-akte), [10 §4](ansichten/10-karte.md#4-ebenen-und-ansichten), [10 §5](ansichten/10-karte.md#5-messen), [10 §6](ansichten/10-karte.md#6-lagestände-auf-der-zeitlinie), [10 §7](ansichten/10-karte.md#7-ausgeben-druck-anlage-datei) | Karte | umgebaut | beide |
| Lageberichte | `lageberichte` | [11 §3](ansichten/11-lagebild-berichte.md#3-lageberichte-eine-fläche-statt-liste-und-detail) | Dokument | umgebaut | beide |
| Gefahren | `gefahren` | [09 §1](ansichten/09-lage-gefahren.md#1-gefahren-bestand-mit-akte-je-gefahrengebiet) | Bestand | umgebaut | beide |
| Wetter & Pegel | `wetter-pegel` | [09 §2](ansichten/09-lage-gefahren.md#2-wetter--pegel-plan) | Plan | umgebaut | beide |
| Lagemeldungen | `lagemeldungen` | [12 §4](ansichten/12-kommunikation.md#4-lagemeldungen-sicht-in-der-lage) | Handlung | zusammengelegt mit Meldungen, Sicht „In der Lage“ | beide |
| Chat | `chat` | [12 §5](ansichten/12-kommunikation.md#5-chat) | Strom | umgebaut | beide |
| Erinnerungen | `erinnerungen` | [01 §4](ansichten/01-fuehrung-handeln.md#4-termine-heute-erinnerungen) | Plan | umgebaut, heißt Termine | beide |
| Meldungen | `meldungen` | [12 §1](ansichten/12-kommunikation.md#1-meldungen), [12 §2](ansichten/12-kommunikation.md#2-meldung-geöffnet-meldeweg-und-vordruck), [12 §3](ansichten/12-kommunikation.md#3-meldung-erfassen-und-ungeprüfte-eingänge) | Handlung | umgebaut | beide |
| Fernmeldewesen | `fernmeldewesen` | [12 §7](ansichten/12-kommunikation.md#7-fernmeldewesen) | Tafel | umgebaut | beide |
| Informationstelefon | `infotelefon` | [12 §6](ansichten/12-kommunikation.md#6-informationstelefon) | Strom | umgebaut | beide |
| Einstellungen | `einstellungen` | [03 §8](ansichten/03-einsatz-und-planung.md#8-einrichtung-heute-13-reiter-einstellungen) | Einrichtung | 13 Reiter werden fünf Abschnitte | siehe Tabelle 4 |

## 3. Seiten der Verwaltung

| Seite | Adresse unter `/admin/` | Datei und Abschnitt | Form | Urteil | Bild |
| --- | --- | --- | --- | --- | --- |
| Einsatz-Stichworte | `stammdaten/stichworte` | [14 §4a](ansichten/14-verwaltung.md#4a-einsatz-anlegen-stichworte-und-einsatz-vorlagen), [14 §4](ansichten/14-verwaltung.md#4-listen-mit-reihenfolge) | Bestand | zusammengelegt mit den Einsatz-Vorlagen | beide |
| Einsatz-Vorlagen | `stammdaten/einsatz-vorlagen` | [14 §4a](ansichten/14-verwaltung.md#4a-einsatz-anlegen-stichworte-und-einsatz-vorlagen), [14 §4](ansichten/14-verwaltung.md#4-listen-mit-reihenfolge) | Bestand | zusammengelegt mit den Stichworten | beide |
| Externe Stellen | `stammdaten/externe-stellen` | [14 §2](ansichten/14-verwaltung.md#2-bestand-mit-akte-fahrzeuge-personal-material-externe-stellen) | Bestand | umgebaut | beide |
| Fahrzeuge | `stammdaten/fahrzeuge` | [14 §2](ansichten/14-verwaltung.md#2-bestand-mit-akte-fahrzeuge-personal-material-externe-stellen) | Bestand | umgebaut | beide |
| Material | `stammdaten/material` | [14 §2](ansichten/14-verwaltung.md#2-bestand-mit-akte-fahrzeuge-personal-material-externe-stellen) | Bestand | umgebaut | beide |
| Fahrzeug-Status | `stammdaten/status` | [14 §4](ansichten/14-verwaltung.md#4-listen-mit-reihenfolge) | Bestand | umgebaut | beide |
| Personal | `stammdaten/personal` | [14 §2](ansichten/14-verwaltung.md#2-bestand-mit-akte-fahrzeuge-personal-material-externe-stellen), [14 §2a](ansichten/14-verwaltung.md#2a-einlesen-und-prüfen) | Bestand | umgebaut, Einlesen als Seite | beide |
| Qualifikationen | `stammdaten/qualifikationen` | [14 §4](ansichten/14-verwaltung.md#4-listen-mit-reihenfolge) | Bestand | umgebaut | beide |
| Personal-Status | `stammdaten/personal-status` | [14 §4](ansichten/14-verwaltung.md#4-listen-mit-reihenfolge) | Bestand | umgebaut | beide |
| ETB-Schnellbausteine | `stammdaten/etb-bausteine` | [14 §4](ansichten/14-verwaltung.md#4-listen-mit-reihenfolge) | Bestand | umgebaut | beide |
| Einheitstypen | `stammdaten/einheit-typen` | [14 §4](ansichten/14-verwaltung.md#4-listen-mit-reihenfolge) | Bestand | umgebaut | beide |
| Einheiten-Vorlagen | `stammdaten/einheiten` | [14 §3](ansichten/14-verwaltung.md#3-einheiten-vorlage) | Bestand | umgebaut | beide |
| Zeichenbegriffe | `stammdaten/zeichenbegriffe` | [14 §4](ansichten/14-verwaltung.md#4-listen-mit-reihenfolge) | Bestand | umgebaut | beide |
| Schichtmodelle | `stammdaten/schichtmodelle` | [14 §4](ansichten/14-verwaltung.md#4-listen-mit-reihenfolge) | Bestand | umgebaut | beide |
| Verpflegungsplan | `stammdaten/verpflegungsplan` | [14 §4](ansichten/14-verwaltung.md#4-listen-mit-reihenfolge) | Bestand | umgebaut | beide |
| Organisation | `stammdaten/organisation` | [14 §9](ansichten/14-verwaltung.md#9-vorgaben-organisation-anzeige-einsätze-module-unterkunft) | Einrichtung | umgebaut | beide |
| Helfergeräte | `stammdaten/helfergeraete` | [14 §8](ansichten/14-verwaltung.md#8-helfergeräte) | Handlung | umgebaut | beide |
| Sprechgruppen | `stammdaten/sprechgruppen` | [14 §4](ansichten/14-verwaltung.md#4-listen-mit-reihenfolge) | Bestand | umgebaut | beide |
| Führungsfunktionen | `stammdaten/fuehrungsfunktionen` | [14 §7](ansichten/14-verwaltung.md#7-führungsfunktionen) | Bestand | umgebaut | beide |
| Einsatzrollen | `stammdaten/einsatzrollen` | [14 §6](ansichten/14-verwaltung.md#6-einsatzrollen) | Akte | umgebaut | beide |
| Unterkunft | `stammdaten/unterkunft` | [14 §9](ansichten/14-verwaltung.md#9-vorgaben-organisation-anzeige-einsätze-module-unterkunft) | Einrichtung | umgebaut | beide |
| Anzeige | `einstellungen/anzeige` | [14 §9](ansichten/14-verwaltung.md#9-vorgaben-organisation-anzeige-einsätze-module-unterkunft) | Einrichtung | umgebaut | beide |
| Einsatz-Vorgaben | `einstellungen/einsatz` | [14 §9](ansichten/14-verwaltung.md#9-vorgaben-organisation-anzeige-einsätze-module-unterkunft) | Einrichtung | umgebaut | beide |
| Anmeldeverfahren | `einstellungen/anmeldung` | [14 §13](ansichten/14-verwaltung.md#13-anmeldewege) | Einrichtung | umgebaut | beide |
| Anbindungen | `einstellungen/anbindungen` | [14 §10](ansichten/14-verwaltung.md#10-verbindungen-zugänge-einwurf-adapter) | Bestand | umgebaut | beide |
| Instanzkopplung | `einstellungen/instanzkopplung` | [14 §11](ansichten/14-verwaltung.md#11-instanzkopplung) | Akte | umgebaut | beide |
| Archiv-Schlüssel | `einstellungen/archiv-schluessel` | [14 §14](ansichten/14-verwaltung.md#14-archiv-und-archivakte) | Akte | bei Archiv und Archivakte | beide |
| Online-Quellen | `karten/online` | [14 §12](ansichten/14-verwaltung.md#12-karten) | Bestand | zusammengelegt zu „Karten“ | beide |
| Offline-Karten | `karten/offline` | [14 §12](ansichten/14-verwaltung.md#12-karten) | Bestand | zusammengelegt zu „Karten“ | beide |

Übersicht, Benutzer, Aufbewahrung, Zugangsprotokoll und Demo-Daten stehen in Tabelle 1.

## 4. Einstellungen im Einsatz

| Route | `App.tsx` | Datei und Abschnitt | Form | Neuer Ort | Bild |
| --- | --- | --- | --- | --- | --- |
| `/einsaetze/:id/einstellungen (index)` | 265 | [03 §8](ansichten/03-einsatz-und-planung.md#8-einrichtung-heute-13-reiter-einstellungen) | Einrichtung | leitet auf den ersten Abschnitt |  |
| `/einsaetze/:id/einstellungen/allgemein` | 266 | [03 §8](ansichten/03-einsatz-und-planung.md#8-einrichtung-heute-13-reiter-einstellungen) | Einrichtung | „Regeln und Nummern“ | beide |
| `/einsaetze/:id/einstellungen/verhalten` | 267 | [03 §8](ansichten/03-einsatz-und-planung.md#8-einrichtung-heute-13-reiter-einstellungen) | Einrichtung | „Regeln und Nummern“ | beide |
| `/einsaetze/:id/einstellungen/aufbewahrung` | 268 | [03 §8](ansichten/03-einsatz-und-planung.md#8-einrichtung-heute-13-reiter-einstellungen) | Einrichtung | „Aufbewahrung und Speicher“ | beide |
| `/einsaetze/:id/einstellungen/module` | 269 | [03 §8](ansichten/03-einsatz-und-planung.md#8-einrichtung-heute-13-reiter-einstellungen) | Einrichtung | „Module“ | beide |
| `/einsaetze/:id/einstellungen/pegel` | 270 | [09 §2](ansichten/09-lage-gefahren.md#2-wetter--pegel-plan) | Plan | wandert zu Wetter und Pegel | beide |
| `/einsaetze/:id/einstellungen/kennzahlen` | 271 | [11 §1](ansichten/11-lagebild-berichte.md#1-lagebild) | Plan | wandert zum Lagebild | beide |
| `/einsaetze/:id/einstellungen/abloesung` | 272 | [03 §8](ansichten/03-einsatz-und-planung.md#8-einrichtung-heute-13-reiter-einstellungen), [06 §1](ansichten/06-zeitplaene.md#1-ablösung-plan-mit-handlungskopf) | Einrichtung | „Ablösung“, Schichtlänge auch im Plan | beide |
| `/einsaetze/:id/einstellungen/unterkunft` | 273 | [08 §9](ansichten/08-stellen.md#9-unterkunft-planen) | Erfassung | wandert zu Unterkunft planen | beide |
| `/einsaetze/:id/einstellungen/benachrichtigungen` | 274 | [03 §8](ansichten/03-einsatz-und-planung.md#8-einrichtung-heute-13-reiter-einstellungen) | Einrichtung | „Benachrichtigungen“ | beide |
| `/einsaetze/:id/einstellungen/geraete` | 275 | [03 §9](ansichten/03-einsatz-und-planung.md#9-zugang-zum-einsatz-neu), [04 §8](ansichten/04-kraefte.md#8-helfer-alarmieren) | Bestand | „Zugang zum Einsatz“; Helfer-Alarm wandert zu Kräfte | beide |
| `/einsaetze/:id/einstellungen/zugriff` | 276 | [03 §9](ansichten/03-einsatz-und-planung.md#9-zugang-zum-einsatz-neu) | Bestand | „Zugang zum Einsatz“, Gruppe „Personen“ | beide |
| `/einsaetze/:id/einstellungen/speicher` | 277 | [03 §8](ansichten/03-einsatz-und-planung.md#8-einrichtung-heute-13-reiter-einstellungen) | Einrichtung | „Aufbewahrung und Speicher“ | beide |
| `/einsaetze/:id/einstellungen/anzeige` | 278 | [15 §7](ansichten/15-rahmen.md#7-umstände-und-ich) | Rahmen | wandert in „Umstände“ | beide |
| `/einsaetze/:id/einstellungen/*` | 280 | [03 §8](ansichten/03-einsatz-und-planung.md#8-einrichtung-heute-13-reiter-einstellungen) | Einrichtung | leitet auf den ersten Abschnitt |  |

## 5. Ansichten ohne Route in `App.tsx`

| Ansicht | Quelle | Datei und Abschnitt | Form | Urteil |
| --- | --- | --- | --- | --- |
| Kopf, Navigation, Zeitlinie, Suche, Alarm, Hinweiszeile, Umstände | `einsatz/EinsatzLayout.tsx`, `components/`, `command-palette/`, `alarm/` | [15 §1](ansichten/15-rahmen.md#1-kopf), [15 §2](ansichten/15-rahmen.md#2-navigation-31-module-ohne-seitenspalte), [15 §3](ansichten/15-rahmen.md#3-zeitlinie-und-schnellerfassung), [15 §4](ansichten/15-rahmen.md#4-suche), [15 §5](ansichten/15-rahmen.md#5-alarme-und-eingänge), [15 §6](ansichten/15-rahmen.md#6-hinweiszeile-und-verbindung), [15 §7](ansichten/15-rahmen.md#7-umstände-und-ich) | Rahmen | umgebaut |
| Lädt, leer, gesperrt, kaputt, nicht da | `components/SeitenZustand.tsx`, `einsatz/ModulGesperrt.tsx`, `einsatz/SeiteNichtGefunden.tsx` | [15 §12](ansichten/15-rahmen.md#12-zustände-lädt-leer-gesperrt-kaputt-nicht-da) | Zustand | umgebaut |
| Sitzung endet, Sitzung beendet, anderes Konto | `auth/` | [15 §11](ansichten/15-rahmen.md#11-zugang) | Zugang | umgebaut |
| Hüllen Desktop, iOS, Android: Server wählen, Status, Serverliste, Updates | `src-tauri/ui/`, `ios/App/Seiten/`, `android/app/…/seiten/` | [15 §13](ansichten/15-rahmen.md#13-eigene-seiten-der-app-hüllen-server-wählen-verbindung-updates) | Zugang, Einrichtung | angeglichen, nachgetragen |
| Helfer-Apps | `ios/Helfer/App/Seiten/`, `android/helfer/` | [13 §14](ansichten/13-geraete.md#14-was-die-nativen-helfer-apps-übernehmen) | eigene Apps | Farbe, Schrift und Tasten angeglichen; Aufbau je Seite nicht entworfen |
| Marketing-Seite | `website/src/pages/` | [17 §9](ansichten/17-druck-und-marke.md#9-marketing-seite) | Dokument, Zugang | umgebaut |
| Bilder der Anwenderdoku | `docs/anwender/bilder/` | [17 §10](ansichten/17-druck-und-marke.md#10-bilder-der-anwenderdoku) | Dokument | entstehen neu |

## 6. Dialoge

232 Dateien: 146 öffnen selbst ein Fenster (203 Stellen), die übrigen 86 heißen nach einem Dialog und nutzen eine gemeinsame Hülle oder enthalten nur den Inhalt. Urteil je Stelle: an Ort und Stelle 152, seitliche Fläche 24, weg 14, Schritt in der Seite 8, echte Unterbrechung 3, bleibt 2. `16-dialoge.md` zählt mit 309 Stellen mehr, weil es auch die Aufrufe der gemeinsamen Hüllen zählt. Mehrere Urteile in einer Zeile gelten für verschiedene Stellen derselben Datei; welche, steht in `16-dialoge.md` an der Fundstelle.

| Datei unter `frontend/src/` | Heute | Abschnitt | Urteil |
| --- | --- | --- | --- |
| `abloesung/AbloesungDialoge.tsx` | über gemeinsame Hülle | [16 §7.6](ansichten/16-dialoge.md#76-ablösung-schichtplan-verpflegung) | seitliche Fläche |
| `abloesung/GrenzwerteModal.tsx` | über gemeinsame Hülle | [16 §7.6](ansichten/16-dialoge.md#76-ablösung-schichtplan-verpflegung) | an Ort und Stelle |
| `abloesung/SchichtmodellModal.tsx` | über gemeinsame Hülle | [16 §7.6](ansichten/16-dialoge.md#76-ablösung-schichtplan-verpflegung) | seitliche Fläche |
| `abloesung/schichtplan/HelferListe.tsx` | Fenster | [16 §7.6](ansichten/16-dialoge.md#76-ablösung-schichtplan-verpflegung) | an Ort und Stelle |
| `abloesung/schichtplan/SchichtenErzeugenDialog.tsx` | über gemeinsame Hülle | [16 §7.6](ansichten/16-dialoge.md#76-ablösung-schichtplan-verpflegung) | seitliche Fläche |
| `abloesung/schichtplan/SchichtplanBlockDialog.tsx` | Rückfrage | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `abloesung/schichtplan/SchichtplanEinlesen.tsx` | Fenster | [16 §7.6](ansichten/16-dialoge.md#76-ablösung-schichtplan-verpflegung) | Schritt in der Seite |
| `abloesung/schichtplan/SchichtplanWechselDialog.tsx` | Rückfrage | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `abloesung/schichtplan/blockMenue.ts` | Rückfrage | [16 §7.6](ansichten/16-dialoge.md#76-ablösung-schichtplan-verpflegung) | an Ort und Stelle |
| `admin/DemoDatenPage.tsx` | Fenster | [16 §7.11](ansichten/16-dialoge.md#711-stammdaten-karten-und-organisation) | an Ort und Stelle |
| `admin/UebungskontenDialog.tsx` | Fenster | [16 §7.11](ansichten/16-dialoge.md#711-stammdaten-karten-und-organisation) | an Ort und Stelle |
| `admin/einsatzrollen/EinsatzrollenTab.tsx` | Fenster | [16 §7.11](ansichten/16-dialoge.md#711-stammdaten-karten-und-organisation) | an Ort und Stelle |
| `alarm/EingaengeKnopf.tsx` | Schublade, Schwebefläche | [16 §7.16](ansichten/16-dialoge.md#716-rahmen-und-gemeinsame-hüllen), [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | seitliche Fläche |
| `anzeige/KarteWaehlen.tsx` | Fenster | [16 §7.9](ansichten/16-dialoge.md#79-lagekarte-skizzen-gefahren-wetter) | seitliche Fläche |
| `anzeige/KuerzelErklaerung.tsx` | Schwebefläche | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | bleibt |
| `anzeige/Ortsfeld.tsx` | Schwebefläche | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `anzeige/ZeitpunktEingabe.tsx` | Schwebefläche | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `anzeige/ZeitraumWahl.tsx` | Schwebefläche | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `aufbewahrung/ArchivPersonAntragDialog.tsx` | über gemeinsame Hülle | [16 §7.13](ansichten/16-dialoge.md#713-aufbewahrung-und-datenschutz) | Schritt in der Seite |
| `aufbewahrung/FristPaneel.tsx` | Fenster | [16 §7.13](ansichten/16-dialoge.md#713-aufbewahrung-und-datenschutz) | an Ort und Stelle |
| `aufbewahrung/KategorieFristen.tsx` | Fenster | [16 §7.13](ansichten/16-dialoge.md#713-aufbewahrung-und-datenschutz) | an Ort und Stelle |
| `aufbewahrung/PersonensucheDialog.tsx` | Fenster | [16 §7.13](ansichten/16-dialoge.md#713-aufbewahrung-und-datenschutz) | Schritt in der Seite |
| `aufbewahrung/SchwaerzungsantragDialog.tsx` | über gemeinsame Hülle | [16 §7.13](ansichten/16-dialoge.md#713-aufbewahrung-und-datenschutz) | Schritt in der Seite |
| `aufbewahrung/WiederherstellenDialog.tsx` | über gemeinsame Hülle | [16 §7.13](ansichten/16-dialoge.md#713-aufbewahrung-und-datenschutz) | an Ort und Stelle |
| `auftraege/AuftragAufhebenDialog.tsx` | über gemeinsame Hülle | [16 §7.1](ansichten/16-dialoge.md#71-führung-aufträge-befehle-berichte) | an Ort und Stelle |
| `auftraege/AuftragErteilenDialog.tsx` | Fenster | [16 §7.1](ansichten/16-dialoge.md#71-führung-aufträge-befehle-berichte) | seitliche Fläche |
| `auftraege/AuftragTeile.tsx` | Rückfrage | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `auftraege/EmpfaengerQuittung.tsx` | Rückfrage | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `auftraege/VollzugMeldenModal.tsx` | Fenster | [16 §7.1](ansichten/16-dialoge.md#71-führung-aufträge-befehle-berichte) | an Ort und Stelle |
| `ausgang/SendenDialog.tsx` | über gemeinsame Hülle | [16 §7.1](ansichten/16-dialoge.md#71-führung-aufträge-befehle-berichte) | seitliche Fläche |
| `auth/AbmeldenRueckfrage.tsx` | Fenster | [16 §7.15](ansichten/16-dialoge.md#715-anmeldung-profil-gerät) | an Ort und Stelle |
| `auth/BenutzerKonfliktDialog.tsx` | Fenster | [16 §7.15](ansichten/16-dialoge.md#715-anmeldung-profil-gerät) | echte Unterbrechung |
| `auth/EinmalpasswortVergeben.tsx` | Rückfrage | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `auth/PasskeyHinzufuegenDialog.tsx` | über gemeinsame Hülle | [16 §7.15](ansichten/16-dialoge.md#715-anmeldung-profil-gerät) | an Ort und Stelle |
| `auth/PasskeyListe.tsx` | Fenster | [16 §7.15](ansichten/16-dialoge.md#715-anmeldung-profil-gerät) | an Ort und Stelle |
| `auth/PasswortAendernDialog.tsx` | über gemeinsame Hülle | [16 §7.15](ansichten/16-dialoge.md#715-anmeldung-profil-gerät) | an Ort und Stelle |
| `auth/SitzungBeendetDialog.tsx` | Fenster | [16 §7.15](ansichten/16-dialoge.md#715-anmeldung-profil-gerät) | echte Unterbrechung |
| `auth/SitzungErneuernDialog.tsx` | 2 Fenster | [16 §7.15](ansichten/16-dialoge.md#715-anmeldung-profil-gerät) | seitliche Fläche |
| `auth/TotpPasswortDialog.tsx` | über gemeinsame Hülle | [16 §7.15](ansichten/16-dialoge.md#715-anmeldung-profil-gerät) | an Ort und Stelle |
| `betreuung/BetreuungDialoge.tsx` | Fenster | [16 §7.8](ansichten/16-dialoge.md#78-hilfsstellen-evakuierung-betreuung-schäden-tiere) | an Ort und Stelle |
| `betreuung/MeldeVerlauf.tsx` | Fenster | [16 §7.8](ansichten/16-dialoge.md#78-hilfsstellen-evakuierung-betreuung-schäden-tiere) | an Ort und Stelle |
| `betreuung/registrierung/HaushaltAendernModal.tsx` | über gemeinsame Hülle | [16 §7.8](ansichten/16-dialoge.md#78-hilfsstellen-evakuierung-betreuung-schäden-tiere) | an Ort und Stelle |
| `betreuung/unterkunft/NachforderungenDialog.tsx` | Fenster | [16 §7.8](ansichten/16-dialoge.md#78-hilfsstellen-evakuierung-betreuung-schäden-tiere) | an Ort und Stelle |
| `betreuung/useBezirkHandlungen.tsx` | Fenster | [16 §7.8](ansichten/16-dialoge.md#78-hilfsstellen-evakuierung-betreuung-schäden-tiere) | an Ort und Stelle |
| `chat/BearbeitenModal.tsx` | über gemeinsame Hülle | [16 §7.2](ansichten/16-dialoge.md#72-tagebuch-meldungen-lagemeldungen-chat-infotelefon) | an Ort und Stelle |
| `chat/BezugDialog.tsx` | über gemeinsame Hülle | [16 §7.2](ansichten/16-dialoge.md#72-tagebuch-meldungen-lagemeldungen-chat-infotelefon) | an Ort und Stelle |
| `chat/HeraufstufenAuftragModal.tsx` | Fenster | [16 §7.1](ansichten/16-dialoge.md#71-führung-aufträge-befehle-berichte) | seitliche Fläche |
| `chat/HeraufstufenModal.tsx` | über gemeinsame Hülle | [16 §7.2](ansichten/16-dialoge.md#72-tagebuch-meldungen-lagemeldungen-chat-infotelefon) | an Ort und Stelle |
| `chat/KanalAnlegenDialog.tsx` | über gemeinsame Hülle | [16 §7.2](ansichten/16-dialoge.md#72-tagebuch-meldungen-lagemeldungen-chat-infotelefon) | an Ort und Stelle |
| `chat/NachrichtenStrom.tsx` | Schwebefläche, Fenster | [16 §7.2](ansichten/16-dialoge.md#72-tagebuch-meldungen-lagemeldungen-chat-infotelefon), [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | bleibt, an Ort und Stelle |
| `command-palette/CommandPalette.tsx` | Fenster | [16 §7.16](ansichten/16-dialoge.md#716-rahmen-und-gemeinsame-hüllen) | an Ort und Stelle |
| `components/AnhangVorschau.tsx` | Fenster | [16 §7.16](ansichten/16-dialoge.md#716-rahmen-und-gemeinsame-hüllen) | seitliche Fläche |
| `components/AnlegenModal.tsx` | über gemeinsame Hülle | [16 §7.16](ansichten/16-dialoge.md#716-rahmen-und-gemeinsame-hüllen) | seitliche Fläche |
| `components/BeendenAbschnitt.tsx` | Rückfrage | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `components/Datensicht.tsx` | Rückfrage | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `components/Erfassung.tsx` | Fenster | [16 §7.16](ansichten/16-dialoge.md#716-rahmen-und-gemeinsame-hüllen) | seitliche Fläche |
| `components/FensterRahmen.tsx` |  | [16 §7.16](ansichten/16-dialoge.md#716-rahmen-und-gemeinsame-hüllen) | weg: kein eigenes Fenster, nur ein Maß für die Höhe; entfällt mit den Fenstern |
| `components/Geheimfeld.tsx` | Rückfrage | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `components/InlineAngabe.tsx` | Schwebefläche | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `components/VerlassenRueckfrage.tsx` | 2 Fenster | [16 §7.16](ansichten/16-dialoge.md#716-rahmen-und-gemeinsame-hüllen) | echte Unterbrechung, weg |
| `components/datensichtKontext.ts` | Rückfrage | [16 §7.16](ansichten/16-dialoge.md#716-rahmen-und-gemeinsame-hüllen) | an Ort und Stelle |
| `components/erfassungsAnhaenge/ErfassungsAnhaenge.tsx` | Rückfrage | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `components/erfassungsAnhaenge/ErfassungsAnhangAblegenModal.tsx` | über gemeinsame Hülle | [16 §7.3](ansichten/16-dialoge.md#73-einsatz-einsatzabschnitte-dokumente-planung) | seitliche Fläche |
| `components/instrument/AlarmZeile.tsx` | Schwebefläche | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `components/instrument/BearbeitbaresPaneel.tsx` | Fenster | [16 §7.16](ansichten/16-dialoge.md#716-rahmen-und-gemeinsame-hüllen) | an Ort und Stelle |
| `components/kartenKontext.ts` | Rückfrage | [16 §7.16](ansichten/16-dialoge.md#716-rahmen-und-gemeinsame-hüllen) | an Ort und Stelle |
| `components/useFeldKonflikt.tsx` | Rückfrage | [16 §7.16](ansichten/16-dialoge.md#716-rahmen-und-gemeinsame-hüllen) | an Ort und Stelle |
| `dokumente/DokumentAblegenModal.tsx` | über gemeinsame Hülle | [16 §7.3](ansichten/16-dialoge.md#73-einsatz-einsatzabschnitte-dokumente-planung) | seitliche Fläche |
| `dokumente/DokumentBearbeitenModal.tsx` | über gemeinsame Hülle | [16 §7.3](ansichten/16-dialoge.md#73-einsatz-einsatzabschnitte-dokumente-planung) | an Ort und Stelle |
| `dokumente/eingang/EingangFlaeche.tsx` | Rückfrage | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `dokumente/eingang/InDenEingangModal.tsx` | über gemeinsame Hülle | [16 §7.3](ansichten/16-dialoge.md#73-einsatz-einsatzabschnitte-dokumente-planung) | seitliche Fläche |
| `dokumente/eingang/QrAnzeige.tsx` | Fenster | [16 §7.3](ansichten/16-dialoge.md#73-einsatz-einsatzabschnitte-dokumente-planung) | Schritt in der Seite |
| `einsatz/EinsatzLayout.tsx` | Schublade | [16 §7.16](ansichten/16-dialoge.md#716-rahmen-und-gemeinsame-hüllen) | weg |
| `einsatz/spiegel/BruchstelleListe.tsx` | Rückfrage | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `entwurf/DokumentAnlagen.tsx` | Rückfrage | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `entwurf/DokumentEntwurf.tsx` | Fenster | [16 §7.1](ansichten/16-dialoge.md#71-führung-aufträge-befehle-berichte) | weg |
| `entwurf/FreigabeDialog.tsx` | Fenster | [16 §7.1](ansichten/16-dialoge.md#71-führung-aufträge-befehle-berichte) | an Ort und Stelle |
| `etb/AuftragAusEtbModal.tsx` | Fenster | [16 §7.1](ansichten/16-dialoge.md#71-führung-aufträge-befehle-berichte) | an Ort und Stelle |
| `etb/BausteinPlatzhalterModal.tsx` | über gemeinsame Hülle | [16 §7.2](ansichten/16-dialoge.md#72-tagebuch-meldungen-lagemeldungen-chat-infotelefon) | weg |
| `etb/BuchstabierHilfe.tsx` | Schwebefläche | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | seitliche Fläche |
| `etb/WiedervorlageModal.tsx` | über gemeinsame Hülle | [16 §7.2](ansichten/16-dialoge.md#72-tagebuch-meldungen-lagemeldungen-chat-infotelefon) | an Ort und Stelle |
| `etb/entwuerfe/EtbEntwurfsTabs.tsx` | Fenster | [16 §7.2](ansichten/16-dialoge.md#72-tagebuch-meldungen-lagemeldungen-chat-infotelefon) | weg |
| `fernmeldewesen/EinheitAnlegenModal.tsx` | über gemeinsame Hülle | [16 §7.10](ansichten/16-dialoge.md#710-fernmeldewesen) | an Ort und Stelle |
| `fernmeldewesen/FassungAusgebenDialog.tsx` | über gemeinsame Hülle | [16 §7.10](ansichten/16-dialoge.md#710-fernmeldewesen) | an Ort und Stelle |
| `fernmeldewesen/KommunikationsplanDialoge.tsx` | Fenster | [16 §7.10](ansichten/16-dialoge.md#710-fernmeldewesen) | an Ort und Stelle |
| `fernmeldewesen/SprechgruppeBearbeitenDialog.tsx` | über gemeinsame Hülle | [16 §7.10](ansichten/16-dialoge.md#710-fernmeldewesen) | an Ort und Stelle |
| `fernmeldewesen/SprechgruppeEntfernenDialog.tsx` | über gemeinsame Hülle | [16 §7.10](ansichten/16-dialoge.md#710-fernmeldewesen) | an Ort und Stelle |
| `fernmeldewesen/SprechgruppeZuordnenDialog.tsx` | über gemeinsame Hülle | [16 §7.10](ansichten/16-dialoge.md#710-fernmeldewesen) | an Ort und Stelle |
| `fernmeldewesen/eingabeAmOrt/EingabeAmOrt.tsx` | Schublade, Schwebefläche | [16 §7.10](ansichten/16-dialoge.md#710-fernmeldewesen), [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `fernmeldewesen/skizze/SkizzenDialoge.tsx` | 3 Fenster | [16 §7.10](ansichten/16-dialoge.md#710-fernmeldewesen) | an Ort und Stelle |
| `fernmeldewesen/useFassungAmPlan.tsx` | Schublade, Schwebefläche | [16 §7.10](ansichten/16-dialoge.md#710-fernmeldewesen), [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `geraet/GeraeteMenue.tsx` | Fenster | [16 §7.15](ansichten/16-dialoge.md#715-anmeldung-profil-gerät) | an Ort und Stelle |
| `hilfe/HilfeSeitenleiste.tsx` | Schublade | [16 §7.16](ansichten/16-dialoge.md#716-rahmen-und-gemeinsame-hüllen) | seitliche Fläche |
| `hilfe/HilfeSeitenleisteProvider.tsx` | 2 Schublade | [16 §7.16](ansichten/16-dialoge.md#716-rahmen-und-gemeinsame-hüllen) | seitliche Fläche |
| `infotelefon/FruehereFassungen.tsx` | Schwebefläche | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `instanz/EinsaetzeBeimGegenueber.tsx` | Fenster | [16 §7.14](ansichten/16-dialoge.md#714-instanzkopplung-und-führungswechsel) | seitliche Fläche |
| `instanz/FuehrungPaneel.tsx` | 5 Rückfrage, Fenster | [16 §7.14](ansichten/16-dialoge.md#714-instanzkopplung-und-führungswechsel), [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `instanz/InstanzkopplungSeite.tsx` | 5 Fenster | [16 §7.14](ansichten/16-dialoge.md#714-instanzkopplung-und-führungswechsel) | an Ort und Stelle |
| `instanz/KontoKonflikte.tsx` | Fenster | [16 §7.14](ansichten/16-dialoge.md#714-instanzkopplung-und-führungswechsel) | an Ort und Stelle |
| `karte/Skizzen.tsx` | 2 Fenster | [16 §7.9](ansichten/16-dialoge.md#79-lagekarte-skizzen-gefahren-wetter) | weg, an Ort und Stelle |
| `karten/AusKatalogModal.tsx` | Fenster | [16 §7.11](ansichten/16-dialoge.md#711-stammdaten-karten-und-organisation) | seitliche Fläche |
| `karten/OfflineDownloadUrlModal.tsx` | über gemeinsame Hülle | [16 §7.11](ansichten/16-dialoge.md#711-stammdaten-karten-und-organisation) | seitliche Fläche |
| `karten/OfflineKartenVerwaltung.tsx` | Rückfrage | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `karten/OfflineRegionPicker.tsx` | Fenster | [16 §7.11](ansichten/16-dialoge.md#711-stammdaten-karten-und-organisation) | seitliche Fläche |
| `karten/OfflineVorhandeneModal.tsx` | Fenster | [16 §7.11](ansichten/16-dialoge.md#711-stammdaten-karten-und-organisation) | seitliche Fläche |
| `karten/OnlineQuelleFormModal.tsx` | über gemeinsame Hülle | [16 §7.11](ansichten/16-dialoge.md#711-stammdaten-karten-und-organisation) | seitliche Fläche |
| `karten/OnlineQuellenVerwaltung.tsx` | Rückfrage | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `kraefte/AdhocPersonModal.tsx` | über gemeinsame Hülle | [16 §7.4](ansichten/16-dialoge.md#74-kräfte-und-einheiten) | seitliche Fläche |
| `kraefte/BesatzungUebernehmenDialog.tsx` | über gemeinsame Hülle | [16 §7.5](ansichten/16-dialoge.md#75-fahrzeuge-material-nachforderungen-bereitstellungsraum) | an Ort und Stelle |
| `kraefte/EigeneEinheitDialog.tsx` | über gemeinsame Hülle | [16 §7.5](ansichten/16-dialoge.md#75-fahrzeuge-material-nachforderungen-bereitstellungsraum) | an Ort und Stelle |
| `kraefte/EinheitBildenDialog.tsx` | über gemeinsame Hülle | [16 §7.4](ansichten/16-dialoge.md#74-kräfte-und-einheiten) | seitliche Fläche |
| `kraefte/FahrzeugAngabenDialog.tsx` | über gemeinsame Hülle | [16 §7.5](ansichten/16-dialoge.md#75-fahrzeuge-material-nachforderungen-bereitstellungsraum) | an Ort und Stelle |
| `kraefte/FahrzeugeDisponierenModal.tsx` | über gemeinsame Hülle | [16 §7.5](ansichten/16-dialoge.md#75-fahrzeuge-material-nachforderungen-bereitstellungsraum) | seitliche Fläche |
| `kraefte/MaterialAdhocDialog.tsx` | über gemeinsame Hülle | [16 §7.5](ansichten/16-dialoge.md#75-fahrzeuge-material-nachforderungen-bereitstellungsraum) | seitliche Fläche |
| `kraefte/MaterialAngabenModal.tsx` | über gemeinsame Hülle | [16 §7.5](ansichten/16-dialoge.md#75-fahrzeuge-material-nachforderungen-bereitstellungsraum) | an Ort und Stelle |
| `kraefte/MaterialAufteilenModal.tsx` | über gemeinsame Hülle | [16 §7.5](ansichten/16-dialoge.md#75-fahrzeuge-material-nachforderungen-bereitstellungsraum) | an Ort und Stelle |
| `kraefte/MaterialAusgabeModal.tsx` | über gemeinsame Hülle | [16 §7.5](ansichten/16-dialoge.md#75-fahrzeuge-material-nachforderungen-bereitstellungsraum) | an Ort und Stelle |
| `kraefte/MaterialHierherModal.tsx` | über gemeinsame Hülle | [16 §7.5](ansichten/16-dialoge.md#75-fahrzeuge-material-nachforderungen-bereitstellungsraum) | an Ort und Stelle |
| `kraefte/MaterialMengeModal.tsx` | über gemeinsame Hülle | [16 §7.5](ansichten/16-dialoge.md#75-fahrzeuge-material-nachforderungen-bereitstellungsraum) | an Ort und Stelle |
| `kraefte/OrtungKoppelnDialog.tsx` | über gemeinsame Hülle | [16 §7.5](ansichten/16-dialoge.md#75-fahrzeuge-material-nachforderungen-bereitstellungsraum) | an Ort und Stelle |
| `kraefte/PersonalDisponierenModal.tsx` | über gemeinsame Hülle | [16 §7.4](ansichten/16-dialoge.md#74-kräfte-und-einheiten) | seitliche Fläche |
| `kraefte/meldebild/RueckmeldungDialog.tsx` |  | [04 §7](ansichten/04-kraefte.md#7-kleine-vorgänge) | an Ort und Stelle: Zeile in der Akte |
| `kraefte/tafel/EinheitEntlassen.tsx` | Fenster | [16 §7.4](ansichten/16-dialoge.md#74-kräfte-und-einheiten) | weg |
| `kraefte/tafel/Fragezeile.tsx` | Schwebefläche | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `kraefte/tafel/ZielWahl.tsx` | Fenster | [16 §7.4](ansichten/16-dialoge.md#74-kräfte-und-einheiten) | an Ort und Stelle |
| `kraefte/tafel/useTafelUmgliedern.tsx` | Fenster | [16 §7.4](ansichten/16-dialoge.md#74-kräfte-und-einheiten) | an Ort und Stelle |
| `lageberichte/AbschnittUebernahme.tsx` | Fenster | [16 §7.1](ansichten/16-dialoge.md#71-führung-aufträge-befehle-berichte) | an Ort und Stelle |
| `lagebesprechung/LagebesprechungModal.tsx` | über gemeinsame Hülle | [16 §7.1](ansichten/16-dialoge.md#71-führung-aufträge-befehle-berichte) | seitliche Fläche |
| `meldungen/AuftragErteilenModal.tsx` | Fenster | [16 §7.1](ansichten/16-dialoge.md#71-führung-aufträge-befehle-berichte) | seitliche Fläche |
| `meldungen/AuftragVerknuepfenModal.tsx` | über gemeinsame Hülle | [16 §7.2](ansichten/16-dialoge.md#72-tagebuch-meldungen-lagemeldungen-chat-infotelefon) | an Ort und Stelle |
| `meldungen/LagerelevantModal.tsx` | über gemeinsame Hülle | [16 §7.2](ansichten/16-dialoge.md#72-tagebuch-meldungen-lagemeldungen-chat-infotelefon) | an Ort und Stelle |
| `meldungen/MeldungKarte.tsx` | Rückfrage, 2 Fenster | [16 §7.2](ansichten/16-dialoge.md#72-tagebuch-meldungen-lagemeldungen-chat-infotelefon), [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle, weg |
| `meldungen/MeldungVorschlaege.tsx` | 2 Rückfrage | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `nachforderungen/EinheitUebernahmeModal.tsx` | über gemeinsame Hülle | [16 §7.5](ansichten/16-dialoge.md#75-fahrzeuge-material-nachforderungen-bereitstellungsraum) | an Ort und Stelle |
| `nachforderungen/EintreffenModal.tsx` | über gemeinsame Hülle | [16 §7.5](ansichten/16-dialoge.md#75-fahrzeuge-material-nachforderungen-bereitstellungsraum) | an Ort und Stelle |
| `nachforderungen/MaterialUebernahmeModal.tsx` | über gemeinsame Hülle | [16 §7.5](ansichten/16-dialoge.md#75-fahrzeuge-material-nachforderungen-bereitstellungsraum) | an Ort und Stelle |
| `nachforderungen/PostenZuordnenModal.tsx` | über gemeinsame Hülle | [16 §7.5](ansichten/16-dialoge.md#75-fahrzeuge-material-nachforderungen-bereitstellungsraum) | an Ort und Stelle |
| `offline/OfflineRecoveryDrawer.tsx` | 5 Rückfrage, Schublade | [16 §7.16](ansichten/16-dialoge.md#716-rahmen-und-gemeinsame-hüllen), [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle, seitliche Fläche |
| `pages/BenutzerPage.tsx` | 5 Fenster | [16 §7.12](ansichten/16-dialoge.md#712-zugänge-mitglieder-geräte-anbindungen) | seitliche Fläche, an Ort und Stelle |
| `pages/DokumentePage.tsx` | Rückfrage, Fenster | [16 §7.3](ansichten/16-dialoge.md#73-einsatz-einsatzabschnitte-dokumente-planung), [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `pages/EinheitDetailPage.tsx` | Rückfrage, 2 Schublade | [16 §7.4](ansichten/16-dialoge.md#74-kräfte-und-einheiten), [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle, weg |
| `pages/EinsatzabschnittePage.tsx` | Fenster | [16 §7.3](ansichten/16-dialoge.md#73-einsatz-einsatzabschnitte-dokumente-planung) | an Ort und Stelle |
| `pages/EinsatzkraftPage.tsx` | Rückfrage | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `pages/FahrzeugePage.tsx` | Fenster | [16 §7.5](ansichten/16-dialoge.md#75-fahrzeuge-material-nachforderungen-bereitstellungsraum) | an Ort und Stelle |
| `pages/MaterialPage.tsx` | Fenster | [16 §7.5](ansichten/16-dialoge.md#75-fahrzeuge-material-nachforderungen-bereitstellungsraum) | an Ort und Stelle |
| `pages/MitgliederAbschnitt.tsx` | Rückfrage, Fenster | [16 §7.12](ansichten/16-dialoge.md#712-zugänge-mitglieder-geräte-anbindungen), [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `pages/NachforderungenPage.tsx` | 2 Fenster | [16 §7.5](ansichten/16-dialoge.md#75-fahrzeuge-material-nachforderungen-bereitstellungsraum) | an Ort und Stelle |
| `pages/PersonenDetailPage.tsx` | 2 Fenster | [16 §7.7](ansichten/16-dialoge.md#77-betroffene) | an Ort und Stelle |
| `pages/SchaedenDetailPage.tsx` | Rückfrage, Fenster | [16 §7.16](ansichten/16-dialoge.md#716-rahmen-und-gemeinsame-hüllen), [16 §7.8](ansichten/16-dialoge.md#78-hilfsstellen-evakuierung-betreuung-schäden-tiere) | an Ort und Stelle |
| `pages/TiereDetailPage.tsx` | Rückfrage, Fenster | [16 §7.16](ansichten/16-dialoge.md#716-rahmen-und-gemeinsame-hüllen), [16 §7.8](ansichten/16-dialoge.md#78-hilfsstellen-evakuierung-betreuung-schäden-tiere) | an Ort und Stelle |
| `pages/bereitstellungsraum/AbrufDialog.tsx` | über gemeinsame Hülle | [16 §7.5](ansichten/16-dialoge.md#75-fahrzeuge-material-nachforderungen-bereitstellungsraum) | an Ort und Stelle |
| `pages/bereitstellungsraum/BrAnlegenModal.tsx` | über gemeinsame Hülle | [16 §7.5](ansichten/16-dialoge.md#75-fahrzeuge-material-nachforderungen-bereitstellungsraum) | an Ort und Stelle |
| `pages/bereitstellungsraum/EintreffenDialog.tsx` | Fenster | [16 §7.5](ansichten/16-dialoge.md#75-fahrzeuge-material-nachforderungen-bereitstellungsraum) | an Ort und Stelle |
| `pages/bereitstellungsraum/VerlegenDialog.tsx` | über gemeinsame Hülle | [16 §7.5](ansichten/16-dialoge.md#75-fahrzeuge-material-nachforderungen-bereitstellungsraum) | an Ort und Stelle |
| `pages/einheit/EinheitUebernahme.tsx` | Rückfrage | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `pages/einheit/EinheitUebernahmeStorno.tsx` | Rückfrage | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `pages/einsatzabschnitte/AbschnittAnlegenModal.tsx` | über gemeinsame Hülle | [16 §7.3](ansichten/16-dialoge.md#73-einsatz-einsatzabschnitte-dokumente-planung) | an Ort und Stelle |
| `pages/einsatzabschnitte/VerschiebenDialog.tsx` | Fenster | [16 §7.3](ansichten/16-dialoge.md#73-einsatz-einsatzabschnitte-dokumente-planung) | an Ort und Stelle |
| `pages/einsatzdaten/EinsatzAbschlussDialog.tsx` | über gemeinsame Hülle | [16 §7.3](ansichten/16-dialoge.md#73-einsatz-einsatzabschnitte-dokumente-planung) | Schritt in der Seite |
| `pages/einsatzdaten/EinsatzWiedereroeffnenDialog.tsx` | über gemeinsame Hülle | [16 §7.3](ansichten/16-dialoge.md#73-einsatz-einsatzabschnitte-dokumente-planung) | an Ort und Stelle |
| `pages/einstellungen/AdapterAnsicht.tsx` | 3 Fenster | [16 §7.12](ansichten/16-dialoge.md#712-zugänge-mitglieder-geräte-anbindungen) | an Ort und Stelle |
| `pages/einstellungen/AnbindungDialoge.tsx` | 2 Fenster | [16 §7.12](ansichten/16-dialoge.md#712-zugänge-mitglieder-geräte-anbindungen) | an Ort und Stelle |
| `pages/einstellungen/AnbindungWebhook.tsx` | 2 Fenster | [16 §7.12](ansichten/16-dialoge.md#712-zugänge-mitglieder-geräte-anbindungen) | an Ort und Stelle |
| `pages/einstellungen/ArchivSchluessel.tsx` | Fenster | [16 §7.12](ansichten/16-dialoge.md#712-zugänge-mitglieder-geräte-anbindungen) | an Ort und Stelle |
| `pages/einstellungen/EinsatzDefaults.tsx` | 2 Fenster | [16 §7.12](ansichten/16-dialoge.md#712-zugänge-mitglieder-geräte-anbindungen) | an Ort und Stelle |
| `pages/einstellungen/EinsatzGeraete.tsx` | 2 Fenster | [16 §7.12](ansichten/16-dialoge.md#712-zugänge-mitglieder-geräte-anbindungen) | an Ort und Stelle |
| `pages/einstellungen/EinsatzHelfer.tsx` | Rückfrage, 3 Fenster | [16 §7.12](ansichten/16-dialoge.md#712-zugänge-mitglieder-geräte-anbindungen) | an Ort und Stelle |
| `pages/einstellungen/EinsatzLagebildExtern.tsx` | 2 Fenster | [16 §7.12](ansichten/16-dialoge.md#712-zugänge-mitglieder-geräte-anbindungen) | an Ort und Stelle |
| `pages/einstellungen/EinwurfZugaenge.tsx` | 2 Fenster | [16 §7.12](ansichten/16-dialoge.md#712-zugänge-mitglieder-geräte-anbindungen) | an Ort und Stelle |
| `pages/einstellungen/HelferAlarmDialog.tsx` | Fenster | [16 §7.12](ansichten/16-dialoge.md#712-zugänge-mitglieder-geräte-anbindungen) | seitliche Fläche |
| `pages/einstellungen/HelferAlarmPaneel.tsx` | Rückfrage | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `pages/einstellungen/HelferBestaetigenDialog.tsx` | über gemeinsame Hülle | [16 §7.12](ansichten/16-dialoge.md#712-zugänge-mitglieder-geräte-anbindungen) | seitliche Fläche |
| `pages/einstellungen/PegelPrognoseModal.tsx` | über gemeinsame Hülle | [16 §7.9](ansichten/16-dialoge.md#79-lagekarte-skizzen-gefahren-wetter) | an Ort und Stelle |
| `pages/lagekarte/AnsichtSwitcher.tsx` | 2 Fenster | [16 §7.9](ansichten/16-dialoge.md#79-lagekarte-skizzen-gefahren-wetter) | an Ort und Stelle |
| `pages/lagekarte/DrohnenVideoFenster.tsx` |  | [10 §4](ansichten/10-karte.md#4-ebenen-und-ansichten) | bleibt |
| `pages/lagekarte/Ebenenbaum.tsx` | Fenster | [16 §7.9](ansichten/16-dialoge.md#79-lagekarte-skizzen-gefahren-wetter) | an Ort und Stelle |
| `pages/lagekarte/EigenesZeichenDialog.tsx` | Fenster | [16 §7.9](ansichten/16-dialoge.md#79-lagekarte-skizzen-gefahren-wetter) | seitliche Fläche |
| `pages/lagekarte/FachebenenInspector.tsx` |  | [10 §3](ansichten/10-karte.md#3-auswahl-die-kurze-akte) | seitliche Fläche: kurze Akte im Feld rechts, Zeile nachgetragen |
| `pages/lagekarte/FreiesZeichenInspector.tsx` | Rückfrage | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `pages/lagekarte/FremdebeneDialog.tsx` | über gemeinsame Hülle | [16 §7.9](ansichten/16-dialoge.md#79-lagekarte-skizzen-gefahren-wetter) | seitliche Fläche |
| `pages/lagekarte/FremdebeneUebernehmenDialog.tsx` | Fenster | [16 §7.9](ansichten/16-dialoge.md#79-lagekarte-skizzen-gefahren-wetter) | an Ort und Stelle |
| `pages/lagekarte/FremdebenenZeilen.tsx` | 3 Fenster | [16 §7.9](ansichten/16-dialoge.md#79-lagekarte-skizzen-gefahren-wetter) | an Ort und Stelle |
| `pages/lagekarte/Inspector.tsx` | Rückfrage | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `pages/lagekarte/KartenUeberlagerung.tsx` | Schwebefläche | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `pages/lagekarte/LageplanAnlageDialog.tsx` | Fenster | [16 §7.9](ansichten/16-dialoge.md#79-lagekarte-skizzen-gefahren-wetter) | seitliche Fläche |
| `pages/lagekarte/ZonenInspector.tsx` | Rückfrage | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `pages/schaeden/SchadenErfassenModal.tsx` | über gemeinsame Hülle | [16 §7.8](ansichten/16-dialoge.md#78-hilfsstellen-evakuierung-betreuung-schäden-tiere) | seitliche Fläche |
| `pages/uhs/UhsAnlegenModal.tsx` | über gemeinsame Hülle | [16 §7.8](ansichten/16-dialoge.md#78-hilfsstellen-evakuierung-betreuung-schäden-tiere) | seitliche Fläche |
| `pages/uhs/UhsDetailPage.tsx` | 2 Fenster | [16 §7.8](ansichten/16-dialoge.md#78-hilfsstellen-evakuierung-betreuung-schäden-tiere) | an Ort und Stelle |
| `pages/uhs/UhsPlanPaneel.tsx` | Rückfrage | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `personen/AbgleichVorschlagModal.tsx` | Fenster | [16 §7.7](ansichten/16-dialoge.md#77-betroffene) | an Ort und Stelle |
| `personen/BetroffenenSeitenleiste.tsx` |  | [07 §1](ansichten/07-betroffene.md#1-betroffene-liste) | weg: Seitenleiste entfällt, Fragen und Seitenblick ersetzen sie |
| `personen/LeichterFallModal.tsx` | über gemeinsame Hülle | [16 §7.7](ansichten/16-dialoge.md#77-betroffene) | seitliche Fläche |
| `personen/ListenzugriffeDrawer.tsx` | Schublade | [16 §7.7](ansichten/16-dialoge.md#77-betroffene) | Schritt in der Seite |
| `personen/PassListeDialog.tsx` | Fenster | [16 §7.7](ansichten/16-dialoge.md#77-betroffene) | Schritt in der Seite |
| `personen/PatientenkopfPaneele.tsx` | Rückfrage | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `personen/PersonDetailDrawer.tsx` | Schublade | [16 §7.7](ansichten/16-dialoge.md#77-betroffene) | weg |
| `personen/PersonErfassungModal.tsx` | über gemeinsame Hülle | [16 §7.7](ansichten/16-dialoge.md#77-betroffene) | seitliche Fläche |
| `personen/SichtungDialog.tsx` | über gemeinsame Hülle | [16 §7.7](ansichten/16-dialoge.md#77-betroffene) | an Ort und Stelle |
| `personen/ZeilenSichtung.tsx` | Schwebefläche | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `personen/ZuweisungsDialoge.tsx` | über gemeinsame Hülle | [16 §7.7](ansichten/16-dialoge.md#77-betroffene) | an Ort und Stelle |
| `planung/PlanungAnlegenDialog.tsx` | über gemeinsame Hülle | [16 §7.3](ansichten/16-dialoge.md#73-einsatz-einsatzabschnitte-dokumente-planung) | seitliche Fläche |
| `planung/PlanungKopieDialog.tsx` | über gemeinsame Hülle | [16 §7.3](ansichten/16-dialoge.md#73-einsatz-einsatzabschnitte-dokumente-planung) | seitliche Fläche |
| `planung/PlanungPage.tsx` | Fenster | [16 §7.3](ansichten/16-dialoge.md#73-einsatz-einsatzabschnitte-dokumente-planung) | an Ort und Stelle |
| `planung/PlanungPostenDialog.tsx` | über gemeinsame Hülle | [16 §7.3](ansichten/16-dialoge.md#73-einsatz-einsatzabschnitte-dokumente-planung) | an Ort und Stelle |
| `planung/PlanungPostenListe.tsx` | Fenster | [16 §7.3](ansichten/16-dialoge.md#73-einsatz-einsatzabschnitte-dokumente-planung) | an Ort und Stelle |
| `planung/PlanungUebernahmeDialog.tsx` | Fenster | [16 §7.3](ansichten/16-dialoge.md#73-einsatz-einsatzabschnitte-dokumente-planung) | Schritt in der Seite |
| `programmpunkt/AblaufPaneel.tsx` | Rückfrage | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `stammdaten/EinheitVorlageFormModal.tsx` | über gemeinsame Hülle | [16 §7.11](ansichten/16-dialoge.md#711-stammdaten-karten-und-organisation) | seitliche Fläche |
| `stammdaten/EinsatzVorlageFormModal.tsx` | über gemeinsame Hülle | [16 §7.11](ansichten/16-dialoge.md#711-stammdaten-karten-und-organisation) | seitliche Fläche |
| `stammdaten/EinsatzVorlagenTab.tsx` | Rückfrage | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `stammdaten/EtbBausteinFormModal.tsx` | über gemeinsame Hülle | [16 §7.11](ansichten/16-dialoge.md#711-stammdaten-karten-und-organisation) | seitliche Fläche |
| `stammdaten/EtbBausteineTab.tsx` | Rückfrage | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | weg |
| `stammdaten/ExterneStelleFormModal.tsx` | über gemeinsame Hülle | [16 §7.11](ansichten/16-dialoge.md#711-stammdaten-karten-und-organisation) | seitliche Fläche |
| `stammdaten/ExterneStellenTab.tsx` | Fenster | [16 §7.11](ansichten/16-dialoge.md#711-stammdaten-karten-und-organisation) | weg |
| `stammdaten/FahrzeugFormModal.tsx` | über gemeinsame Hülle | [16 §7.11](ansichten/16-dialoge.md#711-stammdaten-karten-und-organisation) | seitliche Fläche |
| `stammdaten/HelferGeraeteTab.tsx` | 3 Fenster | [16 §7.11](ansichten/16-dialoge.md#711-stammdaten-karten-und-organisation) | an Ort und Stelle, Schritt in der Seite |
| `stammdaten/HelferGruppenPaneel.tsx` | 2 Fenster | [16 §7.11](ansichten/16-dialoge.md#711-stammdaten-karten-und-organisation) | an Ort und Stelle |
| `stammdaten/KatalogVerwaltung.tsx` | Rückfrage | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | weg |
| `stammdaten/MahlzeitDialog.tsx` | über gemeinsame Hülle | [16 §7.11](ansichten/16-dialoge.md#711-stammdaten-karten-und-organisation) | seitliche Fläche |
| `stammdaten/MaterialFormModal.tsx` | über gemeinsame Hülle | [16 §7.11](ansichten/16-dialoge.md#711-stammdaten-karten-und-organisation) | seitliche Fläche |
| `stammdaten/OrganisationTab.tsx` | Fenster | [16 §7.11](ansichten/16-dialoge.md#711-stammdaten-karten-und-organisation) | an Ort und Stelle |
| `stammdaten/PersonalFormModal.tsx` | über gemeinsame Hülle | [16 §7.11](ansichten/16-dialoge.md#711-stammdaten-karten-und-organisation) | seitliche Fläche |
| `stammdaten/SchichtmodelleTab.tsx` | Fenster | [16 §7.11](ansichten/16-dialoge.md#711-stammdaten-karten-und-organisation) | an Ort und Stelle |
| `stammdaten/SprechgruppeFormModal.tsx` | über gemeinsame Hülle | [16 §7.11](ansichten/16-dialoge.md#711-stammdaten-karten-und-organisation) | seitliche Fläche |
| `stammdaten/SprechgruppenTab.tsx` | Fenster | [16 §7.11](ansichten/16-dialoge.md#711-stammdaten-karten-und-organisation) | weg |
| `stammdaten/StammdatenEinlesen.tsx` | Fenster | [16 §7.11](ansichten/16-dialoge.md#711-stammdaten-karten-und-organisation) | Schritt in der Seite |
| `stammdaten/StichworteTab.tsx` | Rückfrage | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `stammdaten/ZeichenBegriffFormModal.tsx` | über gemeinsame Hülle | [16 §7.11](ansichten/16-dialoge.md#711-stammdaten-karten-und-organisation) | seitliche Fläche |
| `stammdaten/ZeichenBegriffeTab.tsx` | Rückfrage | [16 §8](ansichten/16-dialoge.md#8-kleine-rückfragen-und-schwebeflächen) | an Ort und Stelle |
| `verpflegung/StelleDialog.tsx` | über gemeinsame Hülle | [16 §7.6](ansichten/16-dialoge.md#76-ablösung-schichtplan-verpflegung) | seitliche Fläche |
| `verpflegung/VerpflegungDialoge.tsx` | Fenster | [16 §7.6](ansichten/16-dialoge.md#76-ablösung-schichtplan-verpflegung) | an Ort und Stelle |

## 7. Regeln

786 Blöcke. 39 haben keine eigene Fundstelle: Zwischenüberschriften, Tabellenköpfe und Sätze wie „Gilt für …“ oder „Herleitung: …“. Sie tragen keine Regel. Die Zeilenbereiche in `regeln/` sind teils grob: `kraefte` 12–68 und `offline` 206–268 sind je in einem Stück beurteilt.

| Regeldatei | Abschnitt | Zeilen | Beurteilt in | Blöcke | ohne Fundstelle |
| --- | --- | --- | --- | --- | --- |
| `frontend/AGENTS.md` | Frontend — Gestaltungssprache Neuentwurf „Instrumententafel“ (22.09.2026) | 7–473 | [a](regeln/a-gestaltungssprache.md) | 42 |  |
| `frontend/AGENTS.md` | Frontend — Verwaltung: Einstieg (LLH-1820) | 474–487 | [a](regeln/a-gestaltungssprache.md) | 4 | 1 |
| `frontend/AGENTS.md` | Frontend — Bausteinwahl (wann nehme ich was) | 488–565 | [b](regeln/b-bausteine-und-formen.md) | 69 | 5 |
| `frontend/AGENTS.md` | Frontend — UI-Form-Leitlinie (Drawer-Nutzung) | 566–888 | [b](regeln/b-bausteine-und-formen.md) | 48 | 3 |
| `frontend/AGENTS.md` | Frontend — Bedien-Leitlinie (Einsatzkontexte) | 889–1886 | [b](regeln/b-bausteine-und-formen.md), [c](regeln/c-bedienung-1.md), [d](regeln/d-bedienung-2.md), [e](regeln/e-erfassung-und-rest.md) | 134 | 11 |
| `frontend/AGENTS.md` | Frontend — Wetter & Pegel (LLH-2421) | 1887–1948 | [e](regeln/e-erfassung-und-rest.md) | 12 |  |
| `frontend/AGENTS.md` | Frontend — Keine Arbeitsplatzachse (LFH-456) | 1949–1982 | [e](regeln/e-erfassung-und-rest.md) | 5 |  |
| `frontend/AGENTS.md` | Frontend — Erfassungs-Norm (LFH-332/B4) | 1983–2138 | [e](regeln/e-erfassung-und-rest.md) | 27 |  |
| `frontend/AGENTS.md` | Frontend — Druck (LFH-71/LFH-22) | 2139–2143 | [e](regeln/e-erfassung-und-rest.md) | 1 |  |
| `frontend/AGENTS.md` | Frontend — Deeplink-Muster (Route vs. Query-Param) | 2144–2257 | [e](regeln/e-erfassung-und-rest.md) | 14 |  |
| `frontend/AGENTS.md` | Frontend — Query-Key-Registry (LFH-122/307/312) | 2258–2328 | [e](regeln/e-erfassung-und-rest.md) | 14 |  |
| `frontend/AGENTS.md` | Frontend — Lint-Disziplin | 2329–2348 | [g](regeln/g-entscheidungen-und-waechter.md) | 5 |  |
| `frontend/AGENTS.md` | Frontend — Typecheck mit TypeScript 7 (LLH-2020) | 2349–2355 | [g](regeln/g-entscheidungen-und-waechter.md) | 1 |  |
| `frontend/AGENTS.md` | Frontend — Browserspeicher (LFH-942) | 2356–2373 | [e](regeln/e-erfassung-und-rest.md) | 5 |  |
| `frontend/AGENTS.md` | Sitzung über mehrere Tabs (LFH-387) | 2374–2378 | [e](regeln/e-erfassung-und-rest.md) | 1 |  |
| `frontend/e2e/AGENTS.md` | (Anfang) | 1–182 | [g](regeln/g-entscheidungen-und-waechter.md) | 31 | 1 |
| `frontend/src/auth/AGENTS.md` | (Anfang) | 1–38 | [f](regeln/f-bereiche.md) | 6 | 1 |
| `frontend/src/auth/AGENTS.md` | Sitzung beendet im Betrieb (LLH-1770) | 39–70 | [f](regeln/f-bereiche.md) | 7 | 1 |
| `frontend/src/auth/AGENTS.md` | Sitzungen beenden (LFH-1092) | 71–94 | [f](regeln/f-bereiche.md) | 5 |  |
| `frontend/src/auth/AGENTS.md` | Anmeldung endet: Vorwarnung und Erneuern (LLH-2322) | 95–115 | [f](regeln/f-bereiche.md) | 5 |  |
| `frontend/src/auth/AGENTS.md` | Einmalpasswort mit Änderungszwang (LFH-1121) | 116–130 | [f](regeln/f-bereiche.md) | 4 |  |
| `frontend/src/auth/AGENTS.md` | Bestätigungsfenster (LLH-2174) | 131–152 | [f](regeln/f-bereiche.md) | 5 | 1 |
| `frontend/src/betreuung/AGENTS.md` | (Anfang) | 1–287 | [f](regeln/f-bereiche.md) | 16 | 1 |
| `frontend/src/command-palette/AGENTS.md` | (Anfang) | 1–90 | [f](regeln/f-bereiche.md) | 14 | 1 |
| `frontend/src/druck/AGENTS.md` | (Anfang) | 1–247 | [f](regeln/f-bereiche.md) | 30 | 1 |
| `frontend/src/entwurf/AGENTS.md` | (Anfang) | 1–112 | [f](regeln/f-bereiche.md) | 17 | 1 |
| `frontend/src/etb/AGENTS.md` | (Anfang) | 1–345 | [e](regeln/e-erfassung-und-rest.md) | 37 | 1 |
| `frontend/src/fernmeldewesen/AGENTS.md` | (Anfang) | 1–254 | [f](regeln/f-bereiche.md) | 12 | 1 |
| `frontend/src/fuehrung/AGENTS.md` | (Anfang) | 1–42 | [f](regeln/f-bereiche.md) | 3 | 1 |
| `frontend/src/geraet/AGENTS.md` | (Anfang) | 1–351 | [f](regeln/f-bereiche.md) | 21 | 1 |
| `frontend/src/infotelefon/AGENTS.md` | (Anfang) | 1–78 | [f](regeln/f-bereiche.md) | 7 | 1 |
| `frontend/src/karte/AGENTS.md` | (Anfang) | 1–6 | [e](regeln/e-erfassung-und-rest.md) | 1 |  |
| `frontend/src/kraefte/AGENTS.md` | (Anfang) | 1–352 | [f](regeln/f-bereiche.md) | 14 | 1 |
| `frontend/src/lagebesprechung/AGENTS.md` | (Anfang) | 1–54 | [f](regeln/f-bereiche.md) | 6 | 1 |
| `frontend/src/offline/AGENTS.md` | (Anfang) | 1–205 | [f](regeln/f-bereiche.md) | 26 | 1 |
| `frontend/src/offline/AGENTS.md` | Räumen nach einer Schwärzung (LFH-996) | 206–222 | [f](regeln/f-bereiche.md) | 5 |  |
| `frontend/src/offline/AGENTS.md` | Gerätedaten beim Abmelden (LFH-767) | 223–269 | [f](regeln/f-bereiche.md) | 9 |  |
| `frontend/src/offline/AGENTS.md` | Instanzbindung (LLH-2205, LLH-2378, ADR-0179) | 270–305 | [f](regeln/f-bereiche.md) | 6 |  |
| `frontend/src/offline/AGENTS.md` | Schreiben ohne Netz (LFH-705) | 306–450 | [f](regeln/f-bereiche.md) | 18 |  |
| `frontend/src/offline/AGENTS.md` | Anträge am Spiegel (LLH-1492) | 451–504 | [f](regeln/f-bereiche.md) | 8 | 1 |
| `frontend/src/pages/lagekarte/AGENTS.md` | (Anfang) | 1–493 | [e](regeln/e-erfassung-und-rest.md) | 56 | 1 |
| `frontend/src/personen/AGENTS.md` | (Anfang) | 1–288 | [f](regeln/f-bereiche.md) | 35 | 1 |

## 8. Lücken

### Gefunden und geschlossen

| Lücke | Woran es fehlte | Entwurf |
| --- | --- | --- |
| Helfer alarmieren | 03 und 15 schicken den Alarm nach „Kräfte“, 04 hatte keine Zeile dazu; 16 kannte nur das Fenster | neu: [04 §8](ansichten/04-kraefte.md#8-helfer-alarmieren) |
| Eigene Seiten der Hüllen (Desktop, iOS, Android) | In keiner Ansicht entworfen. Am iPhone führt ein Knopf von 18 px Breite zur Serverliste (`ios/App/Seiten/RootView.swift:124`) | neu: [15 §13](ansichten/15-rahmen.md#13-eigene-seiten-der-app-hüllen-server-wählen-verbindung-updates) |
| Jemand anderes ändert dieselbe Angabe (MP4) | In keiner Ansicht genannt, nur in `regeln/`. Heute an drei Stellen (`live/praesenz.ts`) | ergänzt: „Gerade in Arbeit“ in [16 §4](ansichten/16-dialoge.md#4-was-für-alle-flächen-gilt) |
| Pegel auf der Karte als maßgeblich festlegen | Die Tabelle sagte „erste Handlung: keine“, die App kann es (`pages/lagekarte/FachebenenInspector.tsx:261`) | ergänzt: [10 §3](ansichten/10-karte.md#3-auswahl-die-kurze-akte) |
| Vollmeldung einer amtlichen Warnung | Der Verweis auf warnung.bund.de fehlte; er ist eine Auflage (`docs/fachebenen-quellen.md`) | ergänzt: [10 §3](ansichten/10-karte.md#3-auswahl-die-kurze-akte) |
| Abgerufene Personaldaten zum Prüfen | Stand und Adapter nannten ihn, die Personalliste und der Weg dorthin nicht (`stammdaten/PersonalTab.tsx:203`) | ergänzt: [14 §2a](ansichten/14-verwaltung.md#2a-einlesen-und-prüfen) |
| Regeln zu Live-Daten, Storno, Präsenz, Lagebild ohne Netz (`frontend/AGENTS.md:2139-2142, 2258-2327, 2374-2377`) | Kein Paket hatte sie beurteilt | neu: [e §13](regeln/e-erfassung-und-rest.md#13-nachtrag-live-daten-druck-mehrere-tabs) |
| Regeln zu e2e, Lint, Typprüfung (`frontend/e2e/AGENTS.md`, `frontend/AGENTS.md:2329-2354`) | Kein Paket hatte sie beurteilt | neu: [g §7](regeln/g-entscheidungen-und-waechter.md#7-nachtrag-e2e-regeln-lint-typprüfung) |

Dazu fehlte in 14 §4a die Zeile mit der Form; sie steht jetzt da.

### Offen

**Kein Bild der heutigen Ansicht im Rundgang.** Der Entwurf stützt sich dort auf Code oder auf Bilder der Anwenderdoku.

- Geräteansichten: alle 25 Adressen unter `/geraet/`. Bilder der wichtigsten liegen unter `docs/anwender/bilder/geraet-*` und `lagemonitor`.
- Weitere 20: `/login`, `/hilfe/:kapitel`, `/helfer-org`, `/app-anmeldung`, `/karte/skizzen/:skizzeId`, `/planungen/:planungId`, `/planungen/:planungId/karte`, `/planungen/:planungId/druck`, `/admin/aufbewahrung/:einsatzId`, `/admin/einstellungen/anbindungen/:zugangId`, `/admin/einstellungen/anbindungen/adapter/:adapterId`, `/einsaetze/:id/einheiten/aus-vorlage/:vorlageId`, `/einsaetze/:id/personen/pass-druck`, `/einsaetze/:id/personen/anmeldung-druck`, `/einsaetze/:id/tiere/druck`, `/einsaetze/:id/schaeden/druck`, `/einsaetze/:id/verpflegung/aus-vorlage`, `/einsaetze/:id/personen/:personId/druck`, `/einsaetze/:id/betreuung/:stelleId/unterkunft`, `/einsaetze/:id/betreuung/:stelleId/registrierliste/druck`.
- Nur am Führungswagen, nicht am Handy: `/admin/stammdaten/einheiten/:vorlageId`. Der Lauf am Handy ist an dieser Stelle abgebrochen (`rundgang/index.tsv`).
- Aus der Anwenderdoku gibt es davon Anmelden, Planung, „Tag aus Vorlage“ und „Aus Vorlage bilden“. Kein Bild gefunden für Unterkunft planen, Registrierliste, PASS- und Anmeldedruck, Personenblatt, Skizze, Archivakte und Helfer-Weiche der Organisation.

**Nur in Umrissen entworfen.**

- **Helfer-Apps:** 13 §14 legt Farbe, Schrift, Tasten und zwei Änderungen am Aufbau fest. Die 16 Dateien unter `ios/Helfer/App/Seiten/` sind nicht einzeln entworfen, so gewollt.
- **Hüllen-Apps:** Der neue Weg „Server wechseln“ im Ich-Menü braucht einen Befehl in der Brücke, den es nicht gibt.
- **Präsenz in jeder Akte** braucht je Sache eine Feldliste am Server (ADR-0074).

**Vier Seiten passen nicht glatt in die zwölf Formen.** Ausgabe (Zählfläche), Tag aus Vorlage (Zustand eines Plans), Unterkunft planen (Erfassung mit Ergebnis), Fernmeldeskizze (Zeichenfläche). Dazu nennen 01 und 16 eine fehlende Form „Schritte“. In den Tabellen steht die nächstliegende Form.

### Widersprüche zwischen den Dateien

| Nr. | Widerspruch | Vorschlag |
| --- | --- | --- |
| 1 | Rot an unumkehrbaren Tasten: 01 (§6) und 10 (§3) ja, 13, 14 und 16 nein | nein (LL6). Zweite Handlung, die Tat und Sache nennt |
| 2 | Konto deaktivieren: 14 (§5) „wirkt sofort“, 16 (§7.12) zweite Handlung | 16 folgen, die beendeten Anmeldungen kommen nicht zurück |
| 3 | Helfer alarmieren im Kopf: 03 (§8) behält den Knopf, 15 (§1) streicht ihn | streichen. Kräfte und Suche reichen, der Kopf ist am Tablet zu eng |
| 4 | Aufnahme: 07 (§4) eine Taste, 13 (§3) zwei | eine helle Taste „Aufnehmen“, „dann nächster“ als gewöhnliche Taste daneben; 07 übernimmt das |
| 5 | „Gesehen“ je Person (15 §5), „Ich übernehme das“ je Stelle (01) | beide Wörter behalten, „Gesehen“ nur am Alarm; das Blatt zeigt, wer übernommen hat |
| 6 | Gefahrengebiet „niedrig“: farblos in 09 (§1), gelb auf der Karte in 10 | Ausnahme behalten und in 09 nennen: Farblos ist auf der Karte die Absperrung. Immer mit Wort |
| 7 | „Umrandet“ heißt quittiert, „hoch“ oder erwartet (`regeln/a-gestaltungssprache.md:43`) | nie ohne Wort. Bei Gefahren trägt zusätzlich ein eigenes Zeichen die Stufe |
| 8 | Der Prototyp dunkelt nachts Sichtungsfarben und Zeichen ab (`app.css:57`), die Regeln verbieten es (FS1, FS4) | Filter streichen, Nacht über den Grund |
| 9 | Betreuungsstelle: 13 (§6) kennt drei Führungsarten, der Code nur gezählt und namentlich (08, Gegenprüfung) | zwei Arten wie im Code; „nach Haushalten“ ist eine Sicht der namentlichen Liste |
| 10 | Fehlende Formen: Schritte, Zählfläche, Zeichenfläche, Erfassung mit Ergebnis | zwei neue Formen, „Schritte“ und „Zählfläche“; die übrigen als Spielart |
| 11 | Form Handlung mit Akte daneben (04, 12) gegen „genau eine Form je Ansicht“ | eine Hauptform, dazu zwei erlaubte Anbauten: Handlungszeile und Akte daneben |

## Nicht geprüft

- Ob ein Urteil fachlich stimmt. Dieser Abgleich zählt nur, ob es eines gibt.
- Fenster ohne eigenes `Modal`, `Drawer`, `Popconfirm`, `modal.confirm` oder `Popover`: Menüs, Auswahllisten und Tooltips. `16-dialoge.md` (Abschnitt 8) und `regeln/c-bedienung-1.md` behandeln sie als Bausteine.
- Die Bilder des Rundgangs wurden nur nach Adresse gezählt, nicht noch einmal angesehen.
- Regeln außerhalb von `frontend/` (Backend, Hüllen, Doku, Website) gehören nicht zu diesem Auftrag. `regeln/g-…` nennt die Entscheidungen, die nur nach dem Titel eingeordnet sind.
- Keine App, kein Test und keine Hülle wurde gestartet.
