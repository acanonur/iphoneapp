import Foundation

/// Phone numbers, as people type them and as the server wants them.
enum PhoneNumber {
    /// International, digits only: "+49 (0)30 123 45 67" and "0049 30 1234567"
    /// are both +49301234567.
    static func international(_ typed: String) -> String {
        // The "(0)" some people write after the country code is not dialled.
        let cleaned = typed.replacingOccurrences(of: "(0)", with: "")
        var digits = cleaned.compactMap { character -> String? in
            if character == "+" { return "+" }
            // Those of other scripts as well: an Arabic keyboard types "٤٩".
            guard character.unicodeScalars.first?.properties.numericType == .decimal else { return nil }
            return character.wholeNumberValue.map(String.init)
        }.joined()
        if digits.hasPrefix("00") { digits = "+" + digits.dropFirst(2) }
        // "+49 0151 …": the 0 a number starts with inside the country is
        // dropped once the country code stands in front. (Not everywhere —
        // Italy keeps it — so only for the countries where that is the rule.)
        for code in trunkZeroCodes where digits.hasPrefix(code + "0") {
            digits = code + digits.dropFirst(code.count + 1)
            break
        }
        return digits
    }

    /// As many digits as a number has at least, and at most (E.164).
    static func isComplete(_ number: String) -> Bool { number.hasPrefix("+") && number.count >= 8 }
    static func isTooLong(_ number: String) -> Bool { number.count > 16 }

    private static let trunkZeroCodes = ["+49", "+90", "+44", "+43", "+41", "+31", "+33", "+32"]

    /// The international prefixes of the countries a number is most likely
    /// meant for, by the region the iPhone is set to.
    private static let callingCodes = [
        "DE": "49", "TR": "90", "AT": "43", "CH": "41", "GB": "44", "NL": "31",
        "FR": "33", "BE": "32", "US": "1", "CA": "1",
    ]

    /// A number typed the way it is dialled inside a country ("0151 2345678"),
    /// with the code of the country the iPhone is set to in front. The country
    /// a number belongs to is not ours to assume — so this is offered for one
    /// tap, not applied.
    static func suggestion(for digits: String, region: String?, allowed: [String]) -> String? {
        guard !digits.contains("+") else { return nil }
        // Only the "+" is missing: "49 171 2345678". (Not for countries with a
        // code of one digit: too many numbers begin like that.)
        if digits.count >= 11,
           allowed.contains(where: { $0.count > 2 && digits.hasPrefix($0.dropFirst()) }) {
            return international("+" + digits)
        }
        guard let code = region.flatMap({ callingCodes[$0] }) else { return nil }
        let national: Substring
        if code == "1" {
            guard digits.count == 10 else { return nil }
            national = digits[...]
        } else {
            guard digits.hasPrefix("0"), digits.count >= 7 else { return nil }
            national = digits.dropFirst()
        }
        let candidate = "+" + code + national
        guard allowed.isEmpty || allowed.contains(where: { candidate.hasPrefix($0) }) else { return nil }
        return candidate
    }
}
