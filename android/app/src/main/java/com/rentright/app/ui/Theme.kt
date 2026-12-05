package com.rentright.app.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.shape.RoundedCornerShape

/** Palette. #FFBAFF is the primary brand colour; the accent is a deeper vibrant pink that keeps text readable (5.6:1 on white). */
object RR {
    val Primary = Color(0xFFFFBAFF)
    val PrimaryStrong = Color(0xFFFF8FFF)
    val PrimarySoft = Color(0xFFFFE3FF)
    val Background = Color(0xFFFFF7FF)
    val Blush = Color(0xFFFFE8EE)
    val BlushDeep = Color(0xFFFFD3DF)
    val Card = Color.White
    val Border = Color(0xFFF4CDF2)
    val Ink = Color(0xFF2E1030)
    val InkSoft = Color(0xFF6B4A6D)
    val Accent = Color(0xFFC0189A)
    val AccentDark = Color(0xFF8F0F73)
    val Ok = Color(0xFF1D7A4D)
    val OkBg = Color(0xFFE6F6EE)
    val Warn = Color(0xFF8A5300)
    val WarnBg = Color(0xFFFFF2DC)
    val Bad = Color(0xFFA3203F)
    val BadBg = Color(0xFFFFE6EE)

    val CardShape = RoundedCornerShape(18.dp)
    val FieldShape = RoundedCornerShape(12.dp)
    val cardBorder = BorderStroke(1.dp, Border)
}

private val Scheme = lightColorScheme(
    primary = RR.Primary, onPrimary = RR.Ink,
    primaryContainer = RR.PrimarySoft, onPrimaryContainer = RR.Ink,
    secondary = RR.Accent, onSecondary = Color.White,
    secondaryContainer = RR.Blush, onSecondaryContainer = RR.Ink,
    tertiary = RR.AccentDark, onTertiary = Color.White,
    background = RR.Background, onBackground = RR.Ink,
    surface = RR.Card, onSurface = RR.Ink,
    surfaceVariant = RR.PrimarySoft, onSurfaceVariant = RR.InkSoft,
    surfaceContainer = RR.Card, surfaceContainerLow = RR.Card, surfaceContainerHigh = RR.PrimarySoft,
    outline = RR.Border, outlineVariant = RR.Border,
    error = RR.Bad, onError = Color.White, errorContainer = RR.BadBg, onErrorContainer = RR.Bad,
)

private val Type = Typography(
    headlineMedium = TextStyle(fontSize = 26.sp, lineHeight = 32.sp, fontWeight = FontWeight.Bold),
    titleLarge = TextStyle(fontSize = 21.sp, lineHeight = 27.sp, fontWeight = FontWeight.Bold),
    titleMedium = TextStyle(fontSize = 17.sp, lineHeight = 23.sp, fontWeight = FontWeight.SemiBold),
    bodyLarge = TextStyle(fontSize = 16.sp, lineHeight = 24.sp),
    bodyMedium = TextStyle(fontSize = 15.sp, lineHeight = 22.sp),
    bodySmall = TextStyle(fontSize = 13.sp, lineHeight = 18.sp),
    labelLarge = TextStyle(fontSize = 15.sp, fontWeight = FontWeight.SemiBold),
)

@Composable
fun RentRightTheme(content: @Composable () -> Unit) {
    // Deliberately light-only: the brand is a pale-pink surface with a #FFBAFF primary.
    @Suppress("UNUSED_VARIABLE") val dark = isSystemInDarkTheme()
    MaterialTheme(
        colorScheme = Scheme, typography = Type,
        shapes = Shapes(small = RoundedCornerShape(10.dp), medium = RoundedCornerShape(14.dp), large = RoundedCornerShape(20.dp)),
        content = content,
    )
}
