package com.nandplanner.app

import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter

private const val ALERT = "com.nandplanner.app.AGENDA_ALERT"
private const val REFRESH_PIN = "com.nandplanner.app.REFRESH_PIN"
private const val PIN = "com.nandplanner.app.PIN"
private const val UNPIN = "com.nandplanner.app.UNPIN"
internal const val OPEN_AGENDA = "com.nandplanner.app.OPEN_AGENDA"
private const val TASK_CHANNEL = "agenda-tarefas"
private const val MEETING_CHANNEL = "agenda-reunioes"
private const val PIN_CHANNEL = "agenda-fixadas"
private const val MINUTE = 60_000L
private const val MAX_DELAY = 24 * 60 * MINUTE

class AgendaReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        try {
            AgendaNotifications.access(context) {
                when (intent.action) {
                    ALERT -> deliver(intent.getLongExtra("at", 0))
                    REFRESH_PIN -> refreshPins()
                    PIN, UNPIN -> {
                        val (account, key) = intent.data?.pathSegments?.takeIf { it.size == 2 } ?: return@access
                        if (isAccount(account)) setPinned(key, intent.action == PIN)
                    }
                    else -> rebuild()
                }
            }
        } catch (e: Exception) {
            Log.e("NandplannerAgenda", "Falha ao atualizar notificações da agenda", e)
        }
    }
}

internal class AgendaNotifications private constructor(private val context: Context) {
    private val prefs = context.getSharedPreferences("agenda_notifications", Context.MODE_PRIVATE)
    private val manager = context.getSystemService(NotificationManager::class.java)
    private val alarms = context.getSystemService(AlarmManager::class.java)
    private val zone = ZoneId.systemDefault()

    fun isAccount(account: String?) = prefs.getString("account", null) == account

    fun setAccount(account: String?) {
        if (isAccount(account)) return
        items().keys.forEach(::cancelNotice)
        prefs.edit().clear().putString("account", account).apply()
        rebuild()
    }

    fun replace(rows: JSONArray) {
        val stored = rows.toString()
        if (stored == prefs.getString("items", "[]")) return
        val old = items()
        val next = parseItems(rows)
        val pins = pinned().intersect(next.keys)
        (old.keys - next.keys).forEach(::cancelNotice)
        prefs.edit().putString("items", stored).putStringSet("pins", pins).apply()
        rebuild()
    }

    fun setPinned(key: String, pin: Boolean) {
        if (key !in items()) return
        val old = pinned()
        if ((key in old) == pin) return
        val next = if (pin) old + key else old - key
        prefs.edit().putStringSet("pins", next).apply()
        cancelNotice(key)
        rebuild()
    }

    fun status(): Map<String, Any> = mapOf(
        "pinned" to pinned().sorted(),
        "allowed" to NotificationManagerCompat.from(context).areNotificationsEnabled(),
        "exact" to canScheduleExact(),
    )

    fun rebuild() {
        val now = System.currentTimeMillis()
        val scheduled = prefs.getLong("scheduled", 0)
        if (scheduled in 1..now) deliver(scheduled) else scheduleAlert(now)
        refreshPins(force = true)
    }

    fun deliver(at: Long) {
        val now = System.currentTimeMillis()
        if (at == 0L || at != prefs.getLong("scheduled", 0) || at > now) return
        val floor = maxOf(at - 1, now - MAX_DELAY)
        val pins = pinned()
        for (item in items().values) {
            if (item.key in pins) continue
            var alert = item.nextAlert(floor, zone) ?: continue
            if (alert.at > now) continue
            // Quando o Android agrupa alarmes atrasados, exibe apenas o aviso mais recente por item.
            while (true) {
                val next = item.nextAlert(alert.at, zone) ?: break
                if (next.at > now) break
                alert = next
            }
            if (alert.target?.let { it <= now } == true) continue
            if (alert.target == null && localDay(alert.at) != localDay(now)) continue
            post(item, alertBody(item, alert, now), false)
        }
        scheduleAlert(now)
    }

    private fun scheduleAlert(now: Long) {
        val pins = pinned()
        val next = items().values.asSequence().filter { it.key !in pins }
            .mapNotNull { it.nextAlert(now, zone)?.at }.minOrNull() ?: 0L
        prefs.edit().putLong("scheduled", next).apply()
        val operation = broadcast(ALERT, next)
        if (next == 0L) {
            alarms.cancel(operation)
        } else {
            if (canScheduleExact()) {
                try {
                    alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, operation)
                    return
                } catch (_: SecurityException) { /* a permissão pode ser retirada durante o agendamento */ }
            }
            alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, operation)
        }
    }

    fun refreshPins(force: Boolean = false) {
        val now = System.currentTimeMillis()
        val items = items()
        val pins = pinned().mapNotNull(items::get)
        val allowed = NotificationManagerCompat.from(context).areNotificationsEnabled()
        val active = manager.activeNotifications.filter { it.id == NOTICE_ID }.map { it.tag }.toSet()
        var ticking = false
        for (item in pins) {
            val target = item.targetForPin(now, zone)
            ticking = ticking || (target != null && target > now)
            val body = target?.let { remaining(item, it, now) } ?: untimedPin(item, now)
            if (force || item.key !in active || target != null) post(item, body, true)
        }
        val operation = broadcast(REFRESH_PIN)
        if (!allowed || !ticking) {
            alarms.cancel(operation)
            return
        }
        val nextMinute = now / MINUTE * MINUTE + MINUTE
        // Atualizar o texto em minutos sem despertar o aparelho só para redesenhar a notificação.
        if (canScheduleExact()) {
            try {
                alarms.setExact(AlarmManager.RTC, nextMinute, operation)
                return
            } catch (_: SecurityException) { /* usa o agendamento aproximado */ }
        }
        alarms.set(AlarmManager.RTC, nextMinute, operation)
    }

    fun canScheduleExact(): Boolean = Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms()

    private fun setupChannels() {
        if (Build.VERSION.SDK_INT < 26) return
        manager.createNotificationChannels(listOf(
            NotificationChannel(TASK_CHANNEL, "Prazos e tarefas", NotificationManager.IMPORTANCE_HIGH).apply { enableVibration(true) },
            NotificationChannel(MEETING_CHANNEL, "Reuniões e compromissos", NotificationManager.IMPORTANCE_HIGH).apply { enableVibration(true) },
            NotificationChannel(PIN_CHANNEL, "Notificações fixadas", NotificationManager.IMPORTANCE_LOW),
        ))
    }

    @SuppressLint("MissingPermission")
    private fun post(item: AgendaItem, body: String, pinned: Boolean) {
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return
        setupChannels()
        val account = prefs.getString("account", null) ?: return
        val channel = if (pinned) PIN_CHANNEL else if (item.meeting) MEETING_CHANNEL else TASK_CHANNEL
        val category = if (item.meeting) "Reunião" else "Tarefa"
        val icon = if (item.meeting) R.drawable.ic_agenda_meeting else R.drawable.ic_agenda_task
        val tap = Intent(context, MainActivity::class.java).apply {
            action = OPEN_AGENDA
            data = itemUri(account, item.key)
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val builder = NotificationCompat.Builder(context, channel)
            .setSmallIcon(icon)
            .setColor(if (item.meeting) Color.rgb(114, 86, 202) else Color.rgb(19, 121, 91))
            .setContentTitle(item.title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setSubText(if (pinned) "Fixada · $category" else category)
            .setCategory(if (item.meeting) NotificationCompat.CATEGORY_EVENT else NotificationCompat.CATEGORY_REMINDER)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setContentIntent(PendingIntent.getActivity(context, 0, tap, FLAGS))
            .setAutoCancel(!pinned)
            .setOngoing(pinned)
            .setShowWhen(!pinned)
            .addAction(0, if (pinned) "Desafixar" else "Fixar", broadcast(if (pinned) UNPIN else PIN, uri = tap.data))
        if (pinned) builder.setOnlyAlertOnce(true).setSilent(true)
        else builder.setPriority(NotificationCompat.PRIORITY_HIGH).setDefaults(Notification.DEFAULT_ALL)
        manager.notify(item.key, NOTICE_ID, builder.build())
    }

    private fun alertBody(item: AgendaItem, alert: AgendaAlert, now: Long): String {
        val target = alert.target ?: return if (alert.planned) "Planejada para hoje" else "O prazo é hoje"
        return "${remaining(item, target, now)} · ${Instant.ofEpochMilli(target).atZone(zone).format(CLOCK)}"
    }

    private fun remaining(item: AgendaItem, target: Long, now: Long): String {
        val minutes = (maxOf(0, target - now) + MINUTE - 1) / MINUTE
        if (minutes == 0L) return if (item.meeting) "Horário de início atingido" else "Horário do prazo atingido"
        val duration = listOfNotNull(
            (minutes / 1440).takeIf { it > 0 }?.let { "$it d" },
            (minutes / 60 % 24).takeIf { it > 0 }?.let { "$it h" },
            (minutes % 60).takeIf { it > 0 }?.let { "$it min" },
        ).joinToString(" ")
        return if (item.meeting) "Começa em $duration" else "Prazo em $duration"
    }

    private fun localDay(at: Long) = Instant.ofEpochMilli(at).atZone(zone).toLocalDate()

    private fun untimedPin(item: AgendaItem, now: Long): String {
        val day = item.dayForPin(now, zone)
        if (day == null) return "Sem horário definido"
        val whenText = day.format(DAY)
        return when {
            item.meeting -> "Dia inteiro · $whenText"
            item.date != null -> "Prazo em $whenText"
            else -> "Planejada para $whenText"
        }
    }

    private fun broadcast(actionName: String, at: Long = 0, uri: Uri? = null): PendingIntent {
        val intent = Intent(context, AgendaReceiver::class.java).apply {
            action = actionName
            data = uri
            putExtra("at", at)
        }
        return PendingIntent.getBroadcast(context, 0, intent, FLAGS)
    }

    private fun cancelNotice(key: String) = manager.cancel(key, NOTICE_ID)
    private fun pinned(): Set<String> = prefs.getStringSet("pins", emptySet()).orEmpty()
    private fun items() = parseItems(JSONArray(prefs.getString("items", "[]")))

    companion object {
        private val lock = Any()
        private const val NOTICE_ID = 8301
        private const val FLAGS = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        private val CLOCK = DateTimeFormatter.ofPattern("HH:mm")
        private val DAY = DateTimeFormatter.ofPattern("dd/MM/yyyy")

        fun <T> access(context: Context, work: AgendaNotifications.() -> T): T = synchronized(lock) {
            AgendaNotifications(context.applicationContext).work()
        }

        private fun itemUri(account: String, key: String): Uri = Uri.Builder().scheme("nandplanner")
            .authority("agenda").appendPath(account).appendPath(key).build()

        private fun parseItems(rows: JSONArray): Map<String, AgendaItem> = rows.objects().mapNotNull { row ->
            val key = row.getString("key")
            val exceptions = row.optJSONArray("exceptions")?.let { list ->
                (0 until list.length()).mapNotNull { parseDate(list.optString(it)) }.toSet()
            }.orEmpty()
            val pauses = row.optJSONArray("pauses")?.objects()?.mapNotNull parsePause@{ pause ->
                val from = pause.date("from") ?: return@parsePause null
                val to = pause.date("to") ?: return@parsePause null
                from..to
            }?.toList().orEmpty()
            if (!key.startsWith("task:") && !key.startsWith("event:")) return@mapNotNull null
            AgendaItem(key, row.getString("title"), row.date("date"), row.text("time")?.let {
                runCatching { LocalTime.parse(it) }.getOrNull()
            }, row.date("plannedDay"), row.optString("repeat", "none"), row.date("repeatUntil"), exceptions, pauses)
        }.associateBy { it.key }

        private fun JSONArray.objects() = (0 until length()).asSequence().mapNotNull(::optJSONObject)
        private fun JSONObject.text(name: String): String? = if (isNull(name)) null else optString(name)
        private fun JSONObject.date(name: String) = text(name)?.let(::parseDate)
        private fun parseDate(value: String): LocalDate? = runCatching { LocalDate.parse(value) }.getOrNull()
    }
}
