import SwiftUI

extension Color {
    init(hex: UInt32) {
        self.init(.sRGB, red: Double((hex >> 16) & 0xFF) / 255, green: Double((hex >> 8) & 0xFF) / 255, blue: Double(hex & 0xFF) / 255, opacity: 1)
    }
}

/// Palette. #FFBAFF is the primary brand colour; the accent is a deeper pink that keeps text readable on white.
enum RR {
    static let primary = Color(hex: 0xFFBAFF)
    static let primarySoft = Color(hex: 0xFFE3FF)
    static let background = Color(hex: 0xFFF7FF)
    static let blush = Color(hex: 0xFFE8EE)
    static let card = Color.white
    static let border = Color(hex: 0xF4CDF2)
    static let ink = Color(hex: 0x2E1030)
    static let inkSoft = Color(hex: 0x6B4A6D)
    static let accent = Color(hex: 0xC0189A)
    static let accentDark = Color(hex: 0x8F0F73)
    static let ok = Color(hex: 0x1D7A4D)
    static let okBg = Color(hex: 0xE6F6EE)
    static let warn = Color(hex: 0x8A5300)
    static let warnBg = Color(hex: 0xFFF2DC)
    static let bad = Color(hex: 0xA3203F)
    static let badBg = Color(hex: 0xFFE6EE)
}
