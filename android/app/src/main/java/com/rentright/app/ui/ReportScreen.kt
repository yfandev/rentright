package com.rentright.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.HelpOutline
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.WarningAmber
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.rentright.app.data.Check
import com.rentright.app.data.Evidence
import com.rentright.app.data.Report
import com.rentright.app.util.Format

private val COVERAGE = mapOf(
    "established" to "Rent control established", "likely" to "May be covered", "not_covered" to "Probably not covered",
    "unknown" to "Coverage unknown", "exempt_claimed" to "Exemption claimed",
)
private val RETRIEVAL = mapOf("live" to "Retrieved live", "snapshot" to "Saved snapshot", "reference" to "Reference summary")

@Composable
fun ReportScreen(vm: AppViewModel, id: String) {
    LaunchedEffect(id) { vm.ensureDetail(id) }
    val d = vm.detail?.takeIf { it.id == id }
    val r = d?.report
    if (d == null) { if (vm.detailError != null) Centered { Banner(vm.detailError!!, BannerKind.Error); SecondaryButton("Try again", { vm.refreshDetail(id) }) } else Loading("Loading report…"); return }
    if (r == null) { Centered { Text("This notice hasn't been analysed yet."); PrimaryButton("Continue", vm::editAgain) }; return }

    ReportContent(
        r, d.title,
        actions = {
            PrimaryButton(if (d.letters.isEmpty()) "Draft a letter to my landlord" else "Letters to my landlord", { vm.go(Route.Letters(id)) })
            SecondaryButton("Edit details and re-run", vm::editAgain, modifier = Modifier.fillMaxWidth())
        },
        footer = {
            RRCard {
                Text("Your files", style = MaterialTheme.typography.titleMedium)
                if (d.documents.isEmpty()) Text("No document was uploaded for this notice.", color = RR.InkSoft)
                d.documents.forEach { Text("• ${it.filename}", style = MaterialTheme.typography.bodyMedium) }
                SecondaryButton("Delete this notice and its data", { vm.requestDelete(d.id) }, modifier = Modifier.fillMaxWidth())
            }
        },
    )
}

/** The seven-section report body. Shared by the saved report and the no-account demo. */
@Composable
fun ReportContent(r: Report, title: String, actions: @Composable ColumnScope.() -> Unit, footer: @Composable ColumnScope.() -> Unit) {
    val uri = LocalUriHandler.current
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(ScreenPadding), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        RRCard(container = RR.PrimarySoft) {
            Text(title, style = MaterialTheme.typography.bodySmall, color = RR.InkSoft)
            StatusBadge(r.status, r.statusLabel)
            Text(r.summary, style = MaterialTheme.typography.bodyLarge)
            actions()
        }
        r.warnings.forEach { Banner(it, BannerKind.Warn) }
        if (r.hypotheticalCalc) Banner("No effective date was available, so today's allowable percentage was used. Add the effective date for an accurate result.", BannerKind.Warn)

        SectionCard(1, "Your rent increase") {
            val i = r.increase
            KeyValue("Landlord", i.landlordName); KeyValue("Tenant", i.tenantName); KeyValue("Address", i.address)
            KeyValue("Notice date", i.noticeDate?.let(Format::date)); KeyValue("Effective date", i.effectiveDate?.let(Format::date))
            KeyValue("Current rent", i.currentRentCents?.let(Format::cents)); KeyValue("Proposed rent", i.proposedRentCents?.let(Format::cents))
            if (i.increaseCents != null) KeyValue("Increase", "${Format.cents(i.increaseCents)} (${Format.bps(i.percentBps)})")
            KeyValue("Last increase", i.lastIncreaseDate?.let(Format::date))
            if (i.reasons.isNotEmpty()) KeyValue("Reasons given", i.reasons.joinToString("; "))
            if (i.charges.isNotEmpty()) KeyValue("Additional charges", i.charges.joinToString("; ") { c -> c.description + (c.amountCents?.let { " (${Format.cents(it)})" } ?: "") })
        }

        SectionCard(2, "Applicable rules") {
            Text(COVERAGE[r.coverageLevel] ?: r.coverageLevel, fontWeight = FontWeight.Bold)
            r.coverageBasis.forEach { Text(it, style = MaterialTheme.typography.bodyMedium) }
            r.coverageConflicts.forEach { Banner(it, BannerKind.Warn) }
            if (r.evidence.isNotEmpty()) {
                Text("Rules used (sources in section 6):", style = MaterialTheme.typography.bodySmall, color = RR.InkSoft)
                r.evidence.forEach { Text("• ${it.title}${it.publisher?.let { p -> " – $p" } ?: ""}", style = MaterialTheme.typography.bodyMedium) }
            }
        }

        SectionCard(3, "Calculation") {
            r.calcRows.forEach { row ->
                val total = row.label.startsWith("Maximum increase")
                Row(Modifier.fillMaxWidth().then(if (total) Modifier.background(RR.PrimarySoft, RoundedCornerShape(8.dp)).padding(6.dp) else Modifier), horizontalArrangement = Arrangement.SpaceBetween) {
                    Column(Modifier.weight(1f)) {
                        Text(row.label, fontWeight = if (total) FontWeight.Bold else FontWeight.Normal)
                        row.note?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = RR.InkSoft) }
                    }
                    Text(row.value, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(start = 12.dp))
                }
            }
            r.rateNote?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = RR.InkSoft) }
        }

        SectionCard(4, "What checks out") {
            if (r.checksOut.isEmpty()) Text("Nothing could be confirmed yet from the information provided.", color = RR.InkSoft)
            r.checksOut.forEach { CheckItem(it) }
        }

        SectionCard(5, "What needs checking") {
            if (r.needsChecking.isEmpty()) Text("No open questions from the information provided.", color = RR.InkSoft)
            r.needsChecking.forEach { CheckItem(it) }
            if (r.notes.isNotEmpty()) {
                Text("Good to know", style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = 8.dp))
                r.notes.forEach { CheckItem(it) }
            }
        }

        SectionCard(6, "Evidence") {
            ResearchBanner(r)
            r.evidence.forEach { EvidenceCard(it, onOpen = { runCatching { uri.openUri(it.sourceUrl) } }) }
        }

        SectionCard(7, "Recommended next action") {
            Text(r.nextAction)
            if (r.askLandlord.isNotEmpty()) {
                Text("Questions you could ask your landlord", style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = 4.dp))
                r.askLandlord.forEachIndexed { i, q -> Text("${i + 1}. $q", style = MaterialTheme.typography.bodyMedium) }
            }
            Text("RentRight never sends anything. If you choose to write, you review and send the letter yourself.", style = MaterialTheme.typography.bodySmall, color = RR.InkSoft)
            SecondaryButton("SF Rent Board counseling", { runCatching { uri.openUri("https://www.sf.gov/information--rent-board-counseling") } }, modifier = Modifier.fillMaxWidth())
        }

        RRCard(container = RR.Blush) { Text(r.disclaimer, style = MaterialTheme.typography.bodySmall) }

        footer()
    }
}

@Composable
private fun CheckItem(c: Check) {
    val (icon, tint) = when (c.result) {
        "pass" -> Icons.Filled.CheckCircle to RR.Ok
        "fail" -> Icons.Filled.WarningAmber to RR.Bad
        "unknown" -> Icons.Filled.HelpOutline to RR.Warn
        else -> Icons.Filled.Info to RR.AccentDark
    }
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Icon(icon, contentDescription = when (c.result) { "pass" -> "Checks out"; "fail" -> "Needs review"; "unknown" -> "Needs information"; else -> "Note" }, tint = tint, modifier = Modifier.size(22.dp))
        Column {
            Text(c.title, fontWeight = FontWeight.SemiBold)
            Text(c.detail, style = MaterialTheme.typography.bodyMedium, color = RR.InkSoft)
        }
    }
}

@Composable
private fun ResearchBanner(r: Report) {
    val rs = r.research ?: return
    if (rs.offlineFallback) Banner("Live research was unavailable, so this report uses the bundled snapshot of sources. ${rs.liveRules} of ${rs.totalRules} rules were retrieved live.", BannerKind.Warn)
    else Banner("${rs.liveRules} of ${rs.totalRules} rules were retrieved live from official pages on ${Format.dateTime(rs.retrievedAt)}. The rest use reference summaries because those sites block automated retrieval, so open their links to read the original text.", BannerKind.Info)
}

@Composable
private fun EvidenceCard(e: Evidence, onOpen: () -> Unit) {
    Column(Modifier.fillMaxWidth().background(RR.Background, RoundedCornerShape(12.dp)).padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(e.title, fontWeight = FontWeight.Bold)
        Text("${e.publisher ?: ""} · ${e.sourceTitle}", style = MaterialTheme.typography.bodySmall, color = RR.InkSoft)
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Tag(RETRIEVAL[e.retrieval] ?: e.retrieval)
            Tag(if (e.passageKind == "verbatim") "Exact excerpt" else "Summary of the source", RR.Blush, RR.InkSoft)
        }
        Text("Retrieved ${Format.date(e.retrievedAt)}", style = MaterialTheme.typography.bodySmall, color = RR.InkSoft)
        e.passage?.let { Text("“$it”", style = MaterialTheme.typography.bodyMedium, fontStyle = FontStyle.Italic) }
        e.note?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = RR.InkSoft) }
        LinkButton("Open source ↗", onOpen)
    }
}
