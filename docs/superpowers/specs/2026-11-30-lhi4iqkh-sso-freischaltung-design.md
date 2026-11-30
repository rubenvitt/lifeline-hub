# SSO-Konten erst nach Freischaltung aktiv — Entwurf (LLH-2177)

Zunder: https://zunder.rubeen.dev/#/aufgabe/lhi4iqkh1c22ah4a6ctngo0s · Security-Review 29.11.2026
(LLH-2165), Befunde AUTH-02 und AUTH-11. Größe: kleine Änderung, kurzer Entwurf. Weg am
30.11.2026 mit Ruben abgestimmt.

## Warum

Der erste OIDC-Login legt ohne Admin ein Konto an und gibt ihm sofort eine Sitzung. Rollenlos
liest es trotzdem `GET /api/personnel` (Name, Personalnummer, Telefon, Qualifikationen aller
Kräfte) und `GET /api/vehicles`. Jede Person mit Konto beim IdP, etwa einem verbandsweiten,
kommt so an Personaldaten. Die Betriebsdoku verspricht das Gegenteil und weicht an zwei weiteren
Stellen vom Code ab.

## Ziele, Nicht-Ziele

- **Ziel:** Ein erstes SSO-Login bekommt keine Sitzung, bis ein Admin das Konto freischaltet.
  Die Person sieht, dass sie auf Freischaltung wartet. Doku und Code stimmen überein.
- **Nicht-Ziel:** Leserechte rollenloser Konten allgemein beschneiden. Rollenlose Konten sind
  der Normalfall für Einsatzkräfte, die über Einsatzrollen arbeiten.
- **Nicht-Ziel:** Claim- oder Gruppenbindung am IdP, Rollen aus Claims, Verlinken an lokale
  Konten.
- **Anti-Ziel:** Eine Migration, die bestehende Konten sperrt.

## Ansätze

1. **Inaktiv bis zur Freischaltung (gewählt).** JIT-Insert mit `aktiv = 0`. Der Callback weist
   inaktive Konten schon heute nach geprüfter Signatur ab; der Admin schaltet über das bestehende
   „Reaktivieren“ frei, das `benutzer_reaktiviert` in die Admin-Spur schreibt. Eine Zeile im
   Backend, kein neuer Schreibweg, keine Einstellung.
2. **Zulassung an einen Claim oder eine Gruppe des IdP binden.** Braucht Einstellungen und
   Prüfwege je IdP und lässt bei falscher Konfiguration still alle durch. Verworfen; als spätere
   Ergänzung denkbar.
3. **Eigener Zustand „wartet auf Freischaltung“** (Spalte, Migration). Unterscheidet in der
   Liste neue von deaktivierten Konten, kostet aber Migration und Typ-Codegen für wenig Gewinn.
   Verworfen.

## Entschiedenes

1. **Anlage inaktiv:** `finde_oder_provisioniere` legt neue SSO-Konten mit `aktiv = 0` an.
   Wiederkehrende Logins finden das Konto wie bisher; inaktiv bleibt inaktiv.
2. **Meldung bei der Anmeldung:** Weist der Callback ein *bekanntes, inaktives* Konto ab
   (`Abgewiesen::fuer`), leitet er auf `/login?fehler=oidc-freischaltung` statt auf
   `/login?fehler=oidc`. Die Anmeldeseite zeigt sachlich: „Dein Konto ist angelegt und wartet
   auf Freischaltung durch einen Admin.“ Auch ein später deaktiviertes SSO-Konto sieht diesen
   Satz; die Person hat sich beim IdP bereits ausgewiesen. Alle übrigen Fehlschläge bleiben beim
   generischen Redirect. Der Audit-Eintrag `login_fehlgeschlagen` bleibt unverändert.
3. **Benutzerliste:** Ein inaktives reines SSO-Konto (`passwort_gesetzt = false`) trägt im
   Zeilenmenü „Freischalten“ statt „Reaktivieren“; die Wirkung ist dieselbe.
4. **Bestand:** Bereits aktive rollenlose SSO-Konten bleiben unangetastet. Die Doku rät Admins,
   sie einmal durchzusehen.
5. **SSO-Admins:** bleiben erlaubt (seit LFH-286). Die Doku sagt: Ein SSO-Admin meldet sich nur
   über den IdP an, ohne TOTP und ohne Passkey am Hub; den zweiten Faktor muss der IdP erzwingen.
6. **Doku:** `docs/betrieb-oidc.md` beschreibt Freischaltung, was ein freigeschaltetes,
   rollenloses Konto liest (Personal- und Fahrzeugliste der Organisation; Einsätze erst über eine
   Einsatzrolle) und die SSO-Admin-Entscheidung statt „keine Admin-Session“.
   `docs/betrieb-mfa.md` sagt: Ein TOTP-Code wird seit LFH-791 nicht zweimal angenommen.

## Nachweis

- Backend-Test: erstes SSO-Login → keine Sitzung, Redirect `fehler=oidc-freischaltung`; ohne
  Sitzung kein Zugriff auf `/api/personnel` und `/api/vehicles`. Nach Freischaltung meldet sich
  dasselbe Konto an.
- Provisioning-Test: neues Konto hat `aktiv = false`.
- Frontend-Tests: Meldung auf der Anmeldeseite; „Freischalten“ in der Benutzerliste.

## Dem Umsetzenden überlassen

Testaufbau (vorhandene OIDC-Testhilfen nutzen), genaue Stelle der Meldung im Anmeldeformular,
Kommentare an den berührten Stellen nachziehen.
