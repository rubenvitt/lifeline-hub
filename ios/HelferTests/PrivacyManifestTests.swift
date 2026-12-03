import XCTest

/// Privacy-Manifest der Helfer-App im gebauten Bündel (LLH-2404). Der Test läuft in der App
/// (Testhost), `Bundle.main` ist also das App-Bündel. Was die App an den Server der Kopplung
/// schickt, gilt vorsichtig als erhoben (wie LLH-2071 bei der Lifeline-App): verknüpft, nur für die
/// App-Funktion, ohne Tracking. Wer hier einen Typ ändert, ändert die Angabe „App-Datenschutz“ in
/// App Store Connect und die Liste in `docs/betrieb/helfer-app.md` („App Store“) gleich mit.
final class PrivacyManifestTests: XCTestCase {
    private func manifest() throws -> [String: Any] {
        let url = try XCTUnwrap(Bundle.main.url(forResource: "PrivacyInfo", withExtension: "xcprivacy"))
        return try XCTUnwrap(
            PropertyListSerialization.propertyList(from: try Data(contentsOf: url), format: nil)
                as? [String: Any])
    }

    func testDieAppVerfolgtNiemanden() throws {
        let manifest = try manifest()
        XCTAssertEqual(manifest["NSPrivacyTracking"] as? Bool, false)
        XCTAssertEqual((manifest["NSPrivacyTrackingDomains"] as? [String])?.count, 0)
    }

    /// Name, Telefon und Qualifikationen (Profil, ADR-0153), Standort und Push-Token.
    func testErhobenSindNurDieDatenDerAnmeldung() throws {
        let erhoben = try manifest()["NSPrivacyCollectedDataTypes"] as? [[String: Any]] ?? []
        XCTAssertEqual(
            erhoben.compactMap { $0["NSPrivacyCollectedDataType"] as? String },
            [
                "NSPrivacyCollectedDataTypeName",
                "NSPrivacyCollectedDataTypePhoneNumber",
                "NSPrivacyCollectedDataTypePreciseLocation",
                "NSPrivacyCollectedDataTypeDeviceID",
                "NSPrivacyCollectedDataTypeOtherDataTypes",
            ])
        for eintrag in erhoben {
            let typ = eintrag["NSPrivacyCollectedDataType"] as? String ?? "?"
            XCTAssertEqual(eintrag["NSPrivacyCollectedDataTypeLinked"] as? Bool, true, typ)
            XCTAssertEqual(eintrag["NSPrivacyCollectedDataTypeTracking"] as? Bool, false, typ)
            XCTAssertEqual(
                eintrag["NSPrivacyCollectedDataTypePurposes"] as? [String],
                ["NSPrivacyCollectedDataTypePurposeAppFunctionality"], typ)
        }
    }

    /// CA92.1: zuletzt eingegebener Anzeigename; 1C8F.1: Pausieranfrage der Live-Aktivität.
    func testRequiredReasonIstNurUserDefaults() throws {
        let apis = try manifest()["NSPrivacyAccessedAPITypes"] as? [[String: Any]] ?? []
        XCTAssertEqual(apis.count, 1)
        XCTAssertEqual(
            apis.first?["NSPrivacyAccessedAPIType"] as? String, "NSPrivacyAccessedAPICategoryUserDefaults")
        XCTAssertEqual(apis.first?["NSPrivacyAccessedAPITypeReasons"] as? [String], ["CA92.1", "1C8F.1"])
    }
}
