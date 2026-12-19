package com.nandplanner.app

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.Plugin

@TauriPlugin
class AgendaPlugin(private val activity: Activity) : Plugin(activity) {
    @Command
    fun configure(invoke: Invoke) {
        run(invoke) {
            val args = invoke.getArgs()
            AgendaNotifications.access(activity) { setAccount(if (args.isNull("account")) null else args.getString("account")) }
            emptyMap<String, Any>()
        }
    }

    @Command
    fun agenda(invoke: Invoke) {
        run(invoke) {
            val args = invoke.getArgs()
            val account = args.getString("account")
            val command = args.getString("action")
            AgendaNotifications.access(activity) {
                check(isAccount(account)) { "Entre na sua conta para acessar as notificações." }
                when (command) {
                    "sync" -> replace(args.getJSONArray("items"))
                    "pin" -> setPinned(args.getString("key"), args.getBoolean("pinned"))
                    "resume" -> rebuild()
                    "backgroundTest" -> scheduleBackgroundTest()
                    "batterySettings" -> openBatterySettings()
                    "exactSettings" -> if (Build.VERSION.SDK_INT >= 31 && !canScheduleExact()) {
                        activity.startActivity(Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:${activity.packageName}")))
                    }
                    "notificationSettings" -> if (Build.VERSION.SDK_INT >= 26) {
                        activity.startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName))
                    } else {
                        activity.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${activity.packageName}")))
                    }
                }
                val target = if (command == "resume") (activity as? MainActivity)?.consumeAgendaTarget(account) else null
                status() + ("target" to target)
            }
        }
    }

    private fun openBatterySettings() {
        if (Build.MANUFACTURER.equals("samsung", ignoreCase = true)) {
            try {
                activity.startActivity(Intent("com.samsung.android.sm.ACTION_OPEN_CHECKABLE_LISTACTIVITY")
                    .setPackage("com.samsung.android.lool").putExtra("activity_type", 2))
                return
            } catch (_: ActivityNotFoundException) { /* abre os detalhes do app em outras versões da One UI */ }
            catch (_: SecurityException) { /* o fabricante pode restringir o atalho */ }
        }
        activity.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${activity.packageName}")))
    }

    private fun run(invoke: Invoke, work: () -> Map<String, Any?>) {
        activity.runOnUiThread {
            try { invoke.resolveObject(work()) }
            catch (e: Exception) { invoke.reject(e.message ?: "Falha ao atualizar as notificações da agenda.") }
        }
    }
}
