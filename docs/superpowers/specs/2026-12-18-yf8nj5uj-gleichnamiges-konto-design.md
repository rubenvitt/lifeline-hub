# LLH-2489 Gleichnamiges Konto am ELW: Ausweg schaffen

Zunder: https://zunder.rubeen.dev/#/aufgabe/yf8nj5ujaikrd2zztpsjiir3

Stand: alpha `d849b5bd` (1.0.0-alpha.237), 18.12.2026

## Ist-Verhalten

- **Wo es blockiert:** Beim Stammdaten-Abgleich am ELW (meldende Seite) prüft
  `src/instanz/stammdaten/uebernehmen.rs` (`upsert`, Zweig `Schluessel::Id`) für ein neues
  Konto vom Hub, ob der Benutzername hier schon vergeben ist (`benutzer.benutzername`, ohne
  Groß-/Kleinschreibung, **über alle Organisationen** der Instanz). Ja: die Zeile bleibt
  draußen, der Rest geht durch.
- **Was der Admin sieht:** an der Kopplung unter „Gekoppelte Instanzen“ den Hinweis
  „Konto „mueller“ ist hier schon vergeben.“ als reinen Text. Kein Knopf, kein Verweis.
- **Folgen:** Die Person meldet sich weiter mit ihrem lokalen Konto an. Ihre Anträge am Spiegel
  eines Hub-Einsatzes enden mit „Konto am Führer unbekannt.“ Am Spiegel eines ELW-Einsatzes
  erscheint sie am Hub als fremdes Konto. Ihre Einträge in Hub-Einsätzen landen am ELW-Spiegel
  bei einem Stellvertreter, nicht bei ihrem lokalen Konto. Rollen vom Hub kommen nie an.
- **Der dokumentierte Ausweg geht nicht:** Das Kapitel `instanzkopplung.md` sagt „ein lokales
  Konto umbenannt … dann Stammdaten erneut abgleichen“. Den Benutzernamen kann aber niemand
  ändern (`PATCH /api/users/{id}` lässt ihn bewusst aus), und Konten lassen sich nicht löschen.
  Heute bleibt nur SQL am Server.
- **Häufigster Fall:** Ein ELW wurde erst allein betrieben (Konten `admin`, `mueller` …) und dann
  an den Hub gekoppelt, an dem dieselben Leute dieselben Namen haben. Meist ist es also
  **dieselbe Person**. Seltener sind es zwei Menschen mit zufällig gleichem Namen.

## Vorschlag (Empfehlung: beide Wege an der Kopplung)

Der Hinweis wird zu einer Zeile mit zwei Knöpfen. Nur der Admin des ELW entscheidet, nichts
geschieht still.

### Weg 1: „Verknüpfen“ (dieselbe Person)

- Rückfrage zeigt beide Seiten: hier Anzeigename, Rolle, letzte Anmeldung; am Hub Anzeigename
  und Rolle. Darunter, was passiert: „Name, Rollen, Passwort und zweiter Faktor kommen danach vom
  Hub. Einsätze und Einträge bleiben bei diesem Konto.“
- Danach ist das lokale Konto „vom Hub“: Es behält seine ID, also Mitgliedschaften,
  ETB-Einträge, Passkeys am ELW. Der Hub pflegt es ab dann, am ELW ist es nur lesbar.
- Technisch: Herkunft (Hub-Schlüssel → lokale ID) eintragen, dann „Erneut abgleichen“ für die
  Org. Der Abgleich geht über den vorhandenen Änderungsweg. Anträge und Spiegel finden das Konto
  danach über die Herkunft, also kein „Konto am Führer unbekannt“ mehr.
- Nur für ein Konto, das „nur hier“ ist **und** zur selben Organisation gehört. Gehört es zu
  einer anderen Org des ELW, bleibt nur Weg 2.
- Bestehende Regeln greifen unverändert: letzter Admin bleibt Admin (ADR-0137), Admin-Rolle vom
  Server bleibt (ADR-0140).
- Zugangsprotokoll: „Konto „…“ mit dem Konto vom Hub verknüpft“, Urheber der Admin.

### Weg 2: „Umbenennen“ (andere Person)

- Rückfrage mit neuem Benutzernamen für das lokale Konto, danach „Erneut abgleichen“. Das Konto
  vom Hub kommt als eigenes Konto an.
- Nur hier, nur für Konten „nur hier“. Die Benutzerverwaltung bleibt ohne Umbenennen; der
  Grundsatz „Benutzername ist die Login-Identität“ gilt weiter.
- Zugangsprotokoll: „Konto „alt“ in „neu“ umbenannt“.

### Drumherum

- ADR (vorläufig ADR-0185): „Ein Admin am ELW verknüpft ein gleichnamiges lokales Konto bewusst
  mit dem Konto vom Hub; es behält seine ID.“
- Migration: Konflikte strukturiert merken (Org-Zuordnung, Hub-Schlüssel, Benutzername,
  Anzeigename/Rolle vom Hub, lokales Konto). „Erneut abgleichen“ leert sie wie heute die Hinweise.
- Kapitel `instanzkopplung.md` und „Stammdaten erneut abgleichen“ auf die beiden Knöpfe umstellen.
- Hub bleibt unverändert, alles passiert an der meldenden Seite.

## Entscheidungen (Ruben, 18.12.2026)

1. Weg: Verknüpfen und Umbenennen.
2. Ort: an der Kopplung.
3. Passwort beim Verknüpfen: wie ein neues Konto vom Hub (Lieferung oder Einmalpasswort).
4. Sitzungen enden, Passkeys bleiben.

## Nachträge in der Umsetzung

- Ein Konto einer anderen Org bleibt ohne Ausweg („Gehört zu einer anderen Organisation“): Ein
  Admin sieht und ändert nie Konten fremder Orgs (LFH-1123); Umbenennen wäre genau das.
- Das eigene Konto verknüpft ein anderer Admin: Der Handelnde verlöre seine Sitzung und, ohne
  verteiltes Passwort, den Zugang am ELW.
- Ein gleichnamiges Konto, das selbst schon vom Hub kommt, bleibt ohne Ausweg („Kommt schon vom
  Hub“).
- Benutzernamen ohne Groß-/Kleinschreibung wie der Index (nur ASCII).

## Nicht drin (Folge, falls gewünscht)

- Einträge, die schon bei einem Stellvertreter in einem ELW-Spiegel stehen, wandern nicht zum
  verknüpften Konto um.
