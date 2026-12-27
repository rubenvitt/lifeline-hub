---
titel: Gerät bedienen
gruppen: [geraete]
reihenfolge: 710
quellen: [frontend/src/geraet/KoppelnPage.tsx, frontend/src/geraet/GeraeteLayout.tsx, frontend/src/live/useEinsatzLiveStream.ts, frontend/src/geraet/GeraeteKopf.tsx, frontend/src/geraet/GeraeteMenue.tsx, frontend/src/theme/dichte.ts, frontend/src/theme/darstellungOptionen.ts, frontend/src/geraet/KopplungBeendetPage.tsx, frontend/src/offline/fruehereKopplung.ts, frontend/src/offline/lagebildSitzung.ts, frontend/src/offline/lagebildStart.ts, frontend/src/hilfe/HilfePage.tsx, crates/lifeline-fachmodule/src/geraet/mod.rs, frontend/src/components/instrument/Uebung.tsx]
---

## Überblick

Ein gekoppeltes Gerät arbeitet ohne persönliche Anmeldung für eine Stelle des Einsatzes. Es
zeigt nur seine **Ansicht**: keine Modulleiste, kein Benutzermenü, keine Sprungpalette. Oben steht
die Kopfzeile mit Stelle, Gerät, Ende der Kopplung, Verbindung und Uhr, rechts daneben das
**Gerätemenü**. Unten liegt die Navigation der Ansicht in Daumenreichweite.

Den Code zum Koppeln stellt die Einsatzverwaltung aus (siehe [Geräte koppeln](geraete-koppeln.md)).
Was die einzelnen Ansichten können, steht in [UHS-Tablet und UHS-Laptop](geraet-uhs.md),
[Betreuungsstelle](geraet-betreuungsstelle.md),
[Bereitstellungsraum](geraet-bereitstellungsraum.md),
[Einsatzabschnitt](geraet-einsatzabschnitt.md), [Einheit](geraet-einheit.md),
[Verpflegung](geraet-verpflegung.md) und [Lagemonitor](lagemonitor.md).

## Abläufe

### Gerät mit dem Code koppeln

1. Den QR-Code der Einsatzleitung mit der Kamera des Geräts scannen. Die Seite „Gerät koppeln“
   öffnet sich mit dem Code im Feld „Kopplungscode“. Ohne Kamera die Seite selbst öffnen und den
   Code eintippen.

   ![Seite „Gerät koppeln“ mit ausgefülltem Feld „Kopplungscode“ und dem Knopf „Gerät koppeln“](../bilder/geraet-bedienen/koppeln.png)

2. „Gerät koppeln“ wählen. Das Gerät öffnet die Startseite seiner Ansicht.

Ist im Browser noch eine Person angemeldet, steht statt des Felds „Abmelden zum Koppeln“. Ist das
Gerät schon gekoppelt, nennt die Seite „Gekoppelt als …. Ein neuer Code ersetzt die Kopplung.“
Ein verbrauchter oder abgelaufener Code endet mit „Dieser Code gilt nicht (mehr). Einen neuen
bei der Einsatzleitung holen.“

### Kopfzeile lesen

1. Links stehen die Stelle (bei Ansichten ohne Stelle die Ansicht) und die Gerätebezeichnung.
2. Rechts folgen die Restzeit der Kopplung („Kopplung noch 5 h“), die Verbindung, die Uhr und das
   Gerätemenü. Die genaue Endzeit zeigt der Hinweis beim Darüberfahren mit der Maus.

   ![Kopfzeile eines UHS-Tablets mit Stelle, Gerät, hervorgehobener Restzeit „Kopplung noch … min“, Verbindung, Uhr und Gerätemenü](../bilder/geraet-bedienen/kopfzeile.png)

In der letzten Stunde vor dem Ende zählt die Restzeit in Minuten („Kopplung noch 40 min“) und ist
hervorgehoben; verlängern kann sie nur die Einsatzverwaltung, nicht das Gerät. Ohne Netz zeigt die Kopfzeile zusätzlich, von wann die angezeigten Daten sind
(„Stand …“).

Gehört das Gerät zu einer Übung, steht unter der Kopfzeile ein violettes Band „ÜBUNG“. Steht dort
„Einsatzart nicht geladen“, konnte das Gerät den Einsatz nicht abrufen; es versucht es alle
30 Sekunden erneut. Bis dahin ist offen, ob es eine Übung ist.

### Darstellung, Bediendichte und Helligkeit einstellen

1. Oben rechts das „Gerätemenü“ öffnen.

   ![Geöffnetes Gerätemenü mit Darstellung, Bediendichte, Helligkeit, „Hilfe“ und „Gerät abmelden …“](../bilder/geraet-bedienen/geraetemenue.png)

2. Unter „Darstellung“ System, Hell oder Dunkel wählen, unter „Bediendichte“ Kompakt,
   Komfortabel oder Handschuh, unter „Helligkeit“ eine Stufe von 100 % bis 20 %. Die aktive Wahl
   trägt ein „✓“.

Ein Tablet mit Touchbildschirm beginnt mit der Bediendichte „Komfortabel“.

### Mit Handschuhen arbeiten

1. Im Gerätemenü unter „Bediendichte“ „Handschuh“ wählen. Zeilen und Bedienziele werden größer.

   ![Patientenliste eines UHS-Tablets in der Bediendichte „Handschuh“ mit großen Zeilen und großer Navigation](../bilder/geraet-bedienen/handschuh.png)

2. Zurück geht es im selben Menü mit „Komfortabel“ oder „Kompakt“.

### Hilfe öffnen

1. Im Gerätemenü „Hilfe“ wählen.
2. „Zum Gerät“ führt zurück auf die Startseite der Ansicht.

### Gerät abmelden

1. Im Gerätemenü „Gerät abmelden …“ wählen.
2. Die Rückfrage „Gerät abmelden?“ („Das Gerät verlässt den Einsatz. Erneut koppeln nur mit
   neuem Code.“) mit „Abmelden“ bestätigen. Das Gerät zeigt wieder die Seite „Gerät koppeln“.

### Nach dem Ende der Kopplung

1. Widerruft die Einsatzleitung die Kopplung oder läuft sie ab, zeigt das Gerät „Kopplung
   beendet“ mit dem Hinweis „Neuen Code gibt die Einsatzleitung.“

   ![Seite „Kopplung beendet“ mit den Knöpfen „Neuen Code eingeben“ und „Erneut prüfen“](../bilder/geraet-bedienen/kopplung-beendet.png)

   Hat das Gerät noch Erfassungen vorgemerkt, steht darunter ihre Anzahl, etwa „3 Einträge nicht
   übertragen“.
2. Mit dem neuen Code der Einsatzleitung „Neuen Code eingeben“ wählen und wie oben koppeln.
   „Erneut prüfen“ fragt beim Server nach, ob die Kopplung doch noch besteht.

## Hintergrund

### Was ein gekoppeltes Gerät darf

Ein Gerät ist keine Person. Es arbeitet nur in seinem Einsatz, nur mit seiner Ansicht und, wo
die Ansicht an eine Stelle gebunden ist, nur für diese Stelle. Der Server prüft das bei jeder
Anfrage; eine Adresse außerhalb der Ansicht führt auf deren Startseite. Was das Gerät erfasst,
trägt Stelle und Gerätebezeichnung als Absender.

Ein Widerruf wirkt sofort: Der Server schließt die Verbindung, und das Gerät wechselt ohne
Neuladen auf „Kopplung beendet“ und löscht seinen Stand für die Arbeit ohne Netz.

### Kein Ton, keine Benachrichtigungen

Ein gekoppeltes Gerät spielt keinen Ton und zeigt keine Benachrichtigungen, auch nicht bei einer
neuen Sofortmeldung, die es in seiner Meldungsliste sieht. Alarme erreichen die Personen an ihren
eigenen Arbeitsplätzen. Der Lagemonitor zeigt neue Sofortmeldungen nur als hervorgehobene Zahl
(siehe [Lagemonitor](lagemonitor.md)).

### Abmelden ist kein Widerruf

„Gerät abmelden …“ beendet nur die Anmeldung dieses Geräts und löscht seinen Stand für die Arbeit
ohne Netz. Die Kopplung selbst bleibt in der Liste der Einsatzverwaltung stehen, bis sie abläuft oder
widerrufen wird. Hinein kommt das Gerät nur mit einem neuen Code; den stellt die Einsatzverwaltung
über „Neuen Code ausstellen“ aus.

### Einstellungen am Gerät

Darstellung, Bediendichte und Helligkeit speichert das Gerät selbst. Sie bleiben nach dem Neuladen
und nach dem Abmelden erhalten.

### Ohne Netz

Bricht das Netz ab, zeigt die Kopfzeile den Stand der Daten („Stand … · offline“). Das Gerät hält
einen engen Stand seiner Ansicht und startet damit auch nach einem Neuladen oder Neustart ohne
Netz wieder in seine Ansicht; was je Ansicht dazugehört, steht in
[Arbeiten ohne Netz](ohne-netz.md). Der Stand gilt höchstens 24 Stunden nach der letzten
Verbindung und höchstens bis zum Ende der Kopplung. Danach, und am Lagemonitor immer, zeigt das
Gerät nach einem Start ohne Netz „Keine Verbindung“ und prüft selbst, sobald das Netz zurück ist.
Erfassungen merkt das Gerät vor und sendet sie nach.

### Vorgemerktes nach dem Ende der Kopplung

Endet die Kopplung, bevor das Gerät seine vorgemerkten Erfassungen senden konnte, bleiben sie auf
dem Gerät. Bekommt dasselbe Gerät einen neuen Code für denselben Einsatz, dieselbe Ansicht und
dieselbe Stelle, sendet es sie mit der neuen Kopplung nach, ohne weiteren Handgriff. Die
Erfassungszeit bleibt erhalten; als Absender steht die neue Kopplung. Der Server prüft jede
Erfassung wie eine neue; was er ablehnt, steht unter „abgelehnt – prüfen“.

Wird das Gerät an eine andere Stelle oder in einen anderen Einsatz gekoppelt, sendet es nichts
davon. Die Statuszeile zeigt dann „Aus früherer Kopplung“ mit der Anzahl; dort lassen sich die
Einträge nach einer Rückfrage verwerfen. Wer sie doch senden will, lässt das Gerät noch einmal an
die alte Stelle koppeln.
