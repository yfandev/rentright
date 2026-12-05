package com.rentright.app.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.ErrorOutline
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.WarningAmber
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.text.KeyboardOptions
import com.rentright.app.data.ResultStatus

@Composable
fun RRCard(modifier: Modifier = Modifier, container: Color = RR.Card, content: @Composable ColumnScope.() -> Unit) {
    Surface(modifier = modifier.fillMaxWidth(), shape = RR.CardShape, color = container, border = RR.cardBorder, shadowElevation = 1.dp) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp), content = content)
    }
}

@Composable
fun SectionCard(number: Int, title: String, content: @Composable ColumnScope.() -> Unit) {
    RRCard {
        Text("$number. $title", style = MaterialTheme.typography.titleMedium, color = RR.AccentDark)
        content()
    }
}

@Composable
fun PrimaryButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true, busy: Boolean = false) {
    Button(
        onClick = onClick, enabled = enabled && !busy, modifier = modifier.fillMaxWidth().heightIn(min = 52.dp),
        shape = RoundedCornerShape(14.dp),
        colors = ButtonDefaults.buttonColors(containerColor = RR.Primary, contentColor = RR.Ink, disabledContainerColor = RR.PrimarySoft, disabledContentColor = RR.InkSoft),
        border = BorderStroke(1.dp, RR.PrimaryStrong),
    ) {
        if (busy) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp, color = RR.AccentDark)
        else Text(text, style = MaterialTheme.typography.labelLarge)
    }
}

@Composable
fun SecondaryButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true) {
    OutlinedButton(
        onClick = onClick, enabled = enabled, modifier = modifier.heightIn(min = 48.dp), shape = RoundedCornerShape(14.dp),
        border = BorderStroke(1.dp, RR.Border), colors = ButtonDefaults.outlinedButtonColors(contentColor = RR.AccentDark),
    ) { Text(text, style = MaterialTheme.typography.labelLarge) }
}

@Composable
fun LinkButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier) {
    TextButton(onClick = onClick, modifier = modifier, colors = ButtonDefaults.textButtonColors(contentColor = RR.Accent)) { Text(text) }
}

enum class BannerKind { Info, Warn, Error, Ok }

@Composable
fun Banner(text: String, kind: BannerKind = BannerKind.Info, modifier: Modifier = Modifier) {
    val (bg, fg, icon) = when (kind) {
        BannerKind.Info -> Triple(RR.PrimarySoft, RR.Ink, Icons.Filled.Info)
        BannerKind.Warn -> Triple(RR.WarnBg, RR.Warn, Icons.Filled.WarningAmber)
        BannerKind.Error -> Triple(RR.BadBg, RR.Bad, Icons.Filled.ErrorOutline)
        BannerKind.Ok -> Triple(RR.OkBg, RR.Ok, Icons.Filled.CheckCircle)
    }
    Row(modifier.fillMaxWidth().background(bg, RoundedCornerShape(12.dp)).padding(12.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Icon(icon, contentDescription = null, tint = fg, modifier = Modifier.size(20.dp))
        Text(text, color = fg, style = MaterialTheme.typography.bodyMedium)
    }
}

@Composable
fun StatusBadge(status: ResultStatus, label: String, modifier: Modifier = Modifier) {
    val (bg, fg, icon) = when (status) {
        ResultStatus.Supported -> Triple(RR.OkBg, RR.Ok, Icons.Filled.CheckCircle)
        ResultStatus.NeedsInfo -> Triple(RR.WarnBg, RR.Warn, Icons.Filled.Info)
        ResultStatus.PotentialIssue -> Triple(RR.BadBg, RR.Bad, Icons.Filled.WarningAmber)
    }
    Row(
        modifier.background(bg, RoundedCornerShape(50)).padding(horizontal = 12.dp, vertical = 6.dp).semantics { contentDescription = "Result: $label" },
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Icon(icon, null, tint = fg, modifier = Modifier.size(18.dp))
        Text(label, color = fg, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.bodyMedium)
    }
}

@Composable
fun Tag(text: String, bg: Color = RR.PrimarySoft, fg: Color = RR.AccentDark) {
    Text(text, color = fg, style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.SemiBold,
        modifier = Modifier.background(bg, RoundedCornerShape(50)).padding(horizontal = 10.dp, vertical = 3.dp))
}

@Composable
fun RRField(
    label: String, value: String, onChange: (String) -> Unit, modifier: Modifier = Modifier,
    error: String? = null, hint: String? = null, keyboard: KeyboardType = KeyboardType.Text, singleLine: Boolean = true, minLines: Int = 1,
) {
    OutlinedTextField(
        value = value, onValueChange = onChange, label = { Text(label) }, modifier = modifier.fillMaxWidth(),
        isError = error != null, singleLine = singleLine, minLines = minLines, shape = RR.FieldShape,
        keyboardOptions = KeyboardOptions(keyboardType = keyboard),
        supportingText = { (error ?: hint)?.let { Text(it) } },
        colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = RR.Accent, unfocusedBorderColor = RR.Border, focusedLabelColor = RR.Accent, cursorColor = RR.Accent, focusedContainerColor = Color.White, unfocusedContainerColor = Color.White),
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun RRSelect(label: String, value: String, options: List<Pair<String, String>>, onChange: (String) -> Unit, modifier: Modifier = Modifier) {
    var open by remember { mutableStateOf(false) }
    val shown = options.firstOrNull { it.first == value }?.second ?: options.first().second
    ExposedDropdownMenuBox(expanded = open, onExpandedChange = { open = it }, modifier = modifier.fillMaxWidth()) {
        OutlinedTextField(
            value = shown, onValueChange = {}, readOnly = true, label = { Text(label) }, shape = RR.FieldShape,
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = open) },
            modifier = Modifier.menuAnchor().fillMaxWidth(),
            colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = RR.Accent, unfocusedBorderColor = RR.Border, focusedLabelColor = RR.Accent, focusedContainerColor = Color.White, unfocusedContainerColor = Color.White),
        )
        ExposedDropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            options.forEach { (k, v) -> DropdownMenuItem(text = { Text(v) }, onClick = { onChange(k); open = false }) }
        }
    }
}

@Composable
fun KeyValue(label: String, value: String?) {
    if (value.isNullOrBlank() || value == "-") return
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(label, color = RR.InkSoft, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(0.4f))
        Text(value, fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(0.6f))
    }
}

@Composable
fun Centered(content: @Composable ColumnScope.() -> Unit) {
    Box(Modifier.fillMaxWidth().padding(32.dp), contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp), content = content)
    }
}

@Composable
fun Loading(text: String = "Loading…") = Centered {
    CircularProgressIndicator(color = RR.Accent)
    Text(text, color = RR.InkSoft)
}

val ScreenPadding = PaddingValues(horizontal = 16.dp, vertical = 12.dp)
val SELECT_RENT_CONTROLLED = listOf("unknown" to "Not sure", "yes" to "Yes", "no" to "No")
val SELECT_UNIT_TYPE = listOf("unknown" to "Not sure", "apartment" to "Apartment or multi-unit", "single_family" to "Single-family home", "condo" to "Condominium")
val SELECT_DELIVERY = listOf("unknown" to "Not sure", "personal" to "Handed to me / posted on the door", "mail" to "Sent by mail")
