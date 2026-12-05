package com.rentright.app.ui

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import com.rentright.app.data.AnalysisSummary
import com.rentright.app.data.ResultStatus
import com.rentright.app.util.Format
import java.io.File

@Composable
fun HomeScreen(vm: AppViewModel) {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(ScreenPadding), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Text("Know whether your rent increase is justified.", style = MaterialTheme.typography.headlineMedium)
        RRCard(container = RR.PrimarySoft) {
            Text("Check a San Francisco rent-increase notice", style = MaterialTheme.typography.titleMedium)
            Text("Take a photo or upload a PDF. RentRight reads it, you confirm the details, and it checks them against published Rent Board rules, with sources.", color = RR.InkSoft)
            PrimaryButton("Check a notice", { vm.resetNew(); vm.tab(Route.New) })
            SecondaryButton("Try the fictional sample", modifier = Modifier.fillMaxWidth(), onClick = { vm.resetNew(); vm.tab(Route.New); vm.loadSample() })
        }

        val items = vm.analyses
        Text("Recent", style = MaterialTheme.typography.titleMedium)
        when {
            vm.listError != null -> Banner(vm.listError!!, BannerKind.Error)
            items == null -> Loading()
            items.isEmpty() -> Text("Nothing yet. Your checked notices will appear here.", color = RR.InkSoft)
            else -> items.take(3).forEach { AnalysisRow(it, onOpen = { vm.open(it.id) }, onDelete = null) }
        }

        RRCard(container = RR.Blush) {
            Text("How RentRight decides", style = MaterialTheme.typography.titleMedium)
            Text("• The rules are applied by fixed code, not guessed by an AI.", style = MaterialTheme.typography.bodyMedium)
            Text("• It won't call an increase illegal. It tells you whether the facts support it, need more information, or deserve a closer look.", style = MaterialTheme.typography.bodyMedium)
            Text("• It never assumes rent control just because the home is in San Francisco.", style = MaterialTheme.typography.bodyMedium)
            Text("• Nothing is sent to your landlord unless you send it yourself.", style = MaterialTheme.typography.bodyMedium)
        }
    }
}

@Composable
fun AnalysisRow(a: AnalysisSummary, onOpen: () -> Unit, onDelete: (() -> Unit)?) {
    RRCard(Modifier.clickable(onClick = onOpen)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(a.title, style = MaterialTheme.typography.titleMedium)
                if (a.currentRentCents != null && a.proposedRentCents != null) {
                    Text("${Format.cents(a.currentRentCents)} → ${Format.cents(a.proposedRentCents)}" + (a.percentBps?.let { " (${Format.bps(it)})" } ?: ""), color = RR.InkSoft)
                }
                Text("Saved ${Format.date(a.createdAt)} · ${a.letters} letter${if (a.letters == 1) "" else "s"}", style = MaterialTheme.typography.bodySmall, color = RR.InkSoft)
            }
            if (onDelete != null) IconButton(onClick = onDelete) { Icon(Icons.Filled.Delete, contentDescription = "Delete ${a.title}", tint = RR.Bad) }
        }
        if (a.resultStatus != null) StatusBadge(ResultStatus.from(a.resultStatus), a.resultLabel ?: "")
        else Tag("Not analysed yet", RR.Blush, RR.InkSoft)
    }
}

@Composable
fun HistoryScreen(vm: AppViewModel) {
    var confirm by remember { mutableStateOf<AnalysisSummary?>(null) }
    val items = vm.analyses
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(ScreenPadding), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("History", style = MaterialTheme.typography.headlineMedium)
        Text("Reopen a report, edit or regenerate a letter, or delete everything for a notice.", color = RR.InkSoft)
        when {
            vm.listError != null -> { Banner(vm.listError!!, BannerKind.Error); SecondaryButton("Try again", vm::reloadList) }
            items == null -> Loading()
            items.isEmpty() -> Text("No saved notices yet.", color = RR.InkSoft)
            else -> items.forEach { AnalysisRow(it, onOpen = { vm.open(it.id) }, onDelete = { confirm = it }) }
        }
        SecondaryButton("Sign out", vm::signOut, modifier = Modifier.fillMaxWidth())
    }
    confirm?.let { a ->
        AlertDialog(
            onDismissRequest = { confirm = null },
            title = { Text("Delete this notice?") },
            text = { Text("This permanently deletes \"${a.title}\" with its uploaded file, report and letters. It can't be undone.") },
            confirmButton = { TextButton(onClick = { vm.deleteAnalysis(a.id); confirm = null }) { Text("Delete", color = RR.Bad, fontWeight = FontWeight.Bold) } },
            dismissButton = { TextButton(onClick = { confirm = null }) { Text("Keep it") } },
        )
    }
}

@Composable
fun NewScreen(vm: AppViewModel) {
    val ctx = LocalContext.current
    val form = vm.form
    val picked = vm.picked
    var captureUri by rememberSaveable { mutableStateOf<Uri?>(null) }

    val takePicture = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { ok ->
        val u = captureUri
        if (ok && u != null) vm.pick(u) else vm.say("No photo was taken.")
    }
    val chooseFile = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri -> if (uri != null) vm.pick(uri) }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(ScreenPadding), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("Check a notice", style = MaterialTheme.typography.headlineMedium)

        RRCard {
            Text("1. Your notice", style = MaterialTheme.typography.titleMedium, color = RR.AccentDark)
            if (picked != null) Banner("Ready: ${picked.name}", BannerKind.Ok)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                SecondaryButton("Take photo", modifier = Modifier.weight(1f), onClick = {
                    val dir = File(ctx.cacheDir, "capture").apply { mkdirs() }
                    val f = File.createTempFile("notice-", ".jpg", dir)
                    val u = FileProvider.getUriForFile(ctx, "${ctx.packageName}.files", f)
                    captureUri = u
                    takePicture.launch(u)
                })
                SecondaryButton("Choose file", modifier = Modifier.weight(1f), onClick = { chooseFile.launch(arrayOf("application/pdf", "image/*")) })
            }
            SecondaryButton("Try the fictional sample notice", vm::loadSample, modifier = Modifier.fillMaxWidth())
            Text("PDF, JPEG, PNG or WebP. Photos are read on your phone; the file is then stored privately for your account.", style = MaterialTheme.typography.bodySmall, color = RR.InkSoft)
        }

        RRCard {
            Text("2. What you already know (optional)", style = MaterialTheme.typography.titleMedium, color = RR.AccentDark)
            Text("Anything you enter wins over what is read from the notice. If they disagree on rent or dates, you'll be told.", style = MaterialTheme.typography.bodySmall, color = RR.InkSoft)
            RRField("Address or ZIP", form.address, { vm.updateForm(form.copy(address = it)) })
            RRField("ZIP code", form.zip, { vm.updateForm(form.copy(zip = it)) }, keyboard = KeyboardType.Number)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                RRField("Current rent ($)", form.currentRent, { vm.updateForm(form.copy(currentRent = it)) }, Modifier.weight(1f), keyboard = KeyboardType.Decimal)
                RRField("Proposed rent ($)", form.proposedRent, { vm.updateForm(form.copy(proposedRent = it)) }, Modifier.weight(1f), keyboard = KeyboardType.Decimal)
            }
            RRField("Date of last increase", form.lastIncreaseDate, { vm.updateForm(form.copy(lastIncreaseDate = it)) }, hint = "YYYY-MM-DD. Leave blank if unsure.")
            RRField("Year the building was built", form.buildYear, { vm.updateForm(form.copy(buildYear = it)) }, keyboard = KeyboardType.Number)
            RRSelect("Known to be rent controlled?", form.rentControlled, SELECT_RENT_CONTROLLED, { vm.updateForm(form.copy(rentControlled = it)) })
        }

        PrimaryButton(if (picked != null) "Read my notice" else "Continue without a file", vm::readNotice, busy = vm.busy != null)
        Text("You'll review and correct everything before any analysis runs.", style = MaterialTheme.typography.bodySmall, color = RR.InkSoft)
    }
}
