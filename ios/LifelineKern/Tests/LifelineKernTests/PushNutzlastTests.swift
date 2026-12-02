import XCTest

@testable import LifelineKern

/// Umschlag und Klartext der Push-Nutzlast (Entwurf „iOS-Alarme über APNs“). Die Entschlüsselung
/// selbst gehört nicht in den Kern (kein CryptoKit unter Linux).
final class PushNutzlastTests: XCTestCase {
    private struct Fall: Decodable {
        let beschreibung: String
        let kennung: String
        let nonce: String
        let chiffrat: String
        let umschlag: String
    }

    private struct Faelle: Decodable { let faelle: [Fall] }

    func testUmschlagLiestKennungNonceChiffrat() throws {
        let faelle = try GemeinsameFaelle.load("push-nutzlast.json", as: Faelle.self).faelle
        XCTAssertFalse(faelle.isEmpty)
        for fall in faelle {
            let umschlag = try XCTUnwrap(PushNutzlast.umschlag(fall.umschlag), fall.beschreibung)
            XCTAssertEqual(umschlag.kennung, fall.kennung, fall.beschreibung)
            XCTAssertEqual(umschlag.nonce, try XCTUnwrap(Base64URL.decode(fall.nonce)), fall.beschreibung)
            XCTAssertEqual(umschlag.nonce.count, 12)
            XCTAssertEqual(
                umschlag.chiffrat, try XCTUnwrap(Base64URL.decode(fall.chiffrat)), fall.beschreibung)
        }
    }

    private struct Erwartet: Decodable {
        let titel: String
        let untertitel: String?
        let text: String?
        let thread: String
        let pfad: String
        let einsatz_id: Int?
    }

    private struct InhaltFall: Decodable {
        let beschreibung: String
        let klartext: [String: JSONWert]
        let server_anzahl: Int
        /// Der lokale Name des Servers in der Serverliste der App (HUEL-02); fehlt er, gilt `s`.
        let server_name: String?
        let kennung: String
        let erwartet: Erwartet
    }

    private struct InhaltFaelle: Decodable { let faelle: [InhaltFall] }

    /// Der Klartext, wie Rust ihn serialisiert (`push-inhalt.json`, geprüft in `src/ios_push`).
    private enum JSONWert: Codable {
        case text(String), zahl(Int)
        init(from decoder: Decoder) throws {
            let c = try decoder.singleValueContainer()
            if let z = try? c.decode(Int.self) { self = .zahl(z) } else { self = .text(try c.decode(String.self)) }
        }
        func encode(to encoder: Encoder) throws {
            var c = encoder.singleValueContainer()
            switch self {
            case .text(let t): try c.encode(t)
            case .zahl(let z): try c.encode(z)
            }
        }
    }

    func testMeldungPasstZuDenGemeinsamenFaellenDesKlartexts() throws {
        let faelle = try GemeinsameFaelle.load("push-inhalt.json", as: InhaltFaelle.self).faelle
        XCTAssertEqual(faelle.count, 5)
        for fall in faelle {
            let daten = try JSONEncoder().encode(fall.klartext)
            let m = try XCTUnwrap(
                PushNutzlast.meldung(
                    aus: daten, serverAnzahl: fall.server_anzahl, kennung: fall.kennung,
                    serverName: fall.server_name),
                fall.beschreibung)
            XCTAssertEqual(m.titel, fall.erwartet.titel, fall.beschreibung)
            XCTAssertEqual(m.untertitel, fall.erwartet.untertitel, fall.beschreibung)
            XCTAssertEqual(m.text, fall.erwartet.text, fall.beschreibung)
            XCTAssertEqual(m.thread, fall.erwartet.thread, fall.beschreibung)
            XCTAssertEqual(m.pfad, fall.erwartet.pfad, fall.beschreibung)
            XCTAssertEqual(m.einsatzId, fall.erwartet.einsatz_id, fall.beschreibung)
        }
    }

    func testKaputterUmschlagGibtNil() {
        for l in ["", "!!!", "e30", "eyJrIjoiYSJ9", Base64URL.encode(Data("kein json".utf8))] {
            XCTAssertNil(PushNutzlast.umschlag(l), l)
        }
    }

    private func klartext(_ felder: [String: Any]) -> Data {
        // Fester Rahmen wie `ios_push::inhalt::Klartext`.
        var alle: [String: Any] = ["v": 1, "s": "Kreis Nord", "e": 42, "b": 7, "stufe": "alarm"]
        alle.merge(felder) { _, neu in neu }
        return try! JSONSerialization.data(withJSONObject: alle)
    }

    func testMeldungOhneAbsenderTraegtTitelDetailUndPfad() throws {
        let m = try XCTUnwrap(
            PushNutzlast.meldung(
                aus: klartext(["titel": "Alarm", "detail": "ELW 1", "pfad": "/einsaetze/42"]),
                serverAnzahl: 1))
        XCTAssertEqual(m.titel, "Alarm")
        XCTAssertEqual(m.text, "ELW 1")
        XCTAssertEqual(m.pfad, "/einsaetze/42")
        XCTAssertEqual(m.einsatzId, 42)
        XCTAssertNil(m.untertitel)
    }

    func testMeldungTraegtAbsenderImTitel() throws {
        let m = try XCTUnwrap(
            PushNutzlast.meldung(
                aus: klartext([
                    "titel": "Sofortmeldung", "detail": "Detail", "absender": "Funk 3",
                    "wortlaut": "Person vermisst",
                ]), serverAnzahl: 1))
        XCTAssertEqual(m.titel, "Sofortmeldung · Funk 3")
        // Der Wortlaut geht vor dem Detail.
        XCTAssertEqual(m.text, "Person vermisst")
    }

    func testLeereFelderZaehlenAlsFehlend() throws {
        let m = try XCTUnwrap(
            PushNutzlast.meldung(
                aus: klartext(["titel": "Hinweis", "absender": "  ", "wortlaut": "", "detail": " "]),
                serverAnzahl: 1))
        XCTAssertEqual(m.titel, "Hinweis")
        XCTAssertNil(m.text)
    }

    func testUntertitelNurBeiMehrerenServern() throws {
        let daten = klartext(["titel": "Alarm"])
        XCTAssertNil(PushNutzlast.meldung(aus: daten, serverAnzahl: 1)?.untertitel)
        XCTAssertNil(
            PushNutzlast.meldung(aus: daten, serverAnzahl: 1, serverName: "Kreis Süd")?.untertitel)
        XCTAssertEqual(PushNutzlast.meldung(aus: daten, serverAnzahl: 2)?.untertitel, "Kreis Nord")
    }

    /// HUEL-02 (LLH-2207): der Untertitel ist der Name, den die App dem Server gibt, nicht `s`,
    /// den der sendende Server sich selbst gibt; sonst zeigte Server A Alarme unter dem Namen von
    /// Server B. `s` gilt nur, wo die App keinen Namen hat.
    func testUntertitelIstDerLokaleNameNichtDerDesSenders() throws {
        let daten = klartext(["titel": "Alarm", "s": "Kreis Süd"])
        XCTAssertEqual(
            PushNutzlast.meldung(aus: daten, serverAnzahl: 2, serverName: "Kreis Nord")?.untertitel,
            "Kreis Nord")
        XCTAssertEqual(
            PushNutzlast.meldung(aus: daten, serverAnzahl: 2, serverName: "  ")?.untertitel,
            "Kreis Süd")
        XCTAssertEqual(PushNutzlast.meldung(aus: daten, serverAnzahl: 2)?.untertitel, "Kreis Süd")
    }

    private func verzeichnis() throws -> (PushVerzeichnis, nord: String, sued: String, weg: String) {
        var liste = Serverliste()
        let nord = liste.add(try ServerAdresse.parse("https://nord.example"), name: "Kreis Nord")
        let sued = liste.add(try ServerAdresse.parse("https://sued.example"), name: "Kreis Süd")
        _ = liste.add(try ServerAdresse.parse("https://ohne-push.example"))
        var anmeldungen = PushAnmeldungen()
        let kennungNord = anmeldungen.kennung(fuer: nord.id)
        let kennungSued = anmeldungen.kennung(fuer: sued.id)
        // Eine Kennung, deren Server nicht (mehr) in der Liste steht.
        let kennungWeg = anmeldungen.kennung(fuer: UUID())
        return (
            PushVerzeichnis(liste: liste, anmeldungen: anmeldungen), kennungNord, kennungSued,
            kennungWeg
        )
    }

    /// Was die App für die Extension in die App Group legt: die Zahl der Server und den lokalen
    /// Namen je Kennung, nur für Server der Liste.
    func testVerzeichnisNenntDieKennungenDerListeMitIhremNamen() throws {
        let (v, nord, sued, weg) = try verzeichnis()
        XCTAssertEqual(v.serverAnzahl, 3)
        XCTAssertEqual(v.namen, [nord: "Kreis Nord", sued: "Kreis Süd"])
        XCTAssertNil(v.namen[weg])
    }

    func testVerzeichnisUeberstehtDieAppGroup() throws {
        let (v, _, _, _) = try verzeichnis()
        XCTAssertEqual(PushVerzeichnis(daten: v.daten()), v)
        XCTAssertNil(PushVerzeichnis(daten: nil))
        XCTAssertNil(PushVerzeichnis(daten: Data("kein json".utf8)))
    }

    /// Die Extension gestaltet nur Meldungen zu Kennungen der Serverliste; eine unbekannte (Server
    /// entfernt, fremde Anmeldung) gibt `nil`, die Extension zeigt den Rückfall wie bei einer
    /// nicht entschlüsselbaren Meldung.
    func testNurBekannteKennungenWerdenGestaltet() throws {
        let (v, nord, _, weg) = try verzeichnis()
        let daten = klartext(["titel": "Alarm", "s": "Kreis Süd"])
        let m = try XCTUnwrap(PushNutzlast.meldung(aus: daten, kennung: nord, verzeichnis: v))
        XCTAssertEqual(m.untertitel, "Kreis Nord")
        XCTAssertEqual(m.thread, "\(nord)-42")
        XCTAssertNil(PushNutzlast.meldung(aus: daten, kennung: weg, verzeichnis: v))
        XCTAssertNil(PushNutzlast.meldung(aus: daten, kennung: "fremd", verzeichnis: v))
        // Ein vorhandenes, aber leeres Verzeichnis (keine Anmeldung in der Liste) ebenso.
        XCTAssertNil(
            PushNutzlast.meldung(
                aus: daten, kennung: nord,
                verzeichnis: PushVerzeichnis(serverAnzahl: 2, namen: [:])))
    }

    /// Übergang nach dem Update: hat die App das Verzeichnis noch nie geschrieben (Update ohne
    /// Start der App), gestaltet die Extension wie vor HUEL-02, damit Alarme nicht schlechter
    /// werden. Der Untertitel kommt dann aus `s`, nur wenn die alte Zahl der Server mehr als einen
    /// nennt. Entfernte Server sind schon über den sofort gelöschten Schlüssel nicht mehr lesbar;
    /// das Verzeichnis ist die zweite Sicherung.
    func testOhneVerzeichnisGestaltetDieExtensionWieVorher() throws {
        let daten = klartext(["titel": "Alarm", "s": "Kreis Süd"])
        let einer = try XCTUnwrap(
            PushNutzlast.meldung(aus: daten, kennung: "k-1", verzeichnis: nil, alteServerAnzahl: 1))
        XCTAssertEqual(einer.titel, "Alarm")
        XCTAssertNil(einer.untertitel)
        XCTAssertEqual(einer.thread, "k-1-42")
        let mehrere = try XCTUnwrap(
            PushNutzlast.meldung(aus: daten, kennung: "k-1", verzeichnis: nil, alteServerAnzahl: 2))
        XCTAssertEqual(mehrere.untertitel, "Kreis Süd")
        let ohneZahl = try XCTUnwrap(
            PushNutzlast.meldung(aus: daten, kennung: "k-1", verzeichnis: nil))
        XCTAssertNil(ohneZahl.untertitel)
        // Mit Verzeichnis zählt die alte Zahl nicht mehr.
        XCTAssertNil(
            PushNutzlast.meldung(
                aus: daten, kennung: "k-1", verzeichnis: PushVerzeichnis(serverAnzahl: 2, namen: [:]),
                alteServerAnzahl: 2))
    }

    /// Mit einem Server kein Untertitel, auch über das Verzeichnis.
    func testEinServerImVerzeichnisOhneUntertitel() throws {
        var liste = Serverliste()
        let nord = liste.add(try ServerAdresse.parse("https://nord.example"), name: "Kreis Nord")
        var anmeldungen = PushAnmeldungen()
        let kennung = anmeldungen.kennung(fuer: nord.id)
        let v = PushVerzeichnis(liste: liste, anmeldungen: anmeldungen)
        let m = try XCTUnwrap(
            PushNutzlast.meldung(aus: klartext(["titel": "Alarm"]), kennung: kennung, verzeichnis: v))
        XCTAssertNil(m.untertitel)
    }

    func testThreadTraegtKennungUndEinsatz() throws {
        let daten = klartext(["titel": "Alarm"])
        XCTAssertEqual(
            PushNutzlast.meldung(aus: daten, serverAnzahl: 1, kennung: "k-1")?.thread, "k-1-42")
    }

    func testFehlenderPfadFaelltAufDenEinsatzZurueck() throws {
        let m = try XCTUnwrap(PushNutzlast.meldung(aus: klartext(["titel": "Alarm"]), serverAnzahl: 1))
        XCTAssertEqual(m.pfad, "/einsaetze/42")
    }

    /// Einsatz 1 (der erste auf jedem Server) und Benachrichtigung 0 sind Zahlen. Auf Darwin
    /// brückt `JSONSerialization` jede `NSNumber` mit 0 oder 1 auch zu `Bool`; ein Bool-Test dort
    /// verwarf die Meldung, unter Linux fiel es nicht auf. Ein echtes `true` bleibt kein Einsatz.
    func testEinsatzEinsIstEineZahlKeinWahrheitswert() throws {
        let m = try XCTUnwrap(
            PushNutzlast.meldung(
                aus: Data(
                    #"{"v":1,"s":"Kreis Nord","e":1,"b":0,"stufe":"alarm","titel":"Alarm"}"#.utf8),
                serverAnzahl: 1, kennung: "k-1"))
        XCTAssertEqual(m.einsatzId, 1)
        XCTAssertEqual(m.thread, "k-1-1")
        XCTAssertEqual(m.pfad, "/einsaetze/1")
        XCTAssertNil(
            PushNutzlast.meldung(aus: Data(#"{"e":true,"titel":"Alarm"}"#.utf8), serverAnzahl: 1))
        XCTAssertNil(
            PushNutzlast.meldung(aus: Data(#"{"e":"1","titel":"Alarm"}"#.utf8), serverAnzahl: 1))
    }

    func testKaputterKlartextGibtNil() {
        XCTAssertNil(PushNutzlast.meldung(aus: Data("kein json".utf8), serverAnzahl: 1))
        XCTAssertNil(PushNutzlast.meldung(aus: Data("[1]".utf8), serverAnzahl: 1))
        XCTAssertNil(PushNutzlast.meldung(aus: Data("{\"e\":1}".utf8), serverAnzahl: 1))
    }

    /// Ohne Einsatz (Störung einer Anbindung, LLH-2077): ein Thread je Server für alles ohne
    /// Einsatz, der Pfad aus dem Klartext.
    func testOhneEinsatzThreadJeServerUndPfadAusDemKlartext() throws {
        let m = try XCTUnwrap(
            PushNutzlast.meldung(
                aus: Data(
                    #"{"v":1,"s":"Kreis Nord","b":3,"stufe":"hinweis","titel":"Anbindung gestört","pfad":"/admin/einstellungen/anbindungen?adapter=a1"}"#
                        .utf8),
                serverAnzahl: 1, kennung: "k-1"))
        XCTAssertNil(m.einsatzId)
        XCTAssertEqual(m.thread, "k-1-org")
        XCTAssertEqual(m.pfad, "/admin/einstellungen/anbindungen?adapter=a1")
    }

    /// Ohne Einsatz und ohne Pfad wie der Service Worker (`alarm-sw.js`): zu den Anbindungen.
    func testOhneEinsatzUndOhnePfadFuehrtZuDenAnbindungen() throws {
        let m = try XCTUnwrap(
            PushNutzlast.meldung(aus: Data(#"{"titel":"x","e":null}"#.utf8), serverAnzahl: 1))
        XCTAssertNil(m.einsatzId)
        XCTAssertEqual(m.thread, "org")
        XCTAssertEqual(m.pfad, "/admin/einstellungen/anbindungen")
    }
}
