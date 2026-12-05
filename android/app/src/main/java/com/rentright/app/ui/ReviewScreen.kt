package com.rentright.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp

private data class FieldSpec(val key: String, val label: String, val kind: Kind = Kind.Text, val hint: String? = null) {
    enum class Kind { Text, Money, Date, Number, RentControlled, UnitType, Delivery }
}

private val GROUPS: List<Pair<String, List<FieldSpec>>> = listOf(
    "People and place" to listOf(
        FieldSpec("landlordName", "Landlord or property manager"), FieldSpec("tenantName", "Tenant name(s)"),
        FieldSpec("address", "Rental address"), FieldSpec("zip", "ZIP code", FieldSpec.Kind.Number),
    ),
    "Rent" to listOf(
        FieldSpec("currentRent", "Current monthly rent ($)", FieldSpec.Kind.Money),
        FieldSpec("proposedRent", "Proposed monthly rent ($)", FieldSpec.Kind.Money),
        FieldSpec("increaseAmount", "Increase stated on the notice ($)", FieldSpec.Kind.Money, "Only if the notice states one."),
        FieldSpec("increasePercent", "Increase stated on the notice (%)", FieldSpec.Kind.Money, "Only if the notice states one."),
    ),
    "Dates" to listOf(
        FieldSpec("noticeDate", "Date of the notice", FieldSpec.Kind.Date), FieldSpec("effectiveDate", "Effective date of the new rent", FieldSpec.Kind.Date),
        FieldSpec("lastIncreaseDate", "Date of your last increase", FieldSpec.Kind.Date, "Leave blank if there hasn't been one or you're unsure."),
        FieldSpec("tenancyStartDate", "Date your tenancy started", FieldSpec.Kind.Date),
    ),
    "The unit" to listOf(
        FieldSpec("buildYear", "Year built", FieldSpec.Kind.Number), FieldSpec("unitType", "Unit type", FieldSpec.Kind.UnitType),
        FieldSpec("rentControlled", "Known to be rent controlled?", FieldSpec.Kind.RentControlled),
        FieldSpec("deliveryMethod", "How was the notice delivered?", FieldSpec.Kind.Delivery),
        FieldSpec("bankedPercent", "Banked increase the notice refers to (%)", FieldSpec.Kind.Money, "Only if the notice names one. RentRight never assumes banking."),
    ),
)

@Composable
fun ReviewScreen(vm: AppViewModel) {
    val r = vm.review ?: return Loading()
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(ScreenPadding), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("Check the details", style = MaterialTheme.typography.headlineMedium)
        Text("Automatic reading can be wrong, especially digits in photos. Correct anything that doesn't match your notice. Empty fields are treated as unknown, never as zero.", color = RR.InkSoft)

        when (r.method) {
            null, "none" -> Banner("No details were read from a document. Fill in what you know.", BannerKind.Info)
            "openai", "openai+heuristic" -> Banner("Read with OpenAI on the server. Please verify every value.", BannerKind.Info)
            else -> Banner("Read with the built-in extractor (${r.method}). OCR can misread digits, so check every number.", BannerKind.Warn)
        }
        r.notes.forEach { Banner(it, BannerKind.Warn) }
        if (r.conflicts.isNotEmpty()) Banner("Your entries differ from the notice:\n" + r.conflicts.joinToString("\n") { "• $it" } + "\nYour entries are used. Edit them below if the notice is right.", BannerKind.Warn)
        if (r.missing.isNotEmpty()) Banner("Not found on the notice: " + r.missing.joinToString(", "), BannerKind.Info)
        if (vm.fieldErrors.isNotEmpty()) Banner("Please fix the highlighted fields.", BannerKind.Error)

        GROUPS.forEach { (title, specs) ->
            RRCard {
                Text(title, style = MaterialTheme.typography.titleMedium, color = RR.AccentDark)
                specs.forEach { s -> FieldRow(vm, s) }
            }
        }

        RRCard {
            Text("Reasons and charges on the notice", style = MaterialTheme.typography.titleMedium, color = RR.AccentDark)
            RRField(
                "Reasons given (one per line)", r.reasons.joinToString("\n"), vm::editReasons, singleLine = false, minLines = 2,
                hint = "Leave empty if the notice gives none.",
            )
            Text("Additional charges", style = MaterialTheme.typography.bodyMedium)
            r.charges.forEachIndexed { i, (desc, amt) ->
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    RRField("Description", desc, { vm.editCharge(i, it, null) }, Modifier.weight(1.4f))
                    RRField("$", amt, { vm.editCharge(i, null, it) }, Modifier.weight(0.8f), keyboard = KeyboardType.Decimal)
                }
                LinkButton("Remove charge", { vm.removeCharge(i) })
            }
            SecondaryButton("Add a charge", { vm.editCharge(r.charges.size, "", "") })
            Row(verticalAlignment = Alignment.CenterVertically) {
                Checkbox(checked = r.bankedReferenced, onCheckedChange = vm::setBanked, colors = CheckboxDefaults.colors(checkedColor = RR.Accent))
                Text("The notice refers to banked (previously unused) increases", style = MaterialTheme.typography.bodyMedium)
            }
        }

        PrimaryButton("Confirm and analyse", vm::analyse, busy = vm.busy != null)
        Text("The analysis applies fixed rules to exactly these values and cites its sources.", style = MaterialTheme.typography.bodySmall, color = RR.InkSoft)
    }
}

@Composable
private fun FieldRow(vm: AppViewModel, s: FieldSpec) {
    val r = vm.review ?: return
    val value = r.fields[s.key] ?: ""
    val err = vm.fieldErrors[s.key]
    val source = when (r.provenance[s.key]) {
        "notice" -> "Read from your notice"
        "entered" -> "Entered by you"
        else -> null
    }
    val hint = listOfNotNull(s.hint, source).joinToString(" · ").ifBlank { null }
    when (s.kind) {
        FieldSpec.Kind.RentControlled -> RRSelect(s.label, value.ifBlank { "unknown" }, SELECT_RENT_CONTROLLED, { vm.editField(s.key, it) })
        FieldSpec.Kind.UnitType -> RRSelect(s.label, value.ifBlank { "unknown" }, SELECT_UNIT_TYPE, { vm.editField(s.key, it) })
        FieldSpec.Kind.Delivery -> RRSelect(s.label, value.ifBlank { "unknown" }, SELECT_DELIVERY, { vm.editField(s.key, it) })
        else -> RRField(
            s.label, value, { vm.editField(s.key, it) }, error = err, hint = if (s.kind == FieldSpec.Kind.Date) listOfNotNull("YYYY-MM-DD", hint).joinToString(" · ") else hint,
            keyboard = when (s.kind) { FieldSpec.Kind.Money -> KeyboardType.Decimal; FieldSpec.Kind.Number -> KeyboardType.Number; else -> KeyboardType.Text },
        )
    }
}
