import Foundation
import LifelineKern
import XCTest

@testable import HelferKern

/// Liest die gemeinsamen Fälle der Helfer-App (`src-tauri/AGENTS.md`, „Gemeinsame Fälle“) wie
/// `ios/LifelineKern/Tests/LifelineKernTests/GemeinsameFaelle.swift`: eine Quelle, keine Kopie und
/// kein Symlink, gelesen über `#filePath` aus dem Repo.
enum GemeinsameFaelle {
    /// Pfad der Fälle relativ zur Repo-Wurzel; `scripts/bereiche.test.sh` sucht dieses Literal.
    static let verzeichnis = "src-tauri/faelle"

    static var wurzel: URL {
        // …/ios/HelferKern/Tests/HelferKernTests/GemeinsameFaelle.swift → Repo-Wurzel
        var url = URL(fileURLWithPath: #filePath)
        for _ in 0..<5 { url.deleteLastPathComponent() }
        return url
    }

    static func load<T: Decodable>(_ name: String, as type: T.Type = T.self) throws -> T {
        let datei = wurzel.appendingPathComponent(verzeichnis).appendingPathComponent(name)
        let daten = try Data(contentsOf: datei)
        return try JSONDecoder().decode(T.self, from: daten)
    }
}

/// QR, Deeplink, Antwortcodes, Takt, Wiederholung und Sendeplan gegen
/// `src-tauri/faelle/helfer.json` (auch `ohne_ortung`, LLH-2391).
final class HelferFaelleTests: XCTestCase {
    struct Datei: Decodable {
        let deute: [DeuteFall]
        let antwort: [AntwortFall]
        let takt: [TaktFall]
        let wiederholung: [WiederholungFall]
        let sendeplan: [SendeplanFall]
    }

    struct Ergebnis: Decodable {
        let server: String
        let code: String
    }

    struct DeuteFall: Decodable {
        let beschreibung: String
        let eingabe: String
        let ergebnis: Ergebnis?
    }

    struct AntwortFall: Decodable {
        let beschreibung: String
        let status: Int
        let grund: String?
        let entscheidung: String
    }

    struct TaktFall: Decodable {
        let beschreibung: String
        let seit_letzter_s: Double
        let bewegt_m: Double
        let senden: Bool
    }

    struct WiederholungFall: Decodable {
        let beschreibung: String
        let fehler_in_folge: Int
        let abstand_s: Int
    }

    struct Schritt: Decodable {
        let art: String
        let um_s: Double
        let gemessen_s: Double?
        let nord_m: Double?
        let antwort: String?
        let sendet: Double?
        let fordert_an: Bool?
    }

    struct SendeplanFall: Decodable {
        let beschreibung: String
        let schritte: [Schritt]
    }

    func datei() throws -> Datei { try GemeinsameFaelle.load("helfer.json", as: Datei.self) }

    func testJederGemeinsameFallVonDeuteGilt() throws {
        let faelle = try datei().deute
        XCTAssertGreaterThanOrEqual(faelle.count, 20)
        for fall in faelle {
            let ziel = deuteHelferLink(fall.eingabe)
            XCTAssertEqual(ziel?.server.absoluteString, fall.ergebnis?.server, fall.beschreibung)
            XCTAssertEqual(ziel?.code, fall.ergebnis?.code, fall.beschreibung)
        }
    }

    func testJederGemeinsameFallVonAntwortGilt() throws {
        let faelle = try datei().antwort
        XCTAssertGreaterThanOrEqual(faelle.count, 10)
        for fall in faelle {
            XCTAssertEqual(
                entscheide(status: fall.status, grund: fall.grund).rawValue, fall.entscheidung,
                fall.beschreibung)
        }
    }

    func testJederGemeinsameFallVonTaktGilt() throws {
        let faelle = try datei().takt
        XCTAssertGreaterThanOrEqual(faelle.count, 8)
        let takt = Takt()
        for fall in faelle {
            XCTAssertEqual(
                takt.soll(senden: fall.seit_letzter_s, bewegtM: fall.bewegt_m), fall.senden,
                fall.beschreibung)
        }
    }

    func testJederGemeinsameFallVonWiederholungGilt() throws {
        let faelle = try datei().wiederholung
        XCTAssertGreaterThanOrEqual(faelle.count, 5)
        for fall in faelle {
            var w = Wiederholung()
            var abstand = 0
            for _ in 0..<fall.fehler_in_folge { abstand = w.naechsterAbstandS() }
            XCTAssertEqual(abstand, fall.abstand_s, fall.beschreibung)
        }
    }

    func testJederGemeinsameFallVonSendeplanGilt() throws {
        let faelle = try datei().sendeplan
        XCTAssertGreaterThanOrEqual(faelle.count, 10)
        let start = Date(timeIntervalSince1970: 1_800_000_000)
        for fall in faelle {
            var plan = Sendeplan()
            for (i, schritt) in fall.schritte.enumerated() {
                let jetzt = start.addingTimeInterval(schritt.um_s)
                let wo = "\(fall.beschreibung), Schritt \(i + 1) (\(schritt.art))"
                let gesendet: Position?
                switch schritt.art {
                case "messung":
                    let gemessen = start.addingTimeInterval(schritt.gemessen_s ?? schritt.um_s)
                    let p = Position(
                        latitude: 50 + (schritt.nord_m ?? 0) / 111_195, longitude: 8.6, accuracy: 5,
                        recordedAt: gemessen)
                    gesendet = plan.messung(p, jetzt: jetzt)
                case "antwort":
                    let antwort = try XCTUnwrap(Antwort(rawValue: schritt.antwort ?? ""), wo)
                    gesendet = plan.antwort(antwort, jetzt: jetzt)
                case "versuch":
                    gesendet = plan.versuch(jetzt: jetzt)
                case "lebenszeichen":
                    let fordert = plan.lebenszeichen(jetzt: jetzt)
                    XCTAssertEqual(fordert, schritt.fordert_an, wo)
                    continue
                default:
                    XCTFail("unbekannte Art \(schritt.art)")
                    continue
                }
                XCTAssertEqual(
                    gesendet?.recordedAt, schritt.sendet.map { start.addingTimeInterval($0) }, wo)
            }
        }
    }

    /// Jede Entscheidung kommt in den Fällen vor; ein neuer Fall der Enum ohne Fall in der JSON
    /// fiele sonst nicht auf.
    func testDieFaelleDeckenJedeEntscheidung() throws {
        let faelle = try datei().antwort
        let genannt = Set(faelle.map(\.entscheidung))
        XCTAssertEqual(genannt, Set(Antwort.allCases.map(\.rawValue)))
    }
}

/// Profilprüfung gegen `src-tauri/faelle/helfer-profil.json` (LLH-2394); der Server prüft dieselben
/// Fälle im Rust-Test `profilfaelle_wie_die_apps`.
final class HelferProfilFaelleTests: XCTestCase {
    struct Daten: Decodable {
        let name: String
        let qualifications: [String]
        let phone: String?

        var profil: Profil { Profil(name: name, qualifikationen: qualifications, telefon: phone) }
    }

    struct Fall: Decodable {
        let name: String
        let eingabe: Daten
        let ergebnis: Daten?
        let feld: String?
    }

    struct Datei: Decodable {
        let faelle: [Fall]
    }

    /// Zeichenfolgen als Skalarwerte: Swift hielte „é“ und „e´“ sonst für gleich.
    func skalare(_ profil: Profil) -> [[UInt32]] {
        ([profil.name] + profil.qualifikationen + [profil.telefon ?? "\u{0}nil"]).map {
            $0.unicodeScalars.map(\.value)
        }
    }

    func testJederGemeinsameFallVonProfilGilt() throws {
        let faelle = try GemeinsameFaelle.load("helfer-profil.json", as: Datei.self).faelle
        XCTAssertGreaterThanOrEqual(faelle.count, 30)
        for fall in faelle {
            switch fall.eingabe.profil.pruefe() {
            case .gueltig(let profil):
                let erwartet = try XCTUnwrap(fall.ergebnis, fall.name).profil
                XCTAssertEqual(skalare(profil), skalare(erwartet), fall.name)
                XCTAssertNil(fall.feld, fall.name)
            case .fehler(let feld, let text):
                XCTAssertNil(fall.ergebnis, "\(fall.name): \(text)")
                XCTAssertEqual(feld.wire, fall.feld, fall.name)
            }
        }
    }

    /// Jedes Feld kommt als abgewiesenes Feld in den Fällen vor.
    func testDieFaelleVonProfilDeckenJedesFeld() throws {
        let faelle = try GemeinsameFaelle.load("helfer-profil.json", as: Datei.self).faelle
        XCTAssertEqual(Set(faelle.compactMap(\.feld)), Set(Profilfeld.allCases.map(\.wire)))
    }
}

/// Org-QR, Freischaltung, Antworten der Heimat, Automat und Startphase gegen
/// `src-tauri/faelle/helfer-einrichtung.json` (LLH-2394).
final class HelferEinrichtungFaelleTests: XCTestCase {
    struct OrgFall: Decodable {
        let text: String
        let server: String?
        let code: String?
    }

    struct OrgEingabeFall: Decodable {
        let adresse: String
        let code: String
        let server: String?
        let ergebnis_code: String?
    }

    struct BildFall: Decodable {
        let texte: [String]
        let text: String?
    }

    struct GeteiltFall: Decodable {
        let texte: [String]
        let ergebnis: String
        let text: String?
    }

    struct FreischaltungFall: Decodable {
        let state: String?
        let wert: String?
    }

    struct HeimatFall: Decodable {
        let status: Int
        let reason: String?
        let wert: String
    }

    struct AutomatFall: Decodable {
        let name: String
        let start: String
        let ereignisse: [String]
        let ende: String
    }

    struct StartFall: Decodable {
        let eingerichtet: Bool
        let gekoppelt: Bool
        /// Fehlt: `false`.
        let antrag_offen: Bool?
        let phase: String
    }

    struct Datei: Decodable {
        let deute_org: [OrgFall]
        let eingabe_org: [OrgEingabeFall]
        let aus_bild: [BildFall]
        let geteilt: [GeteiltFall]
        let freischaltung: [FreischaltungFall]
        let antwort_heimat: [HeimatFall]
        let automat: [AutomatFall]
        let startphase: [StartFall]
        let org_link: [OrgLinkFall]
        let weg_zur_heimat: [WegFall]
        let ende_erklaert: [EndeFall]
    }

    struct OrgLinkFall: Decodable {
        let name: String
        let phase: String
        let heimat: String?
        let freischaltung: String
        let server: String
        let folge: String
    }

    struct WegFall: Decodable {
        let start: String
        let ende: String
    }

    struct EndeFall: Decodable {
        let name: String
        let grund: String?
        let last_end_reason: String?
        let ergebnis: String?
    }

    func datei() throws -> Datei { try GemeinsameFaelle.load("helfer-einrichtung.json", as: Datei.self) }

    /// Einsatz-QR des Ereignisses `gescannt` und der Startphase `anmelden`.
    let einsatzQr = HelferZiel(server: URL(string: "https://elw.local:8443/")!, code: "AB12CD34")

    /// Name der Phase in den Fällen; Pausiert und Ruht kommen dort nicht vor.
    func kennwort(_ phase: Phase) -> String {
        switch phase {
        case .einrichten: "einrichten"
        case .heimatWaehlen: "heimat_waehlen"
        case .profilBearbeiten: "profil_bearbeiten"
        case .zuhause: "zuhause"
        case .dabei: "dabei"
        case .anmelden: "anmelden"
        case .unbestaetigt: "unbestaetigt"
        case .aktiv: "aktiv"
        case .pausiert: "pausiert"
        case .ruht: "ruht"
        case .beendet: "beendet"
        }
    }

    /// Startphase nach dem `zweck` der Fälle.
    func phase(_ name: String) throws -> Phase {
        switch name {
        case "einrichten": .einrichten
        case "heimat_waehlen": .heimatWaehlen(ersteinrichtung: false)
        case "profil_bearbeiten": .profilBearbeiten(ersteinrichtung: false)
        case "zuhause": .zuhause
        case "dabei": .dabei(einsatzId: 1)
        case "anmelden": .anmelden(einsatzQr)
        case "unbestaetigt": .unbestaetigt
        case "aktiv": .aktiv
        case "beendet": .beendet(.abgemeldet)
        default: throw XCTSkip("unbekannte Phase \(name)")
        }
    }

    func ereignis(_ name: String) throws -> Ereignis {
        switch name {
        case "eingerichtet_eigen": .eingerichtet(.eigen)
        case "eingerichtet_geteilt": .eingerichtet(.geteilt)
        case "heimat_gesetzt": .heimatGesetzt(profilNoetig: false)
        case "heimat_gesetzt_profil": .heimatGesetzt(profilNoetig: true)
        case "profil_gespeichert": .profilGespeichert
        case "profil_oeffnen": .profilOeffnen
        case "heimat_aendern": .heimatAendern
        case "dabei": .dabeiGewaehlt(einsatzId: 1)
        case "gescannt": .gescannt(einsatzQr)
        case "eingeloest": .eingeloest(ortung: true)
        case "abgemeldet": .abgemeldet
        case "zurueck": .zurueck
        case "weiter": .weiter
        default: throw XCTSkip("unbekanntes Ereignis \(name)")
        }
    }

    func testJederGemeinsameFallVonDeuteOrgGilt() throws {
        let faelle = try datei().deute_org
        XCTAssertGreaterThanOrEqual(faelle.count, 12)
        for fall in faelle {
            let einladung = deuteOrgLink(fall.text)
            XCTAssertEqual(einladung?.server.absoluteString, fall.server, fall.text)
            XCTAssertEqual(einladung?.code, fall.code, fall.text)
        }
    }

    func testJederGemeinsameFallVonEingabeOrgGilt() throws {
        let faelle = try datei().eingabe_org
        XCTAssertGreaterThanOrEqual(faelle.count, 8)
        for fall in faelle {
            let einladung = orgEingabeLink(adresse: fall.adresse, code: fall.code).flatMap(deuteOrgLink)
            XCTAssertEqual(einladung?.server.absoluteString, fall.server, "\(fall.adresse) \(fall.code)")
            XCTAssertEqual(einladung?.code, fall.ergebnis_code, "\(fall.adresse) \(fall.code)")
        }
    }

    func testJederGemeinsameFallVonAusBildGilt() throws {
        let faelle = try datei().aus_bild
        XCTAssertGreaterThanOrEqual(faelle.count, 5)
        for fall in faelle {
            XCTAssertEqual(qrAusBild(fall.texte), fall.text, "\(fall.texte)")
        }
    }

    func testJederGemeinsameFallVonGeteiltGilt() throws {
        let faelle = try datei().geteilt
        XCTAssertGreaterThanOrEqual(faelle.count, 7)
        for fall in faelle {
            let erwartet: GeteiltesBild
            switch fall.ergebnis {
            case "oeffnen": erwartet = .oeffnen(try XCTUnwrap(fall.text))
            case "kein_qr": erwartet = .keinQr
            case "keine_einladung": erwartet = .keineEinladung
            default: return XCTFail("unbekanntes Ergebnis \(fall.ergebnis)")
            }
            XCTAssertEqual(geteiltesBild(fall.texte), erwartet, "\(fall.texte)")
        }
    }

    func testJederGemeinsameFallVonFreischaltungGilt() throws {
        let faelle = try datei().freischaltung
        XCTAssertGreaterThanOrEqual(faelle.count, 4)
        for fall in faelle {
            XCTAssertEqual(Freischaltung(wire: fall.state)?.rawValue, fall.wert, "\(fall.state ?? "nil")")
        }
    }

    func testJederGemeinsameFallVonAntwortHeimatGilt() throws {
        let faelle = try datei().antwort_heimat
        XCTAssertGreaterThanOrEqual(faelle.count, 12)
        for fall in faelle {
            XCTAssertEqual(
                entscheideHeimat(status: fall.status, grund: fall.reason).rawValue, fall.wert,
                "\(fall.status) \(fall.reason ?? "")")
        }
    }

    /// Jede Antwort der Heimat kommt in den Fällen vor.
    func testDieFaelleVonAntwortHeimatDeckenJedeAntwort() throws {
        XCTAssertEqual(
            Set(try datei().antwort_heimat.map(\.wert)), Set(HeimatAntwort.allCases.map(\.rawValue)))
    }

    func testJederGemeinsameFallVonAutomatGilt() throws {
        let faelle = try datei().automat
        XCTAssertGreaterThanOrEqual(faelle.count, 20)
        for fall in faelle {
            var anmeldung = Anmeldung(phase: try phase(fall.start), eingerichtet: fall.start != "einrichten")
            for name in fall.ereignisse { anmeldung.verarbeite(try ereignis(name)) }
            XCTAssertEqual(kennwort(anmeldung.phase), fall.ende, fall.name)
        }
    }

    /// Jede Phase der Einrichtung und jedes Ereignis kommen in den Fällen vor.
    func testDieFaelleVonAutomatDeckenJedePhaseUndJedesEreignis() throws {
        let faelle = try datei().automat
        XCTAssertEqual(
            Set(faelle.flatMap { [$0.start, $0.ende] }),
            [
                "einrichten", "heimat_waehlen", "profil_bearbeiten", "zuhause", "dabei", "anmelden",
                "unbestaetigt", "aktiv", "beendet",
            ])
        XCTAssertEqual(
            Set(faelle.flatMap(\.ereignisse)),
            [
                "eingerichtet_eigen", "eingerichtet_geteilt", "heimat_gesetzt", "heimat_gesetzt_profil",
                "profil_gespeichert", "profil_oeffnen", "heimat_aendern", "dabei", "gescannt",
                "eingeloest", "abgemeldet", "zurueck", "weiter",
            ])
    }

    func testJederGemeinsameFallVonOrgLinkGilt() throws {
        let faelle = try datei().org_link
        XCTAssertGreaterThanOrEqual(faelle.count, 12)
        for fall in faelle {
            let folge = folgeAufOrgLink(
                phase: try phase(fall.phase),
                heimat: fall.heimat.flatMap(URL.init(string:)),
                freischaltung: try XCTUnwrap(Freischaltung(rawValue: fall.freischaltung)),
                ziel: try XCTUnwrap(URL(string: fall.server)))
            XCTAssertEqual(folge.rawValue, fall.folge, fall.name)
        }
        XCTAssertEqual(Set(faelle.map(\.folge)), Set(OrgLinkFolge.allCases.map(\.rawValue)))
    }

    func testJederGemeinsameFallVonWegZurHeimatGilt() throws {
        let faelle = try datei().weg_zur_heimat
        XCTAssertGreaterThanOrEqual(faelle.count, 6)
        for fall in faelle {
            var anmeldung = Anmeldung(phase: try phase(fall.start), eingerichtet: true)
            for _ in 0..<5 {
                if let schritt = schrittZurHeimat(anmeldung.phase) { anmeldung.verarbeite(schritt) }
            }
            XCTAssertEqual(kennwort(anmeldung.phase), fall.ende, fall.start)
        }
    }

    func testJederGemeinsameFallVonStartphaseGilt() throws {
        let faelle = try datei().startphase
        XCTAssertEqual(faelle.count, 7)
        for fall in faelle {
            let phase = startphase(
                eingerichtet: fall.eingerichtet, gekoppelt: fall.gekoppelt,
                antragOffen: fall.antrag_offen ?? false)
            XCTAssertEqual(
                kennwort(phase), fall.phase,
                "\(fall.eingerichtet) \(fall.gekoppelt) \(String(describing: fall.antrag_offen))")
            if fall.phase == "profil_bearbeiten" {
                XCTAssertEqual(phase, .profilBearbeiten(ersteinrichtung: true))
            }
        }
    }

    func testJederGemeinsameFallVonEndeErklaertGilt() throws {
        let faelle = try datei().ende_erklaert
        XCTAssertGreaterThanOrEqual(faelle.count, 8)
        func phase(_ grund: String?) -> Phase {
            guard let grund else { return .aktiv }
            return .beendet(Grund(wire: grund)!)
        }
        for fall in faelle {
            var anmeldung = Anmeldung(phase: phase(fall.grund), eingerichtet: true)
            anmeldung.verarbeite(.endeErklaert(grund: fall.last_end_reason))
            XCTAssertEqual(anmeldung.phase, phase(fall.ergebnis), fall.name)
        }
    }
}

/// Nutzlast, Ordnung, Mitteilung, Quittungsstand und Zeilenschritt der Aufträge gegen
/// `src-tauri/faelle/helfer-auftrag.json` (ADR-0111, LLH-2154). Das Entschlüsseln selbst prüft
/// `ios/HelferTests` im Simulator (kein CryptoKit unter Linux); hier Umschlag und Klartext.
final class HelferAuftragFaelleTests: XCTestCase {
    struct Datei: Decodable {
        let zweck: String
        let nutzlast: [NutzlastFall]
        let ordnung: [OrdnungFall]
        let mitteilung: [MitteilungFall]
        let quittungsstand: [QuittungsstandFall]
        let quittungstext: [QuittungstextFall]
        let erinnerung: Erinnerung
        let schritt: [SchrittFall]
        let karte: [KarteFall]
    }

    /// Abschnitt `karte` (LLH-2163): Kartensprung vom Ort; iOS prüft `apple`.
    struct KarteFall: Decodable {
        struct Erwartet: Decodable {
            let apple: String
            let geo: String
        }

        let beschreibung: String
        let auftrag: HelferAuftrag
        let erwartet: Erwartet?
    }

    /// Abschnitt `schritt` (LLH-2154): Stand der eigenen Zeile und die Knöpfe dazu.
    struct SchrittFall: Decodable {
        struct Erwartet: Decodable {
            let stand: String
            let knoepfe: [String]
        }

        let beschreibung: String
        let auftrag: HelferAuftrag
        let erwartet: Erwartet
    }

    /// Abschnitt `erinnerung` (LLH-2157); die Zeitpunkte gelten im Server, hier nur der Titel.
    struct Erinnerung: Decodable {
        /// `nach_s` in der JSON.
        let nachS: [Int]
        let praefix: String
    }

    struct NutzlastFall: Decodable {
        let beschreibung: String
        let kennung: String
        let schluessel: String
        let nonce: String
        let klartext: String
        let chiffrat: String
        let umschlag: String
    }

    struct OrdnungFall: Decodable {
        let beschreibung: String
        let auftraege: [HelferAuftrag]
        let erwartet: [Int64]
    }

    struct MitteilungFall: Decodable {
        let beschreibung: String
        let auftrag: HelferAuftrag
        /// `bereits_gemeldet` in der JSON (der Decoder übersetzt aus snake_case).
        let bereitsGemeldet: [Int64]
        let jetzt: String
        let erwartet: Bool
    }

    struct Stand: Decodable {
        let stand: String
        let um: String?
        let von: String?
    }

    struct QuittungsstandFall: Decodable {
        let beschreibung: String
        let auftrag: HelferAuftrag
        let erwartet: Stand
    }

    struct Quittungstext: Decodable {
        let eigen: Bool
        let text: String?
    }

    struct QuittungstextFall: Decodable {
        let beschreibung: String
        let empfaenger: HelferAuftrag.Empfaenger
        /// `eigener_name` in der JSON.
        let eigenerName: String
        let erwartet: Quittungstext
    }

    /// Der Klartext, wie der Server ihn schreibt (`PagerKlartext` in crates/lifeline-fachmodule/src/helfer/pager.rs).
    struct Klartext: Decodable {
        let v: Int
        let s: String
        let art: String
        let e: Int64
        let t: Int64
        let titel: String
        let text: String
    }

    /// Mit dem Decoder der App (snake_case), damit die Fälle auch die Wire-Namen prüfen.
    func datei() throws -> Datei {
        let url = GemeinsameFaelle.wurzel.appendingPathComponent(GemeinsameFaelle.verzeichnis)
            .appendingPathComponent("helfer-auftrag.json")
        return try HelferAuftrag.decoder.decode(Datei.self, from: Data(contentsOf: url))
    }

    func testJederGemeinsameFallVonNutzlastGilt() throws {
        let faelle = try datei().nutzlast
        XCTAssertGreaterThanOrEqual(faelle.count, 2)
        for fall in faelle {
            let umschlag = try XCTUnwrap(PagerNutzlast.umschlag(fall.umschlag), fall.beschreibung)
            XCTAssertEqual(umschlag.kennung, fall.kennung, fall.beschreibung)
            XCTAssertEqual(
                umschlag.nonce, try XCTUnwrap(Base64URL.decode(fall.nonce)), fall.beschreibung)
            XCTAssertEqual(
                umschlag.chiffrat, try XCTUnwrap(Base64URL.decode(fall.chiffrat)), fall.beschreibung)
            XCTAssertEqual(try XCTUnwrap(Base64URL.decode(fall.schluessel)).count, 32)

            let roh = Data(fall.klartext.utf8)
            let erwartet = try JSONDecoder().decode(Klartext.self, from: roh)
            XCTAssertEqual(erwartet.art, PagerNutzlast.art)
            let klartext = try XCTUnwrap(PagerNutzlast.klartext(roh), fall.beschreibung)
            XCTAssertEqual(klartext.version, erwartet.v, fall.beschreibung)
            XCTAssertEqual(klartext.server, erwartet.s, fall.beschreibung)
            XCTAssertEqual(klartext.einsatzId, erwartet.e, fall.beschreibung)
            XCTAssertEqual(klartext.auftragId, erwartet.t, fall.beschreibung)
            XCTAssertEqual(klartext.titel, erwartet.titel, fall.beschreibung)
            XCTAssertEqual(klartext.text, erwartet.text, fall.beschreibung)

            let meldung = try XCTUnwrap(PagerNutzlast.meldung(aus: roh), fall.beschreibung)
            XCTAssertEqual(meldung.titel, erwartet.titel, fall.beschreibung)
            XCTAssertEqual(meldung.text, erwartet.text, fall.beschreibung)
            XCTAssertEqual(meldung.auftragId, erwartet.t, fall.beschreibung)
            XCTAssertEqual(meldung.thread, "auftraege-\(erwartet.e)", fall.beschreibung)
        }
    }

    func testErinnerungTraegtDasPraefixVorDemTitel() throws {
        let e = try datei().erinnerung
        XCTAssertEqual(AuftragAnzeige.erinnerung, e.praefix)
        XCTAssertEqual(e.nachS, [120, 300])
        let roh = Data(
            #"{"v":1,"s":"Lifeline","art":"auftrag","e":42,"t":7,"titel":"San-Trupp 2","text":"Zelt 3","w":2}"#
                .utf8)
        let klartext = try XCTUnwrap(PagerNutzlast.klartext(roh))
        XCTAssertEqual(klartext.erinnerung, 2)
        let meldung = try XCTUnwrap(PagerNutzlast.meldung(aus: roh))
        XCTAssertEqual(meldung.titel, e.praefix + "San-Trupp 2")
        // Ohne `w` (erster Push) bleibt der Titel, wie er ist.
        let erst = Data(
            #"{"v":1,"s":"Lifeline","art":"auftrag","e":42,"t":7,"titel":"San-Trupp 2","text":"Zelt 3"}"#
                .utf8)
        XCTAssertNil(try XCTUnwrap(PagerNutzlast.klartext(erst)).erinnerung)
        XCTAssertEqual(try XCTUnwrap(PagerNutzlast.meldung(aus: erst)).titel, "San-Trupp 2")
    }

    func testJederGemeinsameFallVonOrdnungGilt() throws {
        let faelle = try datei().ordnung
        XCTAssertFalse(faelle.isEmpty)
        for fall in faelle {
            XCTAssertEqual(
                Auftraege.ordnen(fall.auftraege).map(\.id), fall.erwartet, fall.beschreibung)
        }
    }

    func testJederGemeinsameFallVonMitteilungGilt() throws {
        let faelle = try datei().mitteilung
        XCTAssertGreaterThanOrEqual(faelle.count, 6)
        for fall in faelle {
            let jetzt = try XCTUnwrap(Serverzeit.datum(fall.jetzt), fall.beschreibung)
            XCTAssertEqual(
                Auftraege.sollMitteilen(
                    fall.auftrag, bereitsGemeldet: Set(fall.bereitsGemeldet), jetzt: jetzt),
                fall.erwartet, fall.beschreibung)
        }
    }

    func testJederGemeinsameFallVonQuittungsstandGilt() throws {
        let faelle = try datei().quittungsstand
        XCTAssertGreaterThanOrEqual(faelle.count, 3)
        for fall in faelle {
            let erwartet: Quittungsstand
            switch fall.erwartet.stand {
            case "offen": erwartet = .offen
            case "aufgehoben": erwartet = .aufgehoben
            case "quittiert":
                let um = try XCTUnwrap(fall.erwartet.um.flatMap(Serverzeit.datum), fall.beschreibung)
                erwartet = .quittiert(um: um, von: fall.erwartet.von)
            default:
                XCTFail("unbekannter Stand \(fall.erwartet.stand)")
                continue
            }
            XCTAssertEqual(Quittungsstand.aus(fall.auftrag), erwartet, fall.beschreibung)
        }
    }

    func testJederGemeinsameFallVonQuittungstextGilt() throws {
        let faelle = try datei().quittungstext
        XCTAssertGreaterThanOrEqual(faelle.count, 5)
        let utc = try XCTUnwrap(TimeZone(identifier: "UTC"))
        for fall in faelle {
            XCTAssertEqual(
                Auftraege.istEigeneQuittung(fall.empfaenger, eigenerName: fall.eigenerName),
                fall.erwartet.eigen, fall.beschreibung)
            XCTAssertEqual(
                AuftragAnzeige.quittungstext(
                    fall.empfaenger, eigenerName: fall.eigenerName, zeitzone: utc),
                fall.erwartet.text, fall.beschreibung)
        }
    }

    func testJederGemeinsameFallVonSchrittGilt() throws {
        let faelle = try datei().schritt
        XCTAssertGreaterThanOrEqual(faelle.count, 8)
        for fall in faelle {
            let stand = Schrittstand.aus(fall.auftrag)
            XCTAssertEqual(stand.rawValue, fall.erwartet.stand, fall.beschreibung)
            XCTAssertEqual(stand.knoepfe.map(\.rawValue), fall.erwartet.knoepfe, fall.beschreibung)
        }
    }

    /// Jeder Stand kommt in den Fällen vor; ein neuer Fall der Enum ohne Fall in der JSON fiele
    /// sonst nicht auf.
    func testDieSchrittfaelleDeckenJedenStand() throws {
        let genannt = Set(try datei().schritt.map(\.erwartet.stand))
        XCTAssertEqual(genannt, Set(Schrittstand.allCases.map(\.rawValue)))
    }

    func testJederGemeinsameFallVonKarteGilt() throws {
        let faelle = try datei().karte
        XCTAssertGreaterThanOrEqual(faelle.count, 8)
        for fall in faelle {
            XCTAssertEqual(
                AuftragAnzeige.kartenlink(fall.auftrag)?.absoluteString, fall.erwartet?.apple,
                fall.beschreibung)
        }
    }
}

/// Alarme an Helfergeräten (ADR-0176, LLH-2569) gegen `src-tauri/faelle/helfer-alarm.json`;
/// Gegenstück im Android-Kern. `sse` und `erinnerung` nutzt nur Android.
final class HelferAlarmFaelleTests: XCTestCase {
    struct Datei: Decodable {
        let meldung: [MeldungFall]
        let antwort: [AntwortFall]
        let minuten: [Int]
        let anmelden: [AnmeldenFall]
        let antwort_folge: [FolgeFall]
        let join_folge: [JoinFall]
        let texte: [String: String]
    }

    struct MeldungFall: Decodable {
        struct Erwartet: Decodable {
            let titel: String
            let text: String
            let thread: String
            let alarm_id: Int64
            let einsatz_id: Int64
            let probe: Bool
            let zustellmelden: Bool
        }

        let beschreibung: String
        let klartext: String
        let erwartet: Erwartet?
    }

    struct Sendung: Decodable, Equatable {
        let response: String
        let minutes: Int?
    }

    struct AntwortFall: Decodable {
        let beschreibung: String
        let wahl: String
        let minuten: Int?
        let erwartet: Sendung?
    }

    struct AnmeldenFall: Decodable {
        struct Erwartet: Decodable {
            let join: Bool
            let hinweis: String?
        }

        let beschreibung: String
        let antwort: String
        let kopplung: String
        let erwartet: Erwartet
    }

    struct FolgeFall: Decodable {
        let beschreibung: String
        let status: Int
        let grund: String?
        let erwartet: String
    }

    struct JoinFall: Decodable {
        struct Erwartet: Decodable {
            let folge: String
            let hinweis: String?
        }

        let beschreibung: String
        let status: Int
        let grund: String?
        let erwartet: Erwartet
    }

    /// Nur für das Lesen der Alarme (`HelferAlarm`); die Entscheidung „Mitteilung“ trifft unter
    /// iOS der Server per Push. Mit dem Decoder der App (snake_case).
    struct Mitteilungen: Decodable {
        struct Fall: Decodable {
            let beschreibung: String
            let alarm: HelferAlarm
        }

        let mitteilung: [Fall]
    }

    func datei() throws -> Datei { try GemeinsameFaelle.load("helfer-alarm.json", as: Datei.self) }

    func wahl(_ fall: AntwortFall) -> Alarmwahl? {
        switch fall.wahl {
        case "komme": .komme
        case "komme_nicht": .kommeNicht
        case "komme_in": fall.minuten.map { .kommeIn($0) }
        default: nil
        }
    }

    func testJederGemeinsameFallVonAntwortGilt() throws {
        let faelle = try datei().antwort
        XCTAssertGreaterThanOrEqual(faelle.count, 6)
        for fall in faelle {
            let sendung = wahl(fall).flatMap(Alarme.sendung)
            guard let erwartet = fall.erwartet else {
                XCTAssertNil(sendung, fall.beschreibung)
                continue
            }
            let s = try XCTUnwrap(sendung, fall.beschreibung)
            // Der Body, wie er auf die Leitung geht: ohne `minutes`, wo es keine gibt.
            let body = try JSONEncoder().encode(s)
            let objekt = try XCTUnwrap(
                JSONSerialization.jsonObject(with: body) as? [String: Any], fall.beschreibung)
            XCTAssertEqual(objekt.keys.contains("minutes"), erwartet.minutes != nil, fall.beschreibung)
            XCTAssertEqual(try JSONDecoder().decode(Sendung.self, from: body), erwartet, fall.beschreibung)
        }
    }

    func testDieMinutenSindDieDerFaelle() throws {
        XCTAssertEqual(Alarme.minuten, try datei().minuten)
    }

    func testJederGemeinsameFallVonAnmeldenGilt() throws {
        let faelle = try datei().anmelden
        XCTAssertGreaterThanOrEqual(faelle.count, 6)
        for fall in faelle {
            let kopplung = try XCTUnwrap(Kopplungslage(rawValue: fall.kopplung), fall.beschreibung)
            let ergebnis = Alarme.anmelden(antwort: fall.antwort, kopplung: kopplung)
            XCTAssertEqual(ergebnis.join, fall.erwartet.join, fall.beschreibung)
            XCTAssertEqual(
                ergebnis.hinweis, fall.erwartet.hinweis.map { AlarmAnzeige.alle[$0] ?? "fehlt: \($0)" },
                fall.beschreibung)
        }
    }

    func testJederGemeinsameFallVonAntwortFolgeGilt() throws {
        let faelle = try datei().antwort_folge
        XCTAssertGreaterThanOrEqual(faelle.count, 10)
        for fall in faelle {
            XCTAssertEqual(
                Alarme.antwortfolge(status: fall.status, grund: fall.grund).rawValue, fall.erwartet,
                fall.beschreibung)
        }
    }

    func testJederGemeinsameFallVonJoinFolgeGilt() throws {
        let faelle = try datei().join_folge
        XCTAssertGreaterThanOrEqual(faelle.count, 8)
        for fall in faelle {
            let ergebnis = Alarme.anmeldefolge(status: fall.status, grund: fall.grund)
            XCTAssertEqual(ergebnis.folge.rawValue, fall.erwartet.folge, fall.beschreibung)
            XCTAssertEqual(
                ergebnis.hinweis, fall.erwartet.hinweis.map { AlarmAnzeige.alle[$0] ?? "fehlt: \($0)" },
                fall.beschreibung)
        }
    }

    /// Jeder Text der Datei steht in `AlarmAnzeige` und umgekehrt, mit demselben Wortlaut.
    func testDieTexteSindDieDerFaelle() throws {
        XCTAssertEqual(AlarmAnzeige.alle, try datei().texte)
        XCTAssertEqual(AlarmAnzeige.kommeIn(minuten: 10), "Komme in 10 min")
        XCTAssertEqual(AlarmAnzeige.karteTitel, "Alarmierung")
        XCTAssertEqual(AlarmAnzeige.dienstVerbindet, "Verbindung zur Einrichtung wird aufgebaut")
    }

    func testDieAlarmeDerFaelleLassenSichLesen() throws {
        let url = GemeinsameFaelle.wurzel.appendingPathComponent(GemeinsameFaelle.verzeichnis)
            .appendingPathComponent("helfer-alarm.json")
        let faelle = try HelferAlarm.decoder.decode(Mitteilungen.self, from: Data(contentsOf: url))
            .mitteilung
        XCTAssertFalse(faelle.isEmpty)
        let erster = try XCTUnwrap(faelle.first).alarm
        XCTAssertEqual(erster.id, 3)
        XCTAssertEqual(erster.incidentId, 42)
        XCTAssertEqual(erster.keyword, "ÜBUNG – Starkregen")
        XCTAssertEqual(erster.location, "Musterstadt, Marktplatz")
        XCTAssertEqual(erster.triggeredAt, "2026-12-10 10:00:00")
        XCTAssertNil(erster.response)
        // Die Liste von `GET me/alarms` mit dem Decoder der App (snake_case).
        let liste = Data(
            #"[{"id":3,"incident_id":42,"keyword":"X","location":null,"text":null,"triggered_at":"2026-12-10 10:00:00","response":"coming_in","minutes":10}]"#
                .utf8)
        let alarme = try XCTUnwrap(Alarme.liste(aus: liste))
        XCTAssertEqual(alarme.first?.response, "coming_in")
        XCTAssertEqual(alarme.first?.minutes, 10)
        XCTAssertNil(Alarme.liste(aus: Data("{}".utf8)))
    }

    func testJederGemeinsameFallVonMeldungGilt() throws {
        let faelle = try datei().meldung
        XCTAssertGreaterThanOrEqual(faelle.count, 9)
        for fall in faelle {
            let meldung = AlarmNutzlast.meldung(klartext: Data(fall.klartext.utf8))
            guard let e = fall.erwartet else {
                XCTAssertNil(meldung, fall.beschreibung)
                continue
            }
            XCTAssertEqual(
                meldung,
                AlarmMeldung(
                    titel: e.titel, text: e.text, thread: e.thread, alarmId: e.alarm_id,
                    einsatzId: e.einsatz_id, probe: e.probe, zustellmelden: e.zustellmelden),
                fall.beschreibung)
        }
    }

    /// Ein Auftrag bleibt bei `PagerNutzlast`, ein Alarm ist dort keiner.
    func testAlarmUndAuftragTrennenSich() {
        let alarm = Data(#"{"v":1,"s":"L","art":"alarm","e":42,"t":3,"titel":"X","text":""}"#.utf8)
        XCTAssertNil(PagerNutzlast.meldung(aus: alarm))
        XCTAssertNotNil(AlarmNutzlast.meldung(klartext: alarm))
    }

    func testDerZustellpfadNenntDenAlarm() {
        XCTAssertEqual(Alarme.zustellpfad(alarmId: 3), "api/helper-devices/me/alarms/3/delivered")
    }
}
