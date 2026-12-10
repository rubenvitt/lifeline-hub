import Security
import XCTest

@testable import LifelineHelfer

/// Geräteschlüssel mit Heimat in einem Eintrag, den auch der Mitteilungsdienst liest (ADR-0176);
/// der Umzug aus dem Eintrag älterer Versionen. Im Simulator ohne Signatur antwortet der
/// Schlüsselbund nur mit -34018; deshalb ein Speicher im Arbeitsspeicher, der Abfragen wie der
/// Schlüsselbund trifft: eine Abfrage ohne Gruppe trifft Einträge jeder Gruppe.
final class GeraeteschluesselTests: XCTestCase {
    let heimat = URL(string: "https://hub.musterstadt.example/")!
    static let gruppe = "group.dev.rubeen.lifeline.helfer"
    /// Gruppe eines Eintrags, der ohne Gruppe angelegt wurde (die erste der App).
    static let standardgruppe = "TEAMID.dev.rubeen.lifeline.helfer"

    final class Speicher {
        var eintraege: [[String: Any]] = []

        private func trifft(_ eintrag: [String: Any], _ abfrage: [String: Any]) -> Bool {
            for k in [kSecAttrService, kSecAttrAccount, kSecAttrAccessGroup] as [CFString] {
                if let wert = abfrage[k as String] as? String, eintrag[k as String] as? String != wert {
                    return false
                }
            }
            return true
        }

        var zugriff: Schluesselzugriff {
            Schluesselzugriff(
                kopieren: { abfrage in
                    self.eintraege.first { self.trifft($0, abfrage) }?[kSecValueData as String] as? Data
                },
                anlegen: { neu in
                    var neu = neu
                    if neu[kSecAttrAccessGroup as String] == nil {
                        neu[kSecAttrAccessGroup as String] = GeraeteschluesselTests.standardgruppe
                    }
                    if self.eintraege.contains(where: { self.trifft($0, neu) }) { return errSecDuplicateItem }
                    self.eintraege.append(neu)
                    return errSecSuccess
                },
                loeschen: { abfrage in self.eintraege.removeAll { self.trifft($0, abfrage) } })
        }
    }

    private func ablage(_ speicher: Speicher) -> Geraeteschluessel {
        Geraeteschluessel(
            dienst: "dev.rubeen.lifeline.helfer.heimat", gruppe: Self.gruppe,
            alterDienst: "dev.rubeen.lifeline.helfer.geraet", zugriff: speicher.zugriff)
    }

    /// Ein Eintrag, wie ihn Versionen vor LLH-2569 schrieben (`Heimatablage`, ohne Gruppe).
    private func legeAltenAn(_ ablage: Geraeteschluessel, _ schluessel: String) {
        var eintrag = ablage.alteAbfrage
        eintrag[kSecValueData as String] = Data(schluessel.utf8)
        XCTAssertEqual(ablage.zugriff.anlegen(eintrag), errSecSuccess)
    }

    private func alter(_ ablage: Geraeteschluessel) -> Data? { ablage.zugriff.kopieren(ablage.alteAbfrage) }

    func testSpeichernLesenLoeschenInDerGruppe() throws {
        let speicher = Speicher()
        let ablage = ablage(speicher)
        XCTAssertNil(ablage.lesen())
        try ablage.speichern(.init(server: heimat, schluessel: "llh_hg_eins"))
        XCTAssertEqual(ablage.lesen(), .init(server: heimat, schluessel: "llh_hg_eins"))
        XCTAssertEqual(speicher.eintraege.first?[kSecAttrAccessGroup as String] as? String, Self.gruppe)
        XCTAssertEqual(
            speicher.eintraege.first?[kSecAttrAccessible as String] as? String,
            kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly as String)
        try ablage.speichern(.init(server: heimat, schluessel: "llh_hg_zwei"))
        XCTAssertEqual(ablage.lesen()?.schluessel, "llh_hg_zwei", "ein neuer ersetzt den alten")
        XCTAssertEqual(speicher.eintraege.count, 1)
        ablage.loeschen()
        XCTAssertNil(ablage.lesen())
    }

    func testDerUmzugNimmtDenAltenMitUndLoeschtIhnDanach() {
        let speicher = Speicher()
        let ablage = ablage(speicher)
        legeAltenAn(ablage, "llh_hg_alt")
        ablage.umziehen(heimat: heimat)
        XCTAssertEqual(ablage.lesen(), .init(server: heimat, schluessel: "llh_hg_alt"))
        XCTAssertNil(alter(ablage), "der alte Eintrag ist weg")
        ablage.umziehen(heimat: heimat)
        XCTAssertEqual(
            ablage.lesen(), .init(server: heimat, schluessel: "llh_hg_alt"), "ein zweiter Umzug ändert nichts")
        XCTAssertEqual(speicher.eintraege.count, 1)
    }

    func testOhneAltenEintragOderOhneHeimatZiehtNichtsUm() {
        let speicher = Speicher()
        let ablage = ablage(speicher)
        ablage.umziehen(heimat: heimat)
        XCTAssertNil(ablage.lesen())
        legeAltenAn(ablage, "llh_hg_alt")
        ablage.umziehen(heimat: nil)
        XCTAssertNil(ablage.lesen())
        XCTAssertNotNil(alter(ablage), "ohne Heimat bleibt der alte, wo er ist")
    }

    /// Scheitert das Anlegen in der Gruppe, bleibt der alte Eintrag.
    func testScheitertDasAnlegenBleibtDerAlte() {
        let speicher = Speicher()
        var ablage = ablage(speicher)
        legeAltenAn(ablage, "llh_hg_alt")
        let anlegen = ablage.zugriff.anlegen
        ablage.zugriff.anlegen = { neu in
            neu[kSecAttrAccessGroup as String] == nil ? anlegen(neu) : errSecMissingEntitlement
        }
        ablage.umziehen(heimat: heimat)
        XCTAssertNil(ablage.lesen())
        XCTAssertNotNil(alter(ablage))
    }

    func testEinNeuererEintragGewinntGegenDenAlten() throws {
        let speicher = Speicher()
        let ablage = ablage(speicher)
        try ablage.speichern(.init(server: heimat, schluessel: "llh_hg_neu"))
        legeAltenAn(ablage, "llh_hg_alt")
        ablage.umziehen(heimat: heimat)
        XCTAssertEqual(ablage.lesen()?.schluessel, "llh_hg_neu")
        XCTAssertNil(alter(ablage))
    }

    /// Die Heimatablage liest und schreibt den Schlüssel über diesen Eintrag; eine neue Heimat ohne
    /// Schlüssel nimmt auch den alten Eintrag.
    func testDieHeimatablageNutztDenEintrag() throws {
        let speicher = Speicher()
        let ablage = ablage(speicher)
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "GeraeteschluesselTests-\(UUID().uuidString)"))
        let heimatablage = Heimatablage(defaults: defaults, schluesselbund: ablage)
        heimatablage.speichereHeimat(heimat, schluessel: "llh_hg_eins", freischaltung: .beantragt, beantragtAm: nil)
        XCTAssertEqual(ablage.lesen(), .init(server: heimat, schluessel: "llh_hg_eins"))
        XCTAssertEqual(heimatablage.lesen().schluessel, "llh_hg_eins")
        legeAltenAn(ablage, "llh_hg_alt")
        heimatablage.speichereHeimat(heimat, schluessel: nil, freischaltung: .keine, beantragtAm: nil)
        XCTAssertNil(ablage.lesen())
        XCTAssertNil(alter(ablage))
        XCTAssertNil(heimatablage.lesen().schluessel)
        // Der Umzug beim Start liest die Heimat aus den `UserDefaults`.
        legeAltenAn(ablage, "llh_hg_alt")
        heimatablage.umziehen()
        XCTAssertEqual(heimatablage.lesen().schluessel, "llh_hg_alt")
    }
}
