import XCTest

@testable import LifelineKern

/// Anmeldungen am Push-Kanal je Server (`PushAnmeldungen`): eine stabile Kennung je Server, die
/// Zuordnung zurück und das Entfernen mit allen betroffenen Kennungen.
final class PushAnmeldungenTests: XCTestCase {
    func testKennungIstJeServerStabil() {
        var anmeldungen = PushAnmeldungen()
        let a = UUID()
        let b = UUID()
        let kennungA = anmeldungen.kennung(fuer: a)
        XCTAssertEqual(anmeldungen.kennung(fuer: a), kennungA)
        XCTAssertNotEqual(anmeldungen.kennung(fuer: b), kennungA)
        XCTAssertNotNil(UUID(uuidString: kennungA))
        XCTAssertEqual(anmeldungen.server(zu: kennungA), a)
        XCTAssertNil(anmeldungen.server(zu: UUID().uuidString))
    }

    /// `push_state` fragt nur nach und darf dabei keine Kennung anlegen.
    func testVorhandeneKennungLegtKeineAn() {
        var anmeldungen = PushAnmeldungen()
        let server = UUID()
        XCTAssertNil(anmeldungen.vorhandeneKennung(fuer: server))
        XCTAssertEqual(anmeldungen, PushAnmeldungen())
        let kennung = anmeldungen.kennung(fuer: server)
        XCTAssertEqual(anmeldungen.vorhandeneKennung(fuer: server), kennung)
        anmeldungen.entfernen(server: server)
        XCTAssertNil(anmeldungen.vorhandeneKennung(fuer: server))
    }

    func testEntfernenLiefertDieKennungenDesServers() {
        var anmeldungen = PushAnmeldungen()
        let a = UUID()
        let b = UUID()
        let kennungA = anmeldungen.kennung(fuer: a)
        let kennungB = anmeldungen.kennung(fuer: b)
        XCTAssertEqual(anmeldungen.entfernen(server: a), [kennungA])
        XCTAssertNil(anmeldungen.server(zu: kennungA))
        XCTAssertEqual(anmeldungen.server(zu: kennungB), b)
        XCTAssertEqual(anmeldungen.entfernen(server: a), [])
        // Nach dem Entfernen entsteht eine neue Kennung, nie die alte.
        XCTAssertNotEqual(anmeldungen.kennung(fuer: a), kennungA)
    }

    /// Entfernt die App einen Server, bleibt seine Abmeldung liegen, bis der Server sie
    /// bestätigt: sonst pusht er weiter, und die Meldungen ließen sich nicht mehr abstellen.
    func testEntfernenMitAbmeldungLegtSieAbBisSieErledigtIst() throws {
        var anmeldungen = PushAnmeldungen()
        let a = UUID()
        let b = UUID()
        let adresse = try ServerAdresse.parse("https://elw.example")
        let kennungA = anmeldungen.kennung(fuer: a)
        let kennungB = anmeldungen.kennung(fuer: b)
        XCTAssertEqual(anmeldungen.ausstehend, [])
        XCTAssertEqual(
            anmeldungen.entfernen(server: a, abmeldenBei: adresse) { "n-\($0)" }, [kennungA])
        XCTAssertEqual(
            anmeldungen.ausstehend,
            [AusstehendeAbmeldung(kennung: kennungA, adresse: adresse, nachweis: "n-\(kennungA)")])
        // Die Extension kennt den Server nicht mehr und zeigt den Rückfall.
        XCTAssertNil(anmeldungen.server(zu: kennungA))
        XCTAssertNil(anmeldungen.vorhandeneKennung(fuer: a))
        XCTAssertEqual(anmeldungen.entfernen(server: a, abmeldenBei: adresse) { _ in "x" }, [])
        XCTAssertEqual(anmeldungen.ausstehend.count, 1, "ohne Kennung nichts Neues")
        anmeldungen.abgemeldet(kennung: UUID().uuidString)
        XCTAssertEqual(anmeldungen.ausstehend.count, 1)
        anmeldungen.abgemeldet(kennung: kennungA)
        XCTAssertEqual(anmeldungen.ausstehend, [])
        XCTAssertEqual(anmeldungen.server(zu: kennungB), b)
    }

    /// `push_unregister` der Seite: dort hat die Oberfläche schon abgemeldet; nichts bleibt
    /// liegen.
    func testEntfernenOhneAbmeldungLegtNichtsAb() {
        var anmeldungen = PushAnmeldungen()
        let a = UUID()
        let kennung = anmeldungen.kennung(fuer: a)
        XCTAssertEqual(anmeldungen.entfernen(server: a), [kennung])
        XCTAssertEqual(anmeldungen.ausstehend, [])
    }

    /// Erledigt ist eine Abmeldung, wenn der Server antwortet und ein neuer Versuch nichts ändern
    /// würde (2xx; 4xx wie 404 ohne iOS-Push oder 403); ohne Antwort, bei 5xx, 408 und 429 bleibt
    /// sie für den nächsten Anlass liegen.
    func testErledigtNachDerAntwortDesServers() {
        for status in [200, 204, 400, 403, 404, 410, 422] {
            XCTAssertTrue(AusstehendeAbmeldung.isErledigt(status: status), "\(status)")
        }
        for status: Int? in [nil, 301, 408, 429, 500, 502, 503] {
            XCTAssertFalse(
                AusstehendeAbmeldung.isErledigt(status: status), "\(String(describing: status))")
        }
    }

    func testAusstehendeAbmeldungenUeberstehenSpeichernUndLaden() throws {
        let verzeichnis = FileManager.default.temporaryDirectory
            .appendingPathComponent("push-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: verzeichnis) }
        let ablage = Pushablage(verzeichnis: verzeichnis)
        var anmeldungen = PushAnmeldungen()
        let server = UUID()
        _ = anmeldungen.kennung(fuer: UUID())
        _ = anmeldungen.kennung(fuer: server)
        let adresse = try ServerAdresse.parse("https://elw.example")
        anmeldungen.entfernen(server: server, abmeldenBei: adresse) { _ in "nachweis" }
        try ablage.save(anmeldungen)
        XCTAssertEqual(try ablage.load(), anmeldungen)
        XCTAssertEqual(try ablage.load().ausstehend.count, 1)
        XCTAssertEqual(try ablage.load().ausstehend.first?.nachweis, "nachweis")
    }

    /// HUEL-02 (LLH-2207): beim Entfernen liegt der Nachweis in der Abmeldung, der Schlüssel fällt
    /// sofort. Der Server prüft nur `HMAC(Schlüssel, "abmelden:" + Kennung)` (deterministisch),
    /// der Schlüssel wird für die Abmeldung also nicht mehr gebraucht; blieb er bis zur Antwort,
    /// entschlüsselte die Extension bei 5xx oder ohne Antwort für immer weiter.
    func testEntfernenLegtDenNachweisAbUndNenntDieSchluesselZumLoeschen() throws {
        var anmeldungen = PushAnmeldungen()
        let server = UUID()
        let kennung = anmeldungen.kennung(fuer: server)
        let adresse = try ServerAdresse.parse("https://elw.example")
        var gefragt: [String] = []
        let weg = anmeldungen.entfernen(server: server, abmeldenBei: adresse) {
            gefragt.append($0)
            return "nachweis-\($0)"
        }
        XCTAssertEqual(weg, [kennung], "Schlüssel dieser Kennung jetzt löschen")
        XCTAssertEqual(gefragt, [kennung])
        XCTAssertEqual(anmeldungen.ausstehend.first?.nachweis, "nachweis-\(kennung)")
    }

    /// Ohne Schlüssel gibt es keinen Nachweis: die Abmeldung liegt trotzdem aus, ohne ihn (wie
    /// bisher; `abmeldenAusstehende` behandelt sie als erledigt).
    func testEntfernenOhneSchluesselLegtDieAbmeldungOhneNachweisAb() throws {
        var anmeldungen = PushAnmeldungen()
        let server = UUID()
        let kennung = anmeldungen.kennung(fuer: server)
        let adresse = try ServerAdresse.parse("https://elw.example")
        anmeldungen.entfernen(server: server, abmeldenBei: adresse) { _ in nil }
        XCTAssertEqual(
            anmeldungen.ausstehend, [AusstehendeAbmeldung(kennung: kennung, adresse: adresse)])
        XCTAssertNil(anmeldungen.ausstehend.first?.nachweis)
    }

    /// Eine `push.json` von vor HUEL-02 hat Abmeldungen ohne `nachweis`; sie bleibt lesbar.
    func testAlteAbmeldungOhneNachweisBleibtLesbar() throws {
        let json = #"""
            {"kennungen":[],"ausstehend":[{"kennung":"k-1","adresse":"https://elw.example"}]}
            """#
        let gelesen = try JSONDecoder().decode(PushAnmeldungen.self, from: Data(json.utf8))
        XCTAssertEqual(gelesen.ausstehend.count, 1)
        XCTAssertEqual(gelesen.ausstehend.first?.kennung, "k-1")
        XCTAssertNil(gelesen.ausstehend.first?.nachweis)
    }

    /// Ohne Nachweis schreibt die Ablage das Feld nicht, mit ihm steht es neben Kennung und
    /// Adresse.
    func testNachweisStehtInDerAblage() throws {
        let adresse = try ServerAdresse.parse("https://elw.example")
        let mit = try JSONSerialization.jsonObject(
            with: JSONEncoder().encode(
                AusstehendeAbmeldung(kennung: "k-1", adresse: adresse, nachweis: "n")))
            as? [String: Any]
        XCTAssertEqual(mit?["nachweis"] as? String, "n")
        let ohne = try JSONSerialization.jsonObject(
            with: JSONEncoder().encode(AusstehendeAbmeldung(kennung: "k-1", adresse: adresse)))
            as? [String: Any]
        XCTAssertEqual(ohne.map { Set($0.keys) }, ["kennung", "adresse"])
    }

    private struct NutzlastFall: Decodable {
        let kennung: String
        let nachweis: String
    }

    private struct NutzlastFaelle: Decodable { let faelle: [NutzlastFall] }

    /// Migration beim Start: eine Abmeldung ohne Nachweis bekommt ihn aus dem noch vorhandenen
    /// Schlüssel (hier der Nachweis des gemeinsamen Testvektors `push-nutzlast.json`, den
    /// `Entschluesseler.nachweis` in den App-Tests trifft); ihre Kennung kommt zurück, damit die
    /// App den Schlüssel nach dem Speichern löscht. Ohne Schlüssel bleibt sie, wie sie ist;
    /// eine mit Nachweis fragt nicht nach.
    func testErgaenzeNachweiseAusDemNochVorhandenenSchluessel() throws {
        let fall = try XCTUnwrap(
            GemeinsameFaelle.load("push-nutzlast.json", as: NutzlastFaelle.self).faelle.first)
        let adresse = try ServerAdresse.parse("https://elw.example")
        let json = """
            {"kennungen":[],"ausstehend":[
              {"kennung":"\(fall.kennung)","adresse":"https://elw.example"},
              {"kennung":"ohne-schluessel","adresse":"https://elw.example"},
              {"kennung":"fertig","adresse":"https://elw.example","nachweis":"alt"}
            ]}
            """
        var anmeldungen = try JSONDecoder().decode(PushAnmeldungen.self, from: Data(json.utf8))
        var gefragt: [String] = []
        let ergaenzt = anmeldungen.ergaenzeNachweise { kennung in
            gefragt.append(kennung)
            return kennung == fall.kennung ? fall.nachweis : nil
        }
        XCTAssertEqual(ergaenzt, [fall.kennung])
        XCTAssertEqual(gefragt, [fall.kennung, "ohne-schluessel"])
        XCTAssertEqual(
            anmeldungen.ausstehend,
            [
                AusstehendeAbmeldung(kennung: fall.kennung, adresse: adresse, nachweis: fall.nachweis),
                AusstehendeAbmeldung(kennung: "ohne-schluessel", adresse: adresse),
                AusstehendeAbmeldung(kennung: "fertig", adresse: adresse, nachweis: "alt"),
            ])
        XCTAssertEqual(anmeldungen.ergaenzeNachweise { _ in "neu" }, ["ohne-schluessel"])
        XCTAssertEqual(anmeldungen.ergaenzeNachweise { _ in "neu" }, [])
    }

    /// Eine `push.json` von vor den ausstehenden Abmeldungen bleibt lesbar.
    func testAlteAblageOhneAusstehendeBleibtLesbar() throws {
        let verzeichnis = FileManager.default.temporaryDirectory
            .appendingPathComponent("push-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: verzeichnis) }
        let ablage = Pushablage(verzeichnis: verzeichnis)
        var anmeldungen = PushAnmeldungen()
        let server = UUID()
        let kennung = anmeldungen.kennung(fuer: server)
        try ablage.save(anmeldungen)
        var json = try XCTUnwrap(
            JSONSerialization.jsonObject(with: Data(contentsOf: ablage.datei)) as? [String: Any])
        json.removeValue(forKey: "ausstehend")
        XCTAssertEqual(Set(json.keys), ["kennungen"])
        try JSONSerialization.data(withJSONObject: json).write(to: ablage.datei)
        let gelesen = try ablage.load()
        XCTAssertEqual(gelesen.server(zu: kennung), server)
        XCTAssertEqual(gelesen.ausstehend, [])
    }

    /// Eine unlesbare `push.json` (etwa aus einer späteren Version) legte Push sonst dauerhaft
    /// still: `registerPush` scheiterte immer, das Entfernen eines Servers merkte keine Abmeldung.
    /// Beim Start kommt sie als `push.defekt.json` beiseite (wie `Serverablage.loadOrRecover`),
    /// eine ältere dort wird ersetzt; danach gilt die Ablage als leer.
    func testEineUnlesbareAblageWirdBeiseitegelegt() throws {
        let verzeichnis = FileManager.default.temporaryDirectory
            .appendingPathComponent("push-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: verzeichnis) }
        let ablage = Pushablage(verzeichnis: verzeichnis)
        let beiseite = verzeichnis.appendingPathComponent("push.defekt.json")
        try FileManager.default.createDirectory(at: verzeichnis, withIntermediateDirectories: true)
        try Data("alt".utf8).write(to: beiseite)
        try Data(#"{"kennungen":7}"#.utf8).write(to: ablage.datei)
        XCTAssertThrowsError(try ablage.load())

        XCTAssertTrue(ablage.recoverIfUnreadable())
        XCTAssertEqual(try Data(contentsOf: beiseite), Data(#"{"kennungen":7}"#.utf8))
        XCTAssertFalse(FileManager.default.fileExists(atPath: ablage.datei.path))
        XCTAssertEqual(try ablage.load(), PushAnmeldungen())
        XCTAssertFalse(ablage.recoverIfUnreadable())
    }

    /// Eine lesbare Ablage und eine fehlende bleiben, wie sie sind.
    func testEineLesbareAblageBleibtLiegen() throws {
        let verzeichnis = FileManager.default.temporaryDirectory
            .appendingPathComponent("push-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: verzeichnis) }
        let ablage = Pushablage(verzeichnis: verzeichnis)
        XCTAssertFalse(ablage.recoverIfUnreadable())
        var anmeldungen = PushAnmeldungen()
        _ = anmeldungen.kennung(fuer: UUID())
        try ablage.save(anmeldungen)
        XCTAssertFalse(ablage.recoverIfUnreadable())
        XCTAssertEqual(try ablage.load(), anmeldungen)
        XCTAssertFalse(
            FileManager.default.fileExists(
                atPath: verzeichnis.appendingPathComponent("push.defekt.json").path))
    }

    func testDieAnmeldungenUeberstehenSpeichernUndLaden() throws {
        let verzeichnis = FileManager.default.temporaryDirectory
            .appendingPathComponent("push-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: verzeichnis) }
        let ablage = Pushablage(verzeichnis: verzeichnis)
        XCTAssertEqual(try ablage.load(), PushAnmeldungen())
        var anmeldungen = PushAnmeldungen()
        let server = UUID()
        let kennung = anmeldungen.kennung(fuer: server)
        try ablage.save(anmeldungen)
        let gelesen = try ablage.load()
        XCTAssertEqual(gelesen, anmeldungen)
        XCTAssertEqual(gelesen.server(zu: kennung), server)
        XCTAssertEqual(ablage.datei.lastPathComponent, "push.json")
    }
}
