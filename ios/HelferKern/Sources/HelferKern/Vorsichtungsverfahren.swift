// Erzeugt aus crates/lifeline-fachmodule/src/helfer/vorsichtung.json von scripts/vorsichtung-nativ.mjs — nicht von Hand ändern.

extension Vorsichtungsverfahren {
    /// Die eingebauten Verfahren in der Reihenfolge der Quelle.
    public static let alle: [Vorsichtungsverfahren] = [
        Vorsichtungsverfahren(
            kennung: "mstart-by-2025",
            name: "mSTaRT",
            fassung: "Checkliste Vorsichtung MAN Bayern, Version 1.0 vom 30.04.2025",
            quelle: "Arbeitsgruppe 7 des Rettungsdienstausschusses Bayern, Empfehlung 01/07-2025; Nachfolger von „mSTaRT – Modell Bayern“ 1.1 (2014)",
            lage: [
                "Kann sicher gesichtet werden? Vorsicht bei lebensbedrohlicher Einsatzlage, auffälligem Geruch (Knoblauch, Senf, Heu, Bittermandel, Chlor) und bei mehr als einem Vergifteten.",
            ],
            schritte: [
                Vorsichtungsschritt(
                    kennung: "gehfaehig", zeichen: "", art: .frage,
                    frage: "Gehfähig?",
                    merkmale: "Zur Sammelstelle schicken.",
                    kategorie: .sk3, grund: "Gehfähig"),
                Vorsichtungsschritt(
                    kennung: "toedlich", zeichen: "", art: .frage,
                    frage: "Tödliche Verletzung?",
                    merkmale: "Zum Beispiel Abtrennung des Kopfes oder Durchtrennung des Körpers.",
                    kategorie: .tot, grund: "Tödliche Verletzung"),
                Vorsichtungsschritt(
                    kennung: "blutung", zeichen: "c", art: .massnahme,
                    frage: "Kritische Blutung?",
                    massnahme: "Tourniquet anlegen, sonst Druck durch Helfer."),
                Vorsichtungsschritt(
                    kennung: "atemwege", zeichen: "A", art: .frage,
                    frage: "Atemwege nur mit Hilfe offen?",
                    merkmale: "Wendl-Tubus oder Seitenlage nötig.",
                    kategorie: .sk1, grund: "Atemwege offenhalten"),
                Vorsichtungsschritt(
                    kennung: "stridor", zeichen: "A", art: .frage,
                    frage: "Inhalationstrauma mit Stridor?",
                    merkmale: "",
                    kategorie: .sk1, grund: "Inhalationstrauma mit Stridor"),
                Vorsichtungsschritt(
                    kennung: "atemfrequenz", zeichen: "B", art: .frage,
                    frage: "Atemfrequenz unter 10 oder über 30 pro Minute?",
                    merkmale: "Kind unter 10 Jahren: unter 15 oder über 45 pro Minute.",
                    kategorie: .sk1, grund: "Atemfrequenz"),
                Vorsichtungsschritt(
                    kennung: "kreislauf", zeichen: "C", art: .frage,
                    frage: "Kein Puls am Handgelenk oder Rekap über 2 Sekunden?",
                    merkmale: "",
                    kategorie: .sk1, grund: "Kein Puls am Handgelenk oder Rekap verlängert"),
                Vorsichtungsschritt(
                    kennung: "befehle", zeichen: "D", art: .frage,
                    frage: "Hebt auf Aufforderung den Arm nicht?",
                    merkmale: "„Heben Sie den Arm.“",
                    kategorie: .sk1, grund: "Befolgt keine Aufforderung"),
            ],
            sonst: Vorsichtungsergebnis(kategorie: .sk2, grund: "Keiner der Punkte")),
        Vorsichtungsverfahren(
            kennung: "prior-2018",
            name: "PRIOR",
            fassung: "PRIOR erweitert 2018",
            quelle: "BBK und DGKM; „PRIOR“ ist eine eingetragene Marke (DPMA 302014060543) und wird hier nur als Name des Verfahrens genannt",
            lage: [
                "Anschlag? Eigenschutz. Gesichtet wird erst, wenn die Polizei Betroffene aus dem Gefahrenbereich gerettet hat.",
                "CBRN-Lage? Eigenschutz. Gesichtet wird erst nach Rettung durch die Feuerwehr, kontaminierte Betroffene nach PRIOR-CBRN.",
            ],
            schritte: [
                Vorsichtungsschritt(
                    kennung: "blutung", zeichen: "!", art: .massnahme,
                    frage: "Lebensbedrohliche Blutung?",
                    massnahme: "Blutung stoppen. Schnellstmöglich transportieren lassen."),
                Vorsichtungsschritt(
                    kennung: "atemweg", zeichen: "A", art: .frage,
                    frage: "Bewusstlos oder Atemweg verlegt oder bedroht?",
                    merkmale: "Sofort: Atemwege freimachen, Seitenlage, starke Blutung stoppen. Kind: auch Zyanose.",
                    kategorie: .sk1, grund: "Bewusstlos oder Atemweg bedroht"),
                Vorsichtungsschritt(
                    kennung: "atmung", zeichen: "B", art: .frage,
                    frage: "Atemstörung?",
                    merkmale: "Atemstillstand, deutlich gestörte Atemfrequenz, lautes krankhaftes Atemgeräusch. Kind: auch Nasenflügeln.",
                    kategorie: .sk1, grund: "Atemstörung"),
                Vorsichtungsschritt(
                    kennung: "kreislauf", zeichen: "C", art: .frage,
                    frage: "Kreislaufstörung?",
                    merkmale: "Kein Puls am Handgelenk, Nagelbettfüllung deutlich verzögert, starke Blutung. Kind: auch Blässe.",
                    kategorie: .sk1, grund: "Kreislaufstörung"),
                Vorsichtungsschritt(
                    kennung: "bewusstsein", zeichen: "D", art: .frage,
                    frage: "Bewusstseinsstörung?",
                    merkmale: "Desorientiert bis somnolent, folgt einfachen Anweisungen nicht. Kind: auch Lethargie.",
                    kategorie: .sk1, grund: "Bewusstseinsstörung"),
                Vorsichtungsschritt(
                    kennung: "schmerz", zeichen: "E", art: .frage,
                    frage: "Starke Schmerzen am Körperstamm?",
                    merkmale: "Brustkorb, Bauch, Becken. Kind: auch punktförmige Hauteinblutungen.",
                    kategorie: .sk1, grund: "Starke Schmerzen am Körperstamm"),
                Vorsichtungsschritt(
                    kennung: "liegend", zeichen: "", art: .frage,
                    frage: "Muss liegen, kann nicht ohne Hilfe gehen?",
                    merkmale: "",
                    kategorie: .sk2, grund: "Nicht gehfähig"),
            ],
            sonst: Vorsichtungsergebnis(kategorie: .sk3, grund: "Gehfähig")),
        Vorsichtungsverfahren(
            kennung: "tacstart-2018",
            name: "tacSTART",
            fassung: "Checkliste Vorsichtung nach Ladehof et al. 2018",
            quelle: "Ladehof et al., Notfall + Rettungsmedizin 2018; abgebildet in Wunderlich et al., Notfall + Rettungsmedizin 2024",
            lage: [
                "Sicherheit gegeben, Strukturen im Aufbau, Erstmeldung abgesetzt?",
                "Zuruf: „Wer mich hört, hebt Arm oder Bein!“ Wer reagiert, wird nachrangig gesichtet.",
                "Auffindesituation merken: Sturz, Nähe zur Explosion, geschlossener Raum, Überrollen.",
            ],
            schritte: [
                Vorsichtungsschritt(
                    kennung: "gehfaehig", zeichen: "", art: .frage,
                    frage: "Gehfähig?",
                    merkmale: "In Sicherheit schicken.",
                    kategorie: .sk3, grund: "Gehfähig"),
                Vorsichtungsschritt(
                    kennung: "blutung", zeichen: "<C>", art: .massnahme,
                    frage: "Kritische Blutung?",
                    massnahme: "Tourniquet anlegen, sonst Druckverband oder Druck durch Helfer."),
                Vorsichtungsschritt(
                    kennung: "toedlich", zeichen: "", art: .frage,
                    frage: "Tödliche Verletzung oder keine Atmung nach Freimachen der Atemwege?",
                    merkmale: "",
                    kategorie: .tot, grund: "Tödliche Verletzung oder keine Atmung"),
                Vorsichtungsschritt(
                    kennung: "atemwege", zeichen: "A", art: .frage,
                    frage: "Atemwege nur mit Hilfe offen?",
                    merkmale: "Stabile Seitenlage, Wendl- oder Guedel-Tubus nötig.",
                    kategorie: .sk1, grund: "Atemwege offenhalten"),
                Vorsichtungsschritt(
                    kennung: "atemfrequenz", zeichen: "B", art: .frage,
                    frage: "Atemfrequenz über 30 oder unter 10 pro Minute?",
                    merkmale: "10 Sekunden zählen. Fachpersonal: auch inspiratorischer Stridor.",
                    kategorie: .sk1, grund: "Atemfrequenz"),
                Vorsichtungsschritt(
                    kennung: "kreislauf", zeichen: "C", art: .frage,
                    frage: "Kein Puls am Handgelenk oder Rekap über 2 Sekunden?",
                    merkmale: "10 Sekunden prüfen.",
                    kategorie: .sk1, grund: "Kein Puls am Handgelenk oder Rekap verlängert"),
                Vorsichtungsschritt(
                    kennung: "befehle", zeichen: "D", art: .frage,
                    frage: "Befolgt einfache Aufforderungen nicht?",
                    merkmale: "Keine gezielte Bewegung auf Aufforderung.",
                    kategorie: .sk1, grund: "Befolgt keine Aufforderung"),
            ],
            sonst: Vorsichtungsergebnis(kategorie: .sk2, grund: "Keiner der Punkte")),
    ]
}
