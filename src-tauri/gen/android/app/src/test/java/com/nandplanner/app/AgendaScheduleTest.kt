package com.nandplanner.app

import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class AgendaScheduleTest {
    private val zone = ZoneId.of("America/Sao_Paulo")
    private val day = LocalDate.of(2026, 12, 14)
    private fun timestamp(date: LocalDate, hour: Int, minute: Int = 0, inZone: ZoneId = zone) =
        date.atTime(hour, minute).atZone(inZone).toInstant().toEpochMilli()

    @Test fun taskTimedAlertsUseAllOffsets() {
        val item = AgendaItem("task:1", "Task", day, LocalTime.of(15, 0))
        val target = timestamp(day, 15)
        assertEquals(AgendaAlert(timestamp(day, 10), target), item.nextAlert(timestamp(day, 9), zone))
        assertEquals(AgendaAlert(timestamp(day, 12), target), item.nextAlert(timestamp(day, 10), zone))
        assertEquals(AgendaAlert(timestamp(day, 14), target), item.nextAlert(timestamp(day, 12), zone))
        assertNull(item.nextAlert(timestamp(day, 14), zone))
    }

    @Test fun meetingTimedAlertsUseBothOffsets() {
        val item = AgendaItem("event:1", "Meeting", day, LocalTime.of(15, 0))
        val target = timestamp(day, 15)
        assertEquals(AgendaAlert(timestamp(day, 13), target), item.nextAlert(timestamp(day, 12), zone))
        assertEquals(AgendaAlert(timestamp(day, 14, 30), target), item.nextAlert(timestamp(day, 13), zone))
        assertNull(item.nextAlert(timestamp(day, 14, 30), zone))
    }

    @Test fun dateOnlyTasksHaveFiveDailyAlerts() {
        val item = AgendaItem("task:1", "Task", day, null)
        var after = timestamp(day, 0)
        for (hour in listOf(6, 10, 14, 18, 22)) {
            val expected = timestamp(day, hour)
            assertEquals(AgendaAlert(expected, null), item.nextAlert(after, zone))
            after = expected
        }
        assertNull(item.nextAlert(after, zone))
    }

    @Test fun plannedAndDueDaysDoNotDuplicateAndChooseEarliest() {
        val same = AgendaItem("task:1", "Task", day, null, plannedDay = day)
        assertEquals(AgendaAlert(timestamp(day, 6), null), same.nextAlert(timestamp(day, 0), zone))
        val separate = same.copy(date = day.plusDays(1))
        assertEquals(AgendaAlert(timestamp(day, 6), null, planned = true), separate.nextAlert(timestamp(day, 0), zone))
        assertEquals(AgendaAlert(timestamp(day.plusDays(1), 6), null), separate.nextAlert(timestamp(day, 22), zone))
    }

    @Test fun recurrenceSkipsWeekendsExceptionsAndPausesAndHonorsEnd() {
        val friday = LocalDate.of(2026, 12, 18)
        val item = AgendaItem("event:1", "Meeting", friday, LocalTime.of(10, 0), repeat = "weekdays",
            repeatUntil = friday.plusDays(6), exceptions = setOf(friday.plusDays(3)),
            pauses = listOf(friday.plusDays(4)..friday.plusDays(5)))
        val next = friday.plusDays(6)
        assertEquals(AgendaAlert(timestamp(next, 8), timestamp(next, 10)), item.nextAlert(timestamp(friday, 9, 30), zone))
        assertNull(item.nextAlert(timestamp(next, 9, 30), zone))
    }

    @Test fun weeklyAndMonthlyRecurrencesFollowTheOriginalDate() {
        val weekly = AgendaItem("event:1", "Meeting", day, LocalTime.of(10, 0), repeat = "weekly")
        assertEquals(timestamp(day.plusWeeks(1), 10), weekly.targetForPin(timestamp(day, 11), zone))
        val jan31 = LocalDate.of(2027, 1, 31)
        val monthly = weekly.copy(date = jan31, repeat = "monthly")
        assertEquals(timestamp(LocalDate.of(2027, 2, 28), 10), monthly.targetForPin(timestamp(jan31, 11), zone))
        assertEquals(timestamp(LocalDate.of(2027, 3, 31), 10), monthly.targetForPin(timestamp(LocalDate.of(2027, 3, 1), 0), zone))
    }

    @Test fun dailyMeetingDoesNotReturnAnExpiredAlertAcrossMidnight() {
        val item = AgendaItem("event:1", "Meeting", day, LocalTime.of(0, 30), repeat = "daily")
        val tomorrow = day.plusDays(1)
        assertEquals(AgendaAlert(timestamp(tomorrow, 0), timestamp(tomorrow, 0, 30)), item.nextAlert(timestamp(day, 23), zone))
    }

    @Test fun alertTimesUseTheSuppliedTimeZone() {
        val tokyo = ZoneId.of("Asia/Tokyo")
        val item = AgendaItem("task:1", "Task", day, null)
        assertEquals(AgendaAlert(timestamp(day, 6, inZone = tokyo), null), item.nextAlert(timestamp(day, 0, inZone = tokyo), tokyo))
        assertEquals(AgendaAlert(timestamp(day, 6), null), item.nextAlert(timestamp(day, 0), zone))
    }

    @Test fun allDayMeetingCanBePinnedToTheNextOccurrence() {
        val item = AgendaItem("event:1", "Meeting", day, null, repeat = "weekly")
        assertNull(item.nextAlert(timestamp(day, 0), zone))
        assertNull(item.targetForPin(timestamp(day, 0), zone))
        assertEquals(day.plusWeeks(1), item.dayForPin(timestamp(day.plusDays(1), 0), zone))
    }
}
