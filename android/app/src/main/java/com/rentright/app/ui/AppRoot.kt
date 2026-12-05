package com.rentright.app.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.clickable
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.AddCircle
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.Home
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CenterAlignedTopAppBar
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.foundation.layout.imePadding
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Surface
import androidx.compose.ui.unit.dp

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AppRoot(vm: AppViewModel) {
    val snackbar = remember { SnackbarHostState() }
    LaunchedEffect(vm.message) { vm.message?.let { snackbar.showSnackbar(it); vm.consumeMessage() } }

    when (vm.session) {
        Session.Checking -> Box(Modifier.fillMaxSize().background(RR.Background)) { Loading("Starting RentRight…") }
        Session.SignedOut -> {
            BackHandler(enabled = vm.demoOpen) { vm.closeDemo() }
            Box(Modifier.fillMaxSize().background(RR.Background)) {
                if (vm.demoOpen) DemoScreen(vm) else AuthScreen(vm)
                vm.busy?.let { BusyOverlay(it) }
            }
        }
        Session.SignedIn -> SignedInShell(vm, snackbar)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SignedInShell(vm: AppViewModel, snackbar: SnackbarHostState) {
    val route = vm.route
    BackHandler(enabled = vm.stack.size > 1) { vm.back() }
    val titleFor = when (route) {
        Route.Home -> "RentRight"; Route.New -> "New check"; Route.History -> "History"
        is Route.Review -> "Review details"; is Route.Report -> "Your report"; is Route.Letters -> "Letter"
    }
    val topLevel = route is Route.Home || route is Route.New || route is Route.History

    Scaffold(
        containerColor = RR.Background,
        snackbarHost = { SnackbarHost(snackbar) },
        topBar = {
            CenterAlignedTopAppBar(
                title = { Text(titleFor, fontWeight = FontWeight.Bold) },
                navigationIcon = {
                    if (vm.stack.size > 1) IconButton(onClick = { if (route is Route.Letters && vm.selectedLetterId != null) vm.selectLetter(null) else vm.back() }) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
                colors = TopAppBarDefaults.centerAlignedTopAppBarColors(containerColor = RR.Primary, titleContentColor = RR.Ink, navigationIconContentColor = RR.Ink),
            )
        },
        bottomBar = {
            if (topLevel) NavigationBar(containerColor = Color.White) {
                val items = listOf(Triple(Route.Home, "Home", Icons.Filled.Home), Triple(Route.New, "New", Icons.Filled.AddCircle), Triple(Route.History, "History", Icons.Filled.History))
                items.forEach { (r, label, icon) ->
                    NavigationBarItem(
                        selected = route == r, onClick = { vm.tab(r) }, icon = { Icon(icon, contentDescription = null) }, label = { Text(label) },
                        colors = NavigationBarItemDefaults.colors(selectedIconColor = RR.Ink, selectedTextColor = RR.AccentDark, indicatorColor = RR.Primary, unselectedIconColor = RR.InkSoft, unselectedTextColor = RR.InkSoft),
                    )
                }
            }
        },
    ) { pad ->
        Box(Modifier.padding(pad).fillMaxSize().imePadding()) {
            when (route) {
                Route.Home -> HomeScreen(vm)
                Route.New -> NewScreen(vm)
                Route.History -> HistoryScreen(vm)
                is Route.Review -> ReviewScreen(vm)
                is Route.Report -> ReportScreen(vm, route.id)
                is Route.Letters -> LettersScreen(vm, route.id)
            }
            vm.busy?.let { BusyOverlay(it) }
        }
    }

    vm.pendingDelete?.let { id ->
        AlertDialog(
            onDismissRequest = vm::cancelDelete,
            title = { Text("Delete this notice?") },
            text = { Text("This permanently deletes the uploaded file, report and letters for this notice. It can't be undone.") },
            confirmButton = { TextButton(onClick = { vm.cancelDelete(); vm.deleteAnalysis(id) }) { Text("Delete", color = RR.Bad, fontWeight = FontWeight.Bold) } },
            dismissButton = { TextButton(onClick = vm::cancelDelete) { Text("Keep it") } },
        )
    }
}

/** Blocks taps while a request is running and says what is happening. */
@Composable
fun BusyOverlay(text: String) {
    Box(Modifier.fillMaxSize().background(Color(0x66FFFFFF)).clickable(enabled = true, onClick = {}), contentAlignment = Alignment.Center) {
        Surface(shape = RoundedCornerShape(16.dp), color = Color.White, border = RR.cardBorder, shadowElevation = 4.dp) {
            Row(Modifier.padding(20.dp), horizontalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
                CircularProgressIndicator(color = RR.Accent, modifier = Modifier.padding(2.dp))
                Text(text, color = RR.Ink)
            }
        }
    }
}
