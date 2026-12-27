---
titel: Geräte koppeln
gruppen: [fuehrung, geraete]
reihenfolge: 700
quellen: [frontend/src/pages/einstellungen/EinsatzGeraete.tsx, frontend/src/pages/einstellungen/geraeteKern.ts, frontend/src/geraet/stellenName.ts, crates/lifeline-fachmodule/src/geraet/mod.rs, crates/lifeline-fachmodule/src/geraet/stelle.rs, crates/lifeline-fachmodule/src/geraet/repo.rs, crates/lifeline-fachmodule/src/geraet/ablauf.rs, src/routes/geraet.rs, src/routes/einsatz.rs, src/routes/einsatzabschnitt.rs, frontend/src/geraet/GeraeteKopf.tsx, crates/lifeline-fachmodule/src/benachrichtigung/text.rs, frontend/src/offline/lagebildStart.ts]
---

## Überblick

Tablets, Laptops und Monitore an einer Stelle arbeiten ohne persönliches Konto: Die
Einsatzverwaltung **koppelt** sie mit dem Einsatz. Ein gekoppeltes Gerät zeigt nur eine
**Ansicht**, etwa die Patientenliste einer Unfallhilfsstelle oder das Großbild für die Führungsstelle, und
nur in diesem einen Einsatz.

Die Einsatzverwaltung verwaltet alle Kopplungen in den Einstellungen des Einsatzes unter „Geräte“:
koppeln, einen neuen Code ausstellen, verlängern und widerrufen. Was die einzelnen Ansichten am
Gerät zeigen, steht in den Kapiteln [Gerät bedienen](geraet-bedienen.md),
[UHS-Tablet und UHS-Laptop](geraet-uhs.md), [Betreuungsstelle](geraet-betreuungsstelle.md),
[Bereitstellungsraum](geraet-bereitstellungsraum.md),
[Einsatzabschnitt](geraet-einsatzabschnitt.md), [Einheit](geraet-einheit.md),
[Verpflegung](geraet-verpflegung.md) und
[Lagemonitor](lagemonitor.md). Auf derselben Seite stehen die Bereiche für die Helfer-App:
[Helfer anmelden](helfer-anmelden.md) und [Helfer alarmieren](helfer-alarmieren.md).

## Abläufe

### Gerät koppeln

Für die Einsatzverwaltung:

1. In den Einstellungen des Einsatzes „Geräte“ öffnen und „Gerät koppeln“ wählen.
2. „Ansicht“, bei Bedarf die Stelle und die „Gerätebezeichnung“ angeben und „Koppeln“ wählen. Die
   Maske im Einzelnen zeigt [Anmelden und Abmelden](anmelden-abmelden.md), Ablauf „Ein Gerät
   koppeln“.
3. Der Dialog „Code für …“ zeigt den Code als QR-Code und als Text, darunter die Adresse der Seite
   „Gerät koppeln“.

   ![Dialog „Code für Gesamtschule · Tablet Aula“ mit QR-Code, Kopplungscode in zwei Vierergruppen und der Adresse der Seite „Gerät koppeln“](../bilder/geraete-koppeln/kopplungscode.png)

4. Am Gerät den QR-Code scannen oder den Code eingeben (siehe
   [Gerät bedienen](geraet-bedienen.md)), dann hier „Fertig“ wählen.

Bis das Gerät den Code eingelöst hat, steht es in der Liste als „wartet auf Gerät“, danach als
„gekoppelt“.

### Verpflegungsgerät an eine Verpflegungsstelle koppeln

Für die Einsatzverwaltung:

1. „Gerät koppeln“ wählen und unter „Ansicht“ „Verpflegung“ wählen.
2. Unter „Verpflegungsstelle“ die Stelle wählen, an der das Gerät steht. Vorgabe ist „ohne Stelle
   (einsatzweit)“; dann sieht das Gerät alle Zeitfenster und Stellen des Einsatzes.

   ![Maske „Gerät koppeln“ mit der Ansicht „Verpflegung“, der Verpflegungsstelle „Feldküche Gesamtschule“ und der Gerätebezeichnung „Tresen“](../bilder/geraete-koppeln/verpflegungsstelle.png)

3. Die „Gerätebezeichnung“ angeben und „Koppeln“ wählen. Das Gerät heißt danach mit der Stelle,
   etwa „Feldküche Gesamtschule · Tresen“.

### Kopplungen im Blick behalten

Für die Einsatzverwaltung:

1. In den Einstellungen des Einsatzes „Geräte“ öffnen.
2. Die Liste „Gekoppelte Geräte“ nennt je Gerät Stelle und Gerätebezeichnung, darunter Ansicht,
   Zustand, das Ende der Kopplung („bis …“), den letzten Zugriff („zuletzt …“) und wer die
   Kopplung angelegt hat. Bei einer widerrufenen steht, wer sie wann widerrufen hat.

   ![Liste „Gekoppelte Geräte“ mit vier Geräten: widerrufen, wartet auf Gerät und zweimal gekoppelt](../bilder/geraete-koppeln/geraeteliste.png)

### Kopplung verlängern

Für die Einsatzverwaltung:

1. In der Liste beim Gerät das Aktionsmenü öffnen und „Verlängern …“ wählen.
2. Unter „Neues Ende“ den Zeitpunkt eintragen. Vorbelegt sind 24 Stunden ab jetzt; höchstens
   72 Stunden ab jetzt sind möglich.

   ![Dialog „Verlängern — Turnhalle Musterstadt · Tablet Aufnahme“ mit dem Feld „Neues Ende“](../bilder/geraete-koppeln/verlaengern.png)

3. „Verlängern“ wählen.

Am Gerät steht die Restzeit der Kopplung in der Kopfzeile („Kopplung noch 5 h“); in der letzten
Stunde davor zählt sie in Minuten und ist hervorgehoben. Zu Beginn dieser Stunde bekommt die
Einsatzverwaltung den Hinweis „Kopplung läuft ab“ mit der Gerätebezeichnung; „Öffnen“ führt in diese
Liste zum Gerät und öffnet „Verlängern“. Ist die Kopplung inzwischen beendet, ist nur ihre Zeile
hervorgehoben (Hintergrund, „Fristen“).

### Neuen Code ausstellen

Wenn ein Gerät getauscht wird oder der erste Code verfallen ist, für die Einsatzverwaltung:

1. In der Liste beim Gerät das Aktionsmenü öffnen.

   ![Geöffnetes Aktionsmenü mit „Neuen Code ausstellen“, „Verlängern …“ und rot „Widerrufen …“](../bilder/geraete-koppeln/aktionen.png)

2. „Neuen Code ausstellen“ wählen. Der Dialog „Code für …“ zeigt den neuen Code.
3. Den Code am neuen Gerät einlösen.

Der neue Code ersetzt den alten. Sobald er eingelöst ist, endet jede bisherige Anmeldung dieser
Kopplung; das alte Gerät ist dann draußen.

### Kopplung widerrufen

Für die Einsatzverwaltung:

1. In der Liste beim Gerät das Aktionsmenü öffnen und „Widerrufen …“ wählen.
2. Die Rückfrage „… widerrufen?“ mit „Widerrufen“ bestätigen.

Das Gerät verliert sofort jeden Zugriff, zeigt ohne Neuladen „Kopplung beendet“ und löscht seinen
Stand für die Arbeit ohne Netz. Seine Einträge bleiben. Eine widerrufene Kopplung hat kein
Aktionsmenü mehr; für dasselbe Gerät gibt es eine neue Kopplung. Bei einem verlorenen Gerät steht
das Vorgehen in [Gerät verloren](geraet-verloren.md).

## Hintergrund

### Wer koppeln darf

Geräte koppelt nur die **Einsatzverwaltung eines laufenden Einsatzes**; ein Administratorkonto
nur dann, wenn es dort die Rolle Einsatzverwaltung hat. Andere sehen unter „Geräte“ den Satz
„Nur die Einsatzverwaltung koppelt Geräte“. Nach dem Abschluss des Einsatzes bleibt die Liste lesbar, ohne
Knopf „Gerät koppeln“ und ohne Aktionsmenü. Die Rollen erklärt
[Rechte im Einsatz](rechte-im-einsatz.md).

### Ansichten und Stellen

| Ansicht             | gebunden an         | Zweck laut Auswahl                                     |
| ------------------- | ------------------- | ------------------------------------------------------ |
| UHS-Tablet          | Unfallhilfsstelle   | Aufnahme, Patienten, Grundriss einer UHS               |
| UHS-Laptop          | Unfallhilfsstelle   | Wie Tablet, dazu Plätze, Kräfte, Meldungen, Dateien, Material lesen |
| Lagemonitor         | –                   | Verdichtetes Lagebild, ohne Personendaten              |
| Betreuungsstelle    | Betreuungsstelle    | Belegung, Betroffene, Meldungen einer Betreuungsstelle |
| Bereitstellungsraum | Bereitstellungsraum | Kräfte an- und abmelden in einem Bereitstellungsraum   |
| Einsatzabschnitt    | Einsatzabschnitt    | Kräfte, Aufträge, Meldungen eines Abschnitts           |
| Verpflegung         | Verpflegungsstelle, wahlweise | Portionen je Zeitfenster ausgeben, Fehlmenge melden |
| Einheit             | Einheit             | Aufträge, Status, Meldungen einer Einheit              |

Bei „UHS-Tablet“ und „UHS-Laptop“ steht unter dem Zweck zusätzlich „Bildschirmsperre am Gerät
einschalten: es hält Patientendaten ohne Netz bis zu 24 h.“ An diesen Geräten ist die Sperre
Pflicht (siehe [UHS-Tablet und UHS-Laptop](geraet-uhs.md)).

Ein Gerät bekommt nie mehr Rechte, als die Person hat, die es koppelt. Eine Ansicht darüber steht
in der Auswahl gesperrt mit „mehr Rechte als die eigenen“, und an einer solchen Kopplung fehlen „Neuen Code
ausstellen“ und „Verlängern“. Ein System-Admin der Organisation des Einsatzes koppelt ohne diese
Grenze.

Zur Wahl stehen nur Stellen, die noch arbeiten: keine stornierte oder aufgelöste
Unfallhilfsstelle, kein aufgelöster Bereitstellungsraum, keine aufgelöste Einheit. Eine
geschlossene Betreuungsstelle bleibt wählbar.

Bei der Verpflegung ist die Stelle wahlweise. Vorgabe ist „ohne Stelle (einsatzweit)“: Das Gerät
sieht dann alle Zeitfenster und Stellen des Einsatzes. Zur Wahl stehen die geplanten und aktiven
Verpflegungsstellen; an einer gekoppelt sieht das Gerät nur deren Zeitfenster und die ohne
Zuordnung, und jede Ausgabe gehört zu dieser Stelle (siehe [Verpflegung](geraet-verpflegung.md)).
Solange ein Gerät an einer Verpflegungsstelle gekoppelt ist, lässt sie sich nicht stornieren.

Ist ein Modul, das die Ansicht braucht, im Einsatz auf eine Rolle beschränkt, warnt die Maske:
„… für gekoppelte Geräte gesperrt – fehlt auf dem …“. Das Gerät arbeitet dann ohne dieses Modul.
Ein Gerät zählt dabei weder als Führungskraft der Organisation noch als Führung im Einsatz.

### Fristen

- Ein **Kopplungscode** hat acht Zeichen, gilt **10 Minuten und nur einmal** und ist nur im
  Dialog „Code für …“ sichtbar. Gespeichert wird er nur unkenntlich.
- Eine **Kopplung** gilt 24 Stunden ab dem Anlegen. Verlängern geht bis höchstens 72 Stunden ab
  dem Zeitpunkt des Verlängerns, beliebig oft, solange die Kopplung läuft.
- **60 Minuten vor dem Ablauf** einer eingelösten Kopplung bekommt die Einsatzverwaltung den
  Hinweis „Kopplung läuft ab“ mit der Gerätebezeichnung, je Ende einmal. Verlängern oder
  Widerrufen erledigt ihn für alle; nach dem Verlängern kommt er 60 Minuten vor dem neuen Ende
  wieder. Kopplungen der Helfer-App melden sich so nicht; für sie gilt die Warnung 30 Minuten vor
  dem Ablauf (Kapitel [Helfer anmelden](helfer-anmelden.md)).
- Seinen **Stand für die Arbeit ohne Netz** hält ein Gerät höchstens 24 Stunden nach seiner
  letzten Verbindung und höchstens bis zum Ende der Kopplung (siehe
  [Arbeiten ohne Netz](ohne-netz.md)).
- Eine **abgelaufene** Kopplung lässt sich nicht mehr verlängern und bekommt keinen neuen Code;
  wie eine widerrufene hat sie kein Aktionsmenü mehr. Für das Gerät dann eine neue Kopplung
  anlegen.

### Wann eine Kopplung endet

- mit dem Widerruf durch die Einsatzverwaltung,
- mit ihrem Ablauf,
- mit dem Abschluss des Einsatzes: alle Geräte verlieren den Zugriff, auch wenn der Einsatz
  danach wieder geöffnet wird,
- wenn der Einsatzabschnitt aufgelöst wird, an den sie gebunden ist,
- wenn die Einheit aufgelöst oder gelöscht wird, an die sie gebunden ist.

Am Gerät steht dann „Kopplung beendet“; zurück kommt es nur über eine neue Kopplung.

### Was das Einsatztagebuch festhält

Anlegen, Einlösen und Widerruf einer Kopplung stehen als Systemeinträge im Einsatztagebuch, mit
Gerätebezeichnung und Ansicht. Ein gekoppeltes Gerät ist keine Person: Was es erfasst, trägt
Stelle und Gerätebezeichnung als Absender, nicht den Namen eines Menschen.
