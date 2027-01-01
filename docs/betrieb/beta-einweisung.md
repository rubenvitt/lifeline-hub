# Betrieb: Beta-Einweisung für Tester (LLH-2625)

Beta 1 (`1.0.0-beta.N`) geht an bekannte Tester, die vorher eingewiesen sind. Ziel der Beta ist,
Lageline in Übungen und auf echten Geräten zu prüfen. Einige Grenzen dieser Beta sind bewusst
in Kauf genommen (Entscheidungen zu LLH-2317 und LLH-2624). Tragbar sind sie nur, wenn jede
teilnehmende Installation sie kennt. Diese Checkliste ist die Einweisung: Sie wird einmal vor dem
ersten Einsatz abgearbeitet, von oben nach unten.

Drei Rollen kommen vor. Eine Person kann mehrere davon haben.

- **Betreiber:** betreibt den Rechner, auf dem der Server läuft.
- **System-Admin:** richtet die Organisation in der Verwaltung ein.
- **Jede Person, die die App bedient:** im Browser, in der Desktop-App, der iOS- oder der
  Android-App.

**Wer von Beta 1 bis 3 kommt:** Dort hieß die App „Lifeline Hub“, ab Beta 4 heißt sie
„Lageline“. Daten, Anmeldungen und gekoppelte Geräte bleiben, der Server wird aktualisiert wie
bisher (gleicher Name der Datei und des Abbilds). Die Desktop-App löst die alte beim ersten Update ab
([desktop-app.md, „Von ‚Lifeline Hub‘ zu ‚Lageline‘“](desktop-app.md#von-lifeline-hub-zu-lageline-llh-2804)).
lifeline-hub.de leitet auf lageline.app weiter, die alten Mailadressen kommen weiter an.

## 1. Server einrichten (Betreiber)

- [ ] **Beta-Stand installieren:** die Server-Datei vom Release `v1.0.0-beta.N` unter
  [Releases](https://github.com/rubenvitt/lifeline-hub/releases) oder das Abbild
  `ghcr.io/rubenvitt/lifeline-hub:1.0.0-beta.N`. Die Herkunft prüfen, wie in
  [packaging.md, „Herkunft prüfen“](packaging.md#herkunft-prüfen-llh-2214) beschrieben.
- [ ] **Datenträgerverschlüsselung einschalten:** Die Datenbank liegt im Klartext auf der Platte,
  samt Anhängen und Gesundheitsdaten. Datenverzeichnis, Sicherungen und Auslagerung liegen auf
  einem verschlüsselten Datenträger (LUKS2, BitLocker oder FileVault), der
  Wiederherstellungsschlüssel getrennt vom Gerät. Einzelheiten:
  [packaging.md, „Datenträgerverschlüsselung ist Pflicht“](packaging.md#datenträgerverschlüsselung-ist-pflicht-lfh-1004).
  Nach dem Start prüfen: Über den Seiten der Verwaltung steht **keine** Warnleiste zur
  Verschlüsselung. Steht eine da, zuerst sie beheben.
- [ ] **TLS mit festem Hostnamen:** etwa `https://elw.local:8443`, das Zertifikat auf jedem
  Gerät vertraut ([packaging.md, „Lokaler Betrieb“](packaging.md#lokaler-betrieb-elw--mini-pc),
  [betrieb-tls.md](../betrieb-tls.md)). Ohne TLS gibt es keinen Betrieb ohne Netz und keine
  Passkeys.
- [ ] **Betreiber-Kontakt setzen:** `--betreiber-kontakt` mit einer Funktionsadresse der
  Organisation, keiner persönlichen ([env-registry.md](env-registry.md)). Der Kontakt geht mit
  jedem Abruf an fremde Dienste, damit sie bei einem Problem jemanden erreichen.
- [ ] **Eine Organisation je Installation:** Beim ersten Start entsteht eine Organisation
  (`--org-name`). Empfohlen ist, keine weitere anzulegen. Mehrere sind erlaubt; dann vergibt die
  Admin-Rolle einer Organisation der Betreiber am Server
  ([packaging.md, „Admin-Rolle am Server vergeben“](packaging.md#admin-rolle-am-server-vergeben-llh-2358)).
- [ ] **Keine Instanzkopplung:** Die Kopplung von ELW und Hub ist nicht Teil der Beta 1. Wer
  trotzdem koppelt, hält beide Installationen auf demselben Beta-Stand und aktualisiert sie
  zusammen. Sonst wechselt die Führung nicht, und die Kopplung zeigt „Update nötig“
  ([Instanzkopplung](../anwender/kapitel/instanzkopplung.md)).
- [ ] **Reverse-Proxy (nur falls einer davor steht):** Unter `/api/v1/intake/` protokolliert er
  weder Pfad noch Abfrage; die Adresse eines Einwurf-Zugangs enthält dessen Schlüssel
  ([betrieb-tls.md](../betrieb-tls.md), [Einwurf](../api/einwurf.md)).

## 2. Organisation einrichten (System-Admin)

Als Erstes, vor dem ersten Einsatz:

- [ ] **Aufbewahrung vorgeben:** Oben „Verwaltung“ öffnen, unter „Einstellungen“
  „Einsatz-Vorgaben“ wählen. Im Paneel „Aufbewahrung“ die „Aufbewahrungs-Dauer (Tage)“ eintragen
  und „Speichern“ wählen. Ohne Dauer bekommt ein abgeschlossener Einsatz nie eine Frist, und seine
  Personendaten bleiben unbegrenzt lesbar ([Aufbewahrung](../anwender/kapitel/aufbewahrung.md),
  Ablauf „Vorgaben der Organisation festlegen“).

Danach, in beliebiger Reihenfolge:

- [ ] **Archiv-Schlüssel nur mit Probe, erstes Archiv prüfen:** Wer archivieren will, trägt unter
  „Einstellungen“ „Archiv-Schlüssel“ einen Schlüssel ein und löst die Probe
  ([Aufbewahrung](../anwender/kapitel/aufbewahrung.md), Ablauf „Archiv-Schlüssel einrichten“).
  Der Server archiviert dann jeden Einsatz am Ende der Nachbereitung und schwärzt ihn erst nach
  30 Tagen Karenz. Das erste Archiv in dieser Zeit herunterladen und öffnen (Ablauf „Ein Archiv
  in der Karenz prüfen“); gelingt das nicht, den Einsatz wiederherstellen, solange die Karenz
  läuft. Ohne Archiv-Schlüssel bleibt ein Einsatz nach der Nachbereitung, wo er ist.
- [ ] **Eigenen Geocoder eintragen:** Unter „Einstellungen“ „Anzeige“ wählen, unter
  „Ort-Vorschau“ als „Geocoder-URL“ die Adresse des Beta-Geocoders eintragen und „Speichern“
  wählen. Ortssuche und Ort-Vorschau fragen dann diesen Dienst statt des öffentlichen Nominatim.
  Die Adresse: **`https://geocoder.rubeen.dev`** (eigener Geocoder für die Beta, LLH-2626;
  Betrieb in [Geocoder](geocoder.md)).
- [ ] **Alarmübernahme nur zusätzlich:** Wer Alarmmeldungen übernimmt (Einwurf-Zugang, Divera 24/7
  oder Postfach), behält den bisherigen Alarmweg. Aus einer Meldung wird nur ein Einsatzvorschlag,
  und das erst, wenn am Zugang die Freigabe des Aufgabenträgers vermerkt ist; ohne sie wird die
  Meldung nur abgelegt. Nach dem Einrichten „Probealarm auslösen“
  ([Anbindungen](../anwender/kapitel/anbindungen.md), Ablauf „Alarmübernahme einrichten“).
- [ ] **Einwurf für Positionen nur per POST:** Wer einen Einwurf-Zugang mit dem Zweck „Positionen
  einliefern“ anlegt, lässt den Absender per POST einliefern, nicht per GET; bei GET steht alles
  in der URL. Fällt die Adresse in fremde Hände, im Menü der Zeile „Schlüssel wechseln …“
  ([Anbindungen](../anwender/kapitel/anbindungen.md)).
- [ ] **Ortung nur mit Grundlage:** „Ortung im Einsatz“ (unter „Einsatz-Vorgaben“, Paneel
  „Ortung“) nur einschalten, wenn eine Einwilligung der Beteiligten oder eine Betriebs- bzw.
  Dienstvereinbarung vorliegt; das prüft die App nicht. In der Beta 1 nur in Übungen und nur mit
  Einwilligung. Vorlage zur Datenschutz-Folgenabschätzung:
  `docs/datenschutz/dsfa-vorlage-ortung.md`.

## 3. Geräte (jede Person)

- [ ] **Einweisung Endgeräte:** Wer die App bedient, kennt die Vorgaben aus
  [endgeraete.md](endgeraete.md) und hält sie ein: Geräteverschlüsselung, automatische
  Bildschirmsperre, Abmelden an Gemeinschaftsgeräten und den Ablauf bei Verlust. Das ist
  Voraussetzung für die Teilnahme.
- [ ] **Seitenzahlen auf Belegen:** Chrome und Edge drucken „Seite … von …“ selbst. In Firefox und
  Safari im Druckdialog „Kopf- und Fußzeilen drucken“ einschalten, dann setzt der Browser die
  Seitenzahl. „ÜBUNG“ steht in jedem Browser auf jeder Seite
  ([Drucken und Export](../anwender/kapitel/drucken-export.md)).

Je nach Gerät:

- [ ] **Desktop-App unter Windows:** Der Installer ist bis zur stabilen Version nicht signiert.
  SmartScreen warnt; „Weitere Informationen“ → „Trotzdem ausführen“
  ([desktop-app.md](desktop-app.md)). Die Datei vorher an der `.sha256` neben ihr prüfen.
- [ ] **iOS-App:** über TestFlight, Gruppe „Extern“ ([ios-app.md](ios-app.md)). Grenze: Ohne
  Server startet die App nur aus ihrer Ablage. Hat iOS den Cache geräumt, zeigt sie „Server nicht
  erreichbar“, bis der Server antwortet. Lagebild und Warteschlange sind dann nicht verloren, nur
  bis dahin nicht erreichbar. Tritt das auf, bitte melden (Abschnitt 5).
- [ ] **Android-App:** über den Beta-Link in [android-app.md](android-app.md). Die Beta ist der
  erste Test auf echten Geräten. Was dabei auffällt, besonders zu den Punkten der „Prüfliste der
  ersten Alpha“ dort, bitte melden. Bei geschlossener App meldet sie nur mit dem Schalter „Auch
  bei geschlossener App“ (Dauerdienst, ab LLH-2633). Das ist auf echten Geräten noch nicht
  belegt; wer auf Alarme angewiesen ist, nutzt zusätzlich Browser oder Desktop-App.
- [ ] **Helfer-App:** über die Seite hinter dem QR der Einladung (`/helfer`) oder die Seite
  [Helfer-App der Website](https://lageline.app/helfer-app/), Kanal Beta
  ([helfer-app.md](helfer-app.md)).

## 4. Bekannte Grenzen der Beta 1

| Bereich | Grenze |
|---|---|
| Alarmübernahme | ersetzt den bisherigen Alarmweg nicht; aus einer Meldung wird nur ein Einsatzvorschlag, und das erst mit vermerkter Freigabe. |
| Instanzkopplung | nicht Teil der Beta 1. |
| Archiv | Teil der Beta 1. Geschwärzt wird erst 30 Tage nach der Archivierung; ein Archiv, das sich nicht öffnen lässt, nur bis dahin wiederherstellen. |
| Druck | Seitenzahlen druckt die App nur in Chrome und Edge; in Firefox und Safari über „Kopf- und Fußzeilen drucken“ des Browsers. |
| Android-App | Meldung bei geschlossener App nur über den Dauerdienst, auf echten Geräten nicht belegt; erster Test auf echten Geräten. |
| iOS-App | Start ohne Server nur aus der Ablage, siehe oben. |
| Desktop-App Windows | Installer nicht signiert (SmartScreen). |
| Desktop-App, Update von Beta 3 | „Lageline“ löst „Lifeline Hub“ ab; das Update aus der veröffentlichten Beta 3 ist noch nicht auf jedem System belegt. Auf dem Mac heißt die Datei danach weiter „Lifeline Hub.app“. |

## 5. Rückmeldung

Fehler, Wünsche und Fragen gehen per E-Mail an **rueckmeldung@lageline.app**. Am einfachsten aus
der App: Benutzermenü → „Hilfe“ → unter „Fehler gefunden oder eine Idee?“ „E-Mail schreiben“.
Version, Oberfläche und Bereich der App stehen dann schon im Text
([Rückmeldung geben](../anwender/kapitel/rueckmeldung.md)). Keine echten Einsatz- oder
Personendaten mitschicken; ein Bildschirmfoto mit Demo-Daten zeigt dasselbe. Eine Sicherheitslücke
mit dem Betreff „Sicherheit: …“.

## 6. Einweisung bestätigen

- [ ] Der Betreiber schreibt nach dem Abarbeiten eine kurze E-Mail an
  rueckmeldung@lageline.app mit dem Betreff „Beta-Einweisung“: Name der Organisation, Version
  des Servers, und dass die Punkte aus Abschnitt 1 und 2 erledigt sind, ausdrücklich die
  Datenträgerverschlüsselung, die Aufbewahrungs-Dauer, ob ein geprüfter Archiv-Schlüssel
  eingetragen ist, und ob Alarmmeldungen übernommen werden.
