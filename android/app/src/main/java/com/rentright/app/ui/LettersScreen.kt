package com.rentright.app.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.rentright.app.data.Letter
import com.rentright.app.util.Format

@Composable
fun LettersScreen(vm: AppViewModel, id: String) {
    LaunchedEffect(id) { vm.ensureDetail(id) }
    val d = vm.detail?.takeIf { it.id == id } ?: return Loading()
    val selected = d.letters.firstOrNull { it.id == vm.selectedLetterId }
    if (selected != null) LetterEditor(vm, selected) else LetterList(vm, d.letters)
}

@Composable
private fun LetterList(vm: AppViewModel, letters: List<Letter>) {
    var name by rememberSaveable { mutableStateOf("") }
    var address by rememberSaveable { mutableStateOf("") }
    var polish by rememberSaveable { mutableStateOf(false) }
    val openai = vm.config?.openaiConfigured == true
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(ScreenPadding), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("Letters", style = MaterialTheme.typography.headlineMedium)
        Banner("RentRight never sends anything. You review the letter, then send it yourself if you choose to.", BannerKind.Info)
        RRCard {
            Text("Draft a new letter", style = MaterialTheme.typography.titleMedium, color = RR.AccentDark)
            Text("A polite, non-accusatory request for information that cites the sources in your report. You can edit every word.", color = RR.InkSoft)
            RRField("Your name (for the sign-off)", name, { name = it })
            RRField("Your address (optional)", address, { address = it })
            if (openai) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(polish, { polish = it }, colors = CheckboxDefaults.colors(checkedColor = RR.Accent))
                    Text("Smooth the wording with OpenAI (facts and citations stay the same)", style = MaterialTheme.typography.bodyMedium)
                }
            } else Text("The standard template is used. OpenAI wording help isn't configured on this server.", style = MaterialTheme.typography.bodySmall, color = RR.InkSoft)
            PrimaryButton("Draft letter", { vm.draftLetter(name, address, polish && openai) }, busy = vm.busy != null)
        }
        if (letters.isNotEmpty()) Text("Your letters", style = MaterialTheme.typography.titleMedium)
        letters.forEach { l ->
            RRCard(Modifier.clickable { vm.selectLetter(l.id) }) {
                Text(l.body.lineSequence().firstOrNull { it.isNotBlank() } ?: "Letter", fontWeight = FontWeight.SemiBold, maxLines = 1)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    if (l.saved) Tag("Saved") else Tag("Draft", RR.Blush, RR.InkSoft)
                    Tag(if (l.generatedBy == "template") "Template" else "OpenAI-assisted", RR.Blush, RR.InkSoft)
                }
                Text("Updated ${Format.dateTime(l.updatedAt)}", style = MaterialTheme.typography.bodySmall, color = RR.InkSoft)
            }
        }
    }
}

@Composable
private fun LetterEditor(vm: AppViewModel, letter: Letter) {
    var body by rememberSaveable(letter.id) { mutableStateOf(letter.body) }
    var confirmDelete by remember { mutableStateOf(false) }
    val clipboard = LocalClipboardManager.current
    val pdf = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/pdf")) { uri -> if (uri != null) vm.writeLetterPdf(letter, uri) }
    val dirty = body != letter.body

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(ScreenPadding), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("Your letter", style = MaterialTheme.typography.headlineMedium)
        Banner("Nothing has been sent. Copy it or save it as a PDF, then send it yourself if you decide to.", BannerKind.Info)
        if (letter.generatedBy != "template") Banner("The wording was smoothed by OpenAI. Check that the figures and citations are still right.", BannerKind.Warn)
        RRField("Letter text", body, { body = it }, singleLine = false, minLines = 14)
        PrimaryButton(if (letter.saved && !dirty) "Saved to history" else "Save to history", { vm.saveLetter(letter, body, true) }, enabled = body.trim().length >= 20 && (dirty || !letter.saved), busy = vm.busy != null)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            SecondaryButton("Copy", { clipboard.setText(AnnotatedString(body)); vm.say("Letter copied.") }, Modifier.weight(1f))
            SecondaryButton("Download PDF", {
                if (dirty) vm.say("Save your changes first so the PDF matches your edits.") else pdf.launch("rentright-letter-${Format.safeFilename(letter.id.take(8))}.pdf")
            }, Modifier.weight(1f))
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            SecondaryButton("All letters", { vm.selectLetter(null) }, Modifier.weight(1f))
            SecondaryButton("Delete", { confirmDelete = true }, Modifier.weight(1f))
        }
        Text("To regenerate, go to All letters and draft a new one. Your edited letters are kept until you delete them.", style = MaterialTheme.typography.bodySmall, color = RR.InkSoft)
    }
    if (confirmDelete) AlertDialog(
        onDismissRequest = { confirmDelete = false },
        title = { Text("Delete this letter?") }, text = { Text("This can't be undone.") },
        confirmButton = { TextButton(onClick = { confirmDelete = false; vm.deleteLetter(letter) }) { Text("Delete", color = RR.Bad, fontWeight = FontWeight.Bold) } },
        dismissButton = { TextButton(onClick = { confirmDelete = false }) { Text("Keep it") } },
    )
}
