# LLH-2393 · Helfergeräte und Selbstanmeldung · Oberflächenentwurf

Entwurf über das Design System „Lifeline Hub“ (Claude Design, Canvas https://claude.ai/artifact/Fxqa9114orCPy7VudkeaxR), von Ruben am 03.12.2026 in Zunder freigegeben (alle acht Entscheidungen ohne Änderung). Die `.dc.html`-Dateien sind Kopien der Boards, `canvas.json` ihre Anordnung. Namen in den Boards sind erfunden.

| Board | Inhalt |
|---|---|
| `Main.dc.html` | Verwaltung › Stammdaten › Helfergeräte: Org-QR, Beantragt, Freigeschaltet, Gesperrt, Menüzahl |
| `Einsatz.dc.html` | Einsatz › Einstellungen › Geräte › Helfer: Selbstanmeldung, Wartende mit Profil, Alle bestätigen |
| `Bestaetigen.dc.html` | Dialog „Helfer bestätigen“ mit Kraftwahl und Namensvorschlag |
| `Kraefte.dc.html` | Kräfteübersicht › Seitenblick: Zeichen „Helfer-App“ und Telefon |
| `Spiegel.dc.html` | Hub als Spiegel: vermittelte Helfer ohne Aktionen, „nur vor Ort per QR“ |

## Entscheidungen (freigegeben)

1. Helfergeräte als eigene Seite unter Stammdaten nach Organisation.
2. Zahl der beantragten Geräte als blaue Marke im Verwaltungsmenü.
3. Org-QR direkt auf der Seite mit Drucken, Ersetzen und Widerrufen.
4. Selbstanmeldung als Schalter im Helfer-Bereich des Einsatzes, neben „Helfer einladen“.
5. „Alle bestätigen“ mit Standardwerten (Aufnahme als Kraft, Wunschziel, Ortung nur bei Wunsch); Kollisionen bleiben wartend.
6. Bestätigen-Dialog mit Kraft-Segment, Vorgabe „Als Kraft aufnehmen“, Stärke Mannschaft, Funktion erste Qualifikation; Namensgleichheit als Vorschlag.
7. Zeichen „Helfer-App“ und Telefon im Seitenblick der Kräfteübersicht, nur für die Einsatzleitung.
8. Hub spiegelt vermittelte Helfer ohne Aktionen, Marke „entscheidet <ELW>“; ohne Vermittlung „nur vor Ort per QR“.

## Abweichungen in der Umsetzung

- **Org-QR:** Der Server speichert den Code nur als Hash. Der QR steht deshalb nur nach dem Erstellen oder Ersetzen auf der Seite (zum Drucken); danach zeigt das Feld „gültig seit …“ mit Ersetzen und Widerrufen.
- **„geteiltes Gerät“ in der Liste der Wartenden:** Die Helfer-Übersicht kennt kein Merkmal für geteilte Geräte; die Marke entfällt dort (in der Verwaltung steht „geteilt“).
