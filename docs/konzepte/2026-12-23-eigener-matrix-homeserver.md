# Eigener Matrix-Homeserver: nicht im Lieferumfang

Stand: 24.12.2026 · Entscheidungsnotiz, kein Code · Zunder LLH-2139
(`https://zunder.rubeen.dev/#/aufgabe/atn1zhc5thlcprumwpvpljdp`)

Entscheidung festgehalten in
[ADR-0195](../architektur/entscheidungen/ADR-0195-lifeline-hub-liefert-keinen-matrix-homeserver-mit.md).
Herkunft der Frage: der Ausgang per Matrix (LLH-2094, Design-Doc
`docs/superpowers/specs/2026-11-25-ntaizave-ausgang-matrix-design.md`, ADR-0107) setzt einen
Homeserver voraus, den es schon gibt, und meldet sich dort mit dem Access-Token eines Bot-Kontos
an. Viele Gliederungen haben keinen eigenen Matrix-Server.

## Entscheidung

Lifeline Hub liefert **keinen** Homeserver mit und betreibt keinen für Organisationen. Wer keinen
Matrix-Server hat, findet in [`docs/betrieb/matrix-homeserver.md`](../betrieb/matrix-homeserver.md),
welche Wege es gibt und was der Hub von einem Homeserver braucht. Dazu kommt eine Vorlage, um
einen Homeserver zum Ausprobieren neben dem Hub zu betreiben (Ruben, 24.12.2026: „Anleitung aber
auch neben dem Hub betreiben, um auszuprobieren“): [`docs/betrieb/matrix-probe/`](../betrieb/matrix-probe/),
Tuwunel hinter Caddy, ohne Föderation, nicht im Abbild. Am Code ändert sich nichts.

Die Vorlage ist am 24.12.2026 durchgespielt: Abbild 1.0.0-alpha.259 daneben, Konten per
Registrierungs-Token in Element Web, ein freigegebener Lagebericht kam verschlüsselt im Raum an.
Dabei fiel auf, dass Element den Lagebericht mit sichtbarem Markdown zeigt (`##`, `**`); das ist
ein eigener Fehler des Ausgangs (LLH-2665), unabhängig vom Homeserver.

## Varianten

| Variante | Was sie bedeutet | Ergebnis |
| --- | --- | --- |
| (a) Mitliefern | Homeserver (Tuwunel oder Synapse) im Paket bzw. neben dem Hub, Anmeldung über die OIDC-Anmeldung des Hubs (MSC3861, Matrix Authentication Service), Bot und Lageraum je Einsatz automatisch | verworfen |
| (b) Betriebsanleitung | Kapitel für Orgs ohne Matrix-Server samt Probe-Vorlage neben dem Hub, der Hub bleibt, wie er ist | **gewählt** |
| (c) Als Dienst betreiben | das Projekt hostet je Kunde einen Homeserver | verworfen |
| (d) Nichts tun | nur diese Notiz, keine Anleitung | verworfen: die Frage „wir haben keinen Matrix-Server“ käme bei jeder Einweisung wieder |

## Begründung, entlang der offenen Fragen

**Form.** Der Hub ist ein Prozess, eine Binary mit SQLite, auf dem ELW-Notebook genauso wie beim
Hoster (`docs/architektur/07-verteilungssicht.md`). Ein Homeserver ist ein zweiter Dienst mit
eigener Datenbank, eigenem Update-Takt und eigenen Sicherheitsmeldungen. Mitgeliefert hieße: jede
Sicherheitslücke des Homeservers wird eine Lücke unseres Pakets, jede Bruchänderung (Tuwunel
v2.1.0 vom 25.11.2026 verlegte etwa den SSO-Callback) ein Release von uns.

**Föderation.** Lageräume für Externe Stellen brauchen einen Server, der aus dem Internet
erreichbar ist und mit den Servern der Stellen föderiert. Behörden-Netze entscheiden das selbst:
der BundesMessenger Core föderiert nur mit anderen BundesMessenger-Core-Servern, der TI-Messenger
steht unter Zulassung der gematik. Ein Hub-eigener Homeserver käme dort nicht leichter hinein als
der Server einer Hilfsorganisation.

**Konten.** Externe ohne Matrix bräuchten Gastkonten und einen Client. Damit würde das Projekt
einen Messenger ausrollen. Externe erreichen wir heute per Mail und über das Lagebild für Externe
(LLH-1496); Externe mit Matrix über den Ausgang an ihren eigenen Server.

**Betrieb ohne Netz.** Ein Homeserver am ELW ohne Netz erreicht keine Externe Stelle. Den
Matrix-Ausgang vom gekoppelten ELW gibt es ohnehin nicht (Geheimnisse fließen nicht dorthin,
Nicht-Ziel von LLH-2094). Für die eigenen Leute vor Ort bliebe nur ein Chat, und den hat der Hub.

**Abgrenzung zum Chat.** `crates/lifeline-fachmodule/src/chat` trägt Kanäle und Nachrichten je Einsatz, mit Erwähnungen,
Spiegel und ETB. Ein Homeserver für die eigenen Kräfte wäre eine Doppelung mit zweitem Konto,
zweiter Oberfläche und zweiter Aufbewahrung.

**Recht.** Wer einen Messenger für Dritte betreibt, bietet einen nummernunabhängigen
interpersonellen Telekommunikationsdienst an. Melden muss man ihn nach § 5 TKG nicht, es gelten
aber Fernmeldegeheimnis und Sicherheitspflichten
([BNetzA, NI-ICS](https://bundesnetzagentur.de/DE/Fachthemen/Digitales/Onlinekommunikationsdienste/NIICS/start.html)).
Bei (c) wäre das Projekt dieser Anbieter, mit Auftragsverarbeitung je Kunde. Bei (b) bleibt es
die Organisation, die ihren Server betreibt, wie heute bei Mailserver und OIDC-Anbieter. Die
Probe-Vorlage ändert daran nichts: sie läuft ohne Föderation, und wer sie startet, betreibt sie.

## Wann neu prüfen

- Der Hub soll Nachrichten aus Matrix-Räumen **empfangen** oder Lageräume selbst anlegen.
- Mehrere Organisationen fragen ausdrücklich nach einem mitgelieferten Server.
- Für BOS entsteht ein föderiertes Matrix-Netz, dem eigene Server beitreten können.

Dann ist das eine neue ADR, die ADR-0195 ersetzt.

## Quellen (abgerufen 23. und 24.12.2026)

- Bundesnetzagentur, Meldepflicht:
  <https://www.bundesnetzagentur.de/DE/Fachthemen/Telekommunikation/Unternehmenspflichten/Meldepflicht/start.html>
- Bundesnetzagentur, Einstufung von NI-ICS:
  <https://bundesnetzagentur.de/DE/Fachthemen/Digitales/Onlinekommunikationsdienste/NIICS/start.html>
- BundesMessenger: <https://element.io/matrix-in-germany/projects/bundesmessenger>
- Synapse (AGPL-3.0): <https://github.com/element-hq/synapse>
- ESS Community: <https://element.io/blog/ess-elements-distribution-for-matrix-deployments/>
- Tuwunel: <https://github.com/matrix-construct/tuwunel> (Vorlage auf v2.1.1), v2.1.0:
  <https://newreleases.io/project/github/matrix-construct/tuwunel/release/v2.1.0>
