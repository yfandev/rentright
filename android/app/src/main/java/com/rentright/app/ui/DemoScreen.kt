package com.rentright.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp

private val RC_OPTIONS = listOf("unknown" to "Not sure", "yes" to "Rent controlled", "no" to "Not rent controlled")

/** Sign-in-free walkthrough: shows a clearly fictional landlord notice and runs the real engine on it. Nothing is stored. */
@Composable
fun DemoScreen(vm: AppViewModel) {
    val result = vm.demoResult
    if (result != null) {
        ReportContent(
            result.report, "Demo – fictional sample notice",
            actions = {
                PrimaryButton("Create an account to check my own notice", vm::closeDemo)
                SecondaryButton("Back to the notice", { vm.runDemoReset() }, modifier = Modifier.fillMaxWidth())
            },
            footer = {
                RRCard {
                    Text("What was read from the notice", style = MaterialTheme.typography.titleMedium)
                    Text("Read with ${result.readWith}. In the real flow you check and correct these before the analysis runs.", style = MaterialTheme.typography.bodySmall, color = RR.InkSoft)
                    result.extractionNotes.forEach { Banner(it, BannerKind.Info) }
                }
                RRCard {
                    Text("A sample letter", style = MaterialTheme.typography.titleMedium)
                    Banner("Nothing has been sent. This is only a preview. In the app you can edit the letter, copy it or save it as a PDF, then send it yourself if you decide to.", BannerKind.Info)
                    Text(result.letterBody, style = MaterialTheme.typography.bodyMedium)
                }
            },
        )
        return
    }

    var rc by rememberSaveable { mutableStateOf("unknown") }
    val info = vm.demoInfo
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(ScreenPadding), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        SecondaryButton("← Back to sign in", vm::closeDemo)
        RRCard(container = RR.PrimarySoft) {
            Text("DEMO – NO SIGN-IN", style = MaterialTheme.typography.labelLarge, color = RR.AccentDark)
            Text("See RentRight work on a sample notice", style = MaterialTheme.typography.titleLarge)
            Text("This is a made-up notice from a made-up landlord. Nothing you do here is saved.", color = RR.InkSoft)
        }
        vm.demoError?.let { Banner(it, BannerKind.Error) }
        if (info == null) {
            if (vm.demoError != null) SecondaryButton("Try again", vm::openDemo)
            return@Column
        }
        RRCard {
            Text("1. The landlord's notice", style = MaterialTheme.typography.titleMedium)
            Text(info.noticeText, fontFamily = FontFamily.Serif, style = MaterialTheme.typography.bodyMedium)
        }
        RRCard {
            Text("2. One thing the notice doesn't say", style = MaterialTheme.typography.titleMedium)
            Text("RentRight never assumes a unit is rent controlled just because it is in San Francisco. Try each answer and see how the analysis changes.", style = MaterialTheme.typography.bodySmall, color = RR.InkSoft)
            Text("Is the unit known to be rent controlled?")
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                RC_OPTIONS.forEach { (value, label) ->
                    FilterChip(
                        selected = rc == value, onClick = { rc = value }, label = { Text(label) },
                        colors = FilterChipDefaults.filterChipColors(selectedContainerColor = RR.Primary, selectedLabelColor = RR.Ink),
                    )
                }
            }
            Text("Last increase is set to ${info.lastIncreaseDate}.", style = MaterialTheme.typography.bodySmall, color = RR.InkSoft)
            PrimaryButton("Run the check on this notice", onClick = { vm.runDemo(rc) }, modifier = Modifier.fillMaxWidth())
        }
    }
}
