package com.nandplanner.app

import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.temporal.ChronoUnit

internal data class AgendaAlert(val at: Long, val target: Long?, val planned: Boolean = false)

internal data class AgendaItem(
    val key: String,
    val title: String,
    val date: LocalDate?,
    val time: LocalTime?,
    val plannedDay: LocalDate? = null,
    val repeat: String = "none",
    val repeatUntil: LocalDate? = null,
    val exceptions: Set<LocalDate> = emptySet(),
    val pauses: List<ClosedRange<LocalDate>> = emptyList(),
) {
    val meeting get() = key.startsWith("event:")

    fun nextAlert(after: Long, zone: ZoneId): AgendaAlert? {
        if (meeting) {
            val hour = time ?: return null
            return generateSequence(nextOccurrence(localDay(after, zone))) { nextOccurrence(it.plusDays(1)) }
                .flatMap { timedAlerts(it, hour, zone, MEETING_LEADS) }
                .firstOrNull { it.at > after }
        }
        val alerts = mutableListOf<AgendaAlert>()
        if (date != null) {
            alerts += if (time != null) timedAlerts(date, time, zone, TASK_LEADS) else dailyAlerts(date, zone, false)
        }
        if (plannedDay != null && plannedDay != date) alerts += dailyAlerts(plannedDay, zone, true)
        return alerts.filter { it.at > after }.minByOrNull { it.at }
    }

    fun targetForPin(now: Long, zone: ZoneId): Long? {
        val hour = time ?: return null
        val base = date ?: return null
        if (!meeting || repeat == "none") return at(base, hour, zone)
        val day = localDay(now, zone)
        val occurrence = nextOccurrence(if (at(day, hour, zone) < now) day.plusDays(1) else day)
        return occurrence?.let { at(it, hour, zone) }
    }

    fun dayForPin(now: Long, zone: ZoneId): LocalDate? =
        if (meeting && repeat != "none") nextOccurrence(localDay(now, zone)) else date ?: plannedDay

    private fun nextOccurrence(from: LocalDate): LocalDate? {
        val base = date ?: return null
        var cursor = maxOf(base, from)
        while (repeatUntil == null || cursor <= repeatUntil) {
            val next = when (repeat) {
                "daily" -> cursor
                "weekdays" -> cursor.plusDays(when (cursor.dayOfWeek.value) { 6 -> 2L; 7 -> 1L; else -> 0L })
                "weekly" -> cursor.plusDays((7 - ChronoUnit.DAYS.between(base, cursor) % 7) % 7)
                "monthly" -> {
                    val month = cursor.withDayOfMonth(1)
                    val candidate = month.withDayOfMonth(minOf(base.dayOfMonth, month.lengthOfMonth()))
                    if (candidate >= cursor) candidate else month.plusMonths(1).let {
                        it.withDayOfMonth(minOf(base.dayOfMonth, it.lengthOfMonth()))
                    }
                }
                else -> if (cursor == base) base else return null
            }
            if (repeatUntil != null && next > repeatUntil) return null
            val pauseEnd = pauses.filter { next in it }.maxOfOrNull { it.endInclusive }
            if (pauseEnd == null && next !in exceptions) return next
            cursor = (pauseEnd ?: next).plusDays(1)
        }
        return null
    }

    private companion object {
        val MEETING_LEADS = listOf(120L, 30L)
        val TASK_LEADS = listOf(300L, 180L, 60L)
        val DAILY_HOURS = listOf(6, 10, 14, 18, 22)

        fun localDay(epoch: Long, zone: ZoneId): LocalDate = Instant.ofEpochMilli(epoch).atZone(zone).toLocalDate()
        fun at(day: LocalDate, time: LocalTime, zone: ZoneId): Long = day.atTime(time).atZone(zone).toInstant().toEpochMilli()

        fun timedAlerts(day: LocalDate, time: LocalTime, zone: ZoneId, leads: List<Long>): List<AgendaAlert> {
            val target = at(day, time, zone)
            return leads.map { AgendaAlert(target - it * 60_000L, target) }
        }

        fun dailyAlerts(day: LocalDate, zone: ZoneId, planned: Boolean): List<AgendaAlert> =
            DAILY_HOURS.map { AgendaAlert(at(day, LocalTime.of(it, 0), zone), null, planned) }
    }
}
