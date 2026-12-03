const prisma = require('../db/prisma');
const { getISOWeekInfo, getOrCreateWeek } = require('../utils/weekHelpers');

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const FIVE_PRAYERS = [
  { key: 'fajr', title: 'Fajr Prayer' },
  { key: 'dhuhr', title: 'Dhuhr Prayer' },
  { key: 'asr', title: 'Asr Prayer' },
  { key: 'maghrib', title: 'Maghrib Prayer' },
  { key: 'isha', title: 'Isha Prayer' },
];

function round1(val) {
  return val === null || val === undefined || Number.isNaN(val) ? null : Math.round(val * 10) / 10;
}

function round2(val) {
  return val === null || val === undefined || Number.isNaN(val) ? null : Math.round(val * 100) / 100;
}

function avg(arr) {
  const valid = arr.filter((v) => typeof v === 'number' && !Number.isNaN(v));
  if (valid.length === 0) return null;
  return valid.reduce((a, b) => a + b, 0) / valid.length;
}

function calcHoursBetween(from, to) {
  if (!from || !to) return null;
  const [fh, fm] = from.split(':').map(Number);
  const [th, tm] = to.split(':').map(Number);
  if (Number.isNaN(fh) || Number.isNaN(fm) || Number.isNaN(th) || Number.isNaN(tm)) return null;
  const fromMins = fh * 60 + fm;
  const toMins = th * 60 + tm;
  const diffMins = toMins >= fromMins ? toMins - fromMins : 24 * 60 - fromMins + toMins;
  return round2(diffMins / 60);
}

function timeStrTo12h(timeStr) {
  if (!timeStr) return null;
  const [hStr, mStr] = timeStr.split(':');
  const h = parseInt(hStr, 10);
  const m = parseInt(mStr, 10);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  const period = h >= 12 ? 'PM' : 'AM';
  const displayH = h % 12 === 0 ? 12 : h % 12;
  const displayM = m < 10 ? `0${m}` : m;
  return `${displayH < 10 ? `0${displayH}` : displayH}:${displayM} ${period}`;
}

function formatHoursAndMins(h) {
  if (!h || h === 0) return '0h';
  const hrs = Math.floor(h);
  const mins = Math.round((h - hrs) * 60);
  return mins === 0 ? `${hrs}h` : `${hrs}h ${mins}m`;
}

function timeToMins(timeStr, isBedtime = false) {
  if (!timeStr) return null;
  const [h, m] = timeStr.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  let mins = h * 60 + m;
  if (isBedtime && h < 12) mins += 24 * 60;
  return mins;
}

function minsToTimeStr(mins) {
  if (mins === null || mins === undefined || Number.isNaN(mins)) return null;
  let normalized = Math.round(mins) % (24 * 60);
  if (normalized < 0) normalized += 24 * 60;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function dayGoalToUtcDateStr(weekStartDate, dayOfWeek) {
  const d = new Date(weekStartDate);
  d.setUTCDate(d.getUTCDate() + dayOfWeek);
  return d.toISOString().slice(0, 10);
}

function addUtcDaysStr(dateStr, deltaDays) {
  const d = new Date(`${dateStr}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

function todayUtcStr() {
  return new Date().toISOString().slice(0, 10);
}

function normalizeDateRange({ fromDate, toDate, days = 30 } = {}) {
  const endStr = toDate || todayUtcStr();
  const startStr = fromDate || addUtcDaysStr(endStr, -(Math.max(1, Number(days) || 30) - 1));
  return {
    startStr,
    endStr,
    startDate: new Date(`${startStr}T00:00:00.000Z`),
    endDate: new Date(`${endStr}T23:59:59.999Z`),
  };
}

/** Builds clean vs. missed analytics for a habit from its DayGoal history. */
function buildHabitAnalytics(habit, todayStr = todayUtcStr()) {
  const timesRequired = habit.times_a_day ?? 1;
  const doneSet = new Set();
  const trackedSet = new Set();

  for (const dg of habit.day_goals || []) {
    if (!dg.week?.start_date) continue;
    const dateStr = dayGoalToUtcDateStr(dg.week.start_date, dg.day_of_week);
    if (dateStr > todayStr) continue;
    trackedSet.add(dateStr);
    if ((dg.completions?.length ?? 0) >= timesRequired) {
      doneSet.add(dateStr);
    }
  }

  const sortedTracked = [...trackedSet].sort();
  const firstDateStr = sortedTracked[0] ?? todayStr;
  const yesterdayStr = addUtcDaysStr(todayStr, -1);
  const todayDone = doneSet.has(todayStr);
  const todayStatus = todayDone ? 'clean' : 'pending';

  const timelineEndStr = todayDone ? todayStr : yesterdayStr;
  const finalizedDays = [];
  if (firstDateStr <= timelineEndStr) {
    let cursor = firstDateStr;
    while (cursor <= timelineEndStr) {
      finalizedDays.push({
        date: cursor,
        type: doneSet.has(cursor) ? 'clean' : 'missed',
      });
      cursor = addUtcDaysStr(cursor, 1);
    }
  }

  const timelineRuns = [];
  if (finalizedDays.length > 0) {
    let groupType = finalizedDays[0].type;
    let groupFrom = finalizedDays[0].date;
    let groupTo = finalizedDays[0].date;
    let groupCount = 1;

    for (let i = 1; i < finalizedDays.length; i++) {
      const item = finalizedDays[i];
      if (item.type === groupType) {
        groupTo = item.date;
        groupCount++;
      } else {
        timelineRuns.push({ type: groupType, count: groupCount, date_from: groupFrom, date_to: groupTo });
        groupType = item.type;
        groupFrom = item.date;
        groupTo = item.date;
        groupCount = 1;
      }
    }
    timelineRuns.push({ type: groupType, count: groupCount, date_from: groupFrom, date_to: groupTo });
    timelineRuns.reverse();
  }

  const cleanRuns = timelineRuns.filter((r) => r.type === 'clean');
  const missedRuns = timelineRuns.filter((r) => r.type === 'missed');

  const bestCleanRun = cleanRuns.reduce(
    (best, r) => (r.count > best.count ? r : best),
    { count: 0, date_from: null, date_to: null }
  );
  const worstMissedRun = missedRuns.reduce(
    (worst, r) => (r.count > worst.count ? r : worst),
    { count: 0, date_from: null, date_to: null }
  );

  const cleanDays = finalizedDays.filter((d) => d.type === 'clean').length;
  const missedDays = finalizedDays.filter((d) => d.type === 'missed').length;
  const totalTrackedDays = finalizedDays.length;
  const cleanRate = totalTrackedDays > 0 ? Math.round((cleanDays / totalTrackedDays) * 100) : 0;
  const avgCleanStreak = cleanRuns.length > 0 ? round1(cleanDays / cleanRuns.length) : 0;

  const activeRun = timelineRuns[0] ?? {
    type: 'pending',
    count: 0,
    date_from: todayStr,
    date_to: todayStr,
  };

  const windowStats = (daysCount) => {
    const startCutoff = addUtcDaysStr(todayStr, -(daysCount - 1));
    const slice = finalizedDays.filter((d) => d.date >= startCutoff);
    const clean = slice.filter((d) => d.type === 'clean').length;
    const total = slice.length;
    return {
      clean,
      total,
      rate: total > 0 ? Math.round((clean / total) * 100) : 0,
    };
  };

  const recentDays = [];
  for (let i = 13; i >= 0; i--) {
    const date = addUtcDaysStr(todayStr, -i);
    let status = 'untracked';
    if (date === todayStr) {
      status = todayDone ? 'clean' : 'pending';
    } else if (date >= firstDateStr) {
      status = doneSet.has(date) ? 'clean' : 'missed';
    }
    recentDays.push({ date, status });
  }

  // Day-of-week breakdown for missed days
  const byDow = Array.from({ length: 7 }, (_, i) => ({ day: DAY_NAMES[i], clean: 0, total: 0 }));
  for (const d of finalizedDays) {
    const dow = new Date(`${d.date}T00:00:00.000Z`).getUTCDay();
    byDow[dow].total++;
    if (d.type === 'clean') byDow[dow].clean++;
  }
  const weakDays = byDow
    .filter((d) => d.total >= 2)
    .map((d) => ({ day: d.day, rate: Math.round((d.clean / d.total) * 100), total: d.total }))
    .sort((a, b) => a.rate - b.rate)
    .slice(0, 2);

  return {
    id: habit.id,
    name: habit.title,
    habit_type: habit.habit_type || 'NEUTRAL',
    times_a_day: timesRequired,
    tracked_since: sortedTracked.length > 0 ? firstDateStr : null,
    today_status: todayStatus,
    active_run: activeRun,
    current_clean_streak: activeRun.type === 'clean' ? activeRun.count : 0,
    current_missed_streak: activeRun.type === 'missed' ? activeRun.count : 0,
    best_clean_streak: bestCleanRun.count,
    best_clean_run: bestCleanRun,
    worst_missed_streak: worstMissedRun.count,
    worst_missed_run: worstMissedRun,
    avg_clean_streak: avgCleanStreak,
    clean_days: cleanDays,
    missed_days: missedDays,
    total_tracked_days: totalTrackedDays,
    clean_rate: cleanRate,
    relapse_count: missedRuns.length,
    last_7_days: windowStats(7),
    last_30_days: windowStats(30),
    weak_days: weakDays,
    recent_days: recentDays,
    timeline_runs: timelineRuns,
  };
}

/** Computes exact day-by-day goal completion & sleep/work stats inside [startStr, endStr]. */
async function collectDailySeries({ fromDate, toDate, days = 30 } = {}) {
  const { startStr, endStr, startDate, endDate } = normalizeDateRange({ fromDate, toDate, days });

  const [insights, weeks] = await Promise.all([
    prisma.dailyInsight.findMany({
      where: {
        insight_date: { gte: startDate, lte: endDate },
      },
      orderBy: { insight_date: 'asc' },
    }),
    prisma.week.findMany({
      where: {
        start_date: { lte: endDate },
        end_date: { gte: startDate },
      },
      include: {
        day_goals: {
          where: { goal: { is_active: true } },
          include: {
            goal: { include: { category: true } },
            completions: true,
          },
        },
        week_goals: { orderBy: { order: 'asc' } },
      },
      orderBy: [{ year: 'asc' }, { week_number: 'asc' }],
    }),
  ]);

  const insightByDate = new Map();
  for (const ins of insights) {
    const dateStr = new Date(ins.insight_date).toISOString().slice(0, 10);
    insightByDate.set(dateStr, ins);
  }

  const dayMap = new Map();

  for (const w of weeks) {
    for (const dg of w.day_goals) {
      const dateStr = dayGoalToUtcDateStr(w.start_date, dg.day_of_week);
      if (dateStr < startStr || dateStr > endStr) continue;

      if (!dayMap.has(dateStr)) {
        dayMap.set(dateStr, {
          date: dateStr,
          day_of_week: dg.day_of_week,
          day_name: DAY_NAMES[dg.day_of_week],
          year: w.year,
          week_number: w.week_number,
          goals_total: 0,
          goals_achieved: 0,
          prayers: {},
          timed_work_hours: 0,
          legacy_sleep_hours: null,
          legacy_sleep_time: null,
          legacy_wake_time: null,
        });
      }

      const entry = dayMap.get(dateStr);
      const isSleepGoal =
        (dg.goal?.category?.name || '').toLowerCase() === 'sleep' ||
        (dg.goal?.title || '').toLowerCase() === 'sleep';

      if (isSleepGoal) {
        if (dg.time_from && dg.time_to) {
          entry.legacy_sleep_time = dg.time_from;
          entry.legacy_wake_time = dg.time_to;
          entry.legacy_sleep_hours = calcHoursBetween(dg.time_from, dg.time_to);
        }
        continue; // don't count sleep placeholder as a checkbox task
      }

      const times = dg.goal?.times_a_day ?? 1;
      const doneCount = Math.min(dg.completions?.length ?? 0, times);
      entry.goals_total += times;
      entry.goals_achieved += doneCount;

      if (dg.prayer_time) {
        entry.prayers[dg.prayer_time] = doneCount >= times;
      }

      if (dg.time_from && dg.time_to && (dg.goal?.category?.name || '').toLowerCase().includes('work')) {
        entry.timed_work_hours += calcHoursBetween(dg.time_from, dg.time_to) || 0;
      }
    }
  }

  // Merge any DailyInsight rows that didn't have DayGoals yet
  for (const [dateStr, ins] of insightByDate.entries()) {
    if (!dayMap.has(dateStr)) {
      dayMap.set(dateStr, {
        date: dateStr,
        day_of_week: ins.day_of_week,
        day_name: DAY_NAMES[ins.day_of_week],
        year: null,
        week_number: null,
        goals_total: ins.goals_total ?? 0,
        goals_achieved: ins.goals_achieved ?? 0,
        prayers: {},
        timed_work_hours: 0,
        legacy_sleep_hours: null,
        legacy_sleep_time: null,
        legacy_wake_time: null,
      });
    }
  }

  const series = [...dayMap.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((d) => {
      const ins = insightByDate.get(d.date);
      const sleep_time = ins?.sleep_time || d.legacy_sleep_time || null;
      const wake_up_time = ins?.wake_up_time || d.legacy_wake_time || null;
      const sleep_hours = sleep_time && wake_up_time ? calcHoursBetween(sleep_time, wake_up_time) : d.legacy_sleep_hours;
      const work_hours = ins?.work_hours ?? (d.timed_work_hours > 0 ? round2(d.timed_work_hours) : null);
      const goals_pct =
        d.goals_total > 0
          ? round1((d.goals_achieved / d.goals_total) * 100)
          : (ins?.goals_pct ?? null);

      const prayerKeys = Object.keys(d.prayers);
      const prayers_done = prayerKeys.filter((k) => d.prayers[k]).length;

      return {
        date: d.date,
        day_of_week: d.day_of_week,
        day_name: d.day_name,
        sleep_time,
        wake_up_time,
        sleep_hours,
        work_hours,
        energy: ins?.energy ?? null,
        focus: ins?.focus ?? null,
        satisfaction: ins?.satisfaction ?? null,
        goals_total: d.goals_total,
        goals_achieved: d.goals_achieved,
        goals_pct,
        prayers: d.prayers,
        prayers_done,
        prayers_total: prayerKeys.length,
        has_reflection: Boolean(ins?.evaluation || ins?.lesson),
      };
    });

  return { startStr, endStr, series, weeks };
}

async function getRangeSummary({ fromDate, toDate, days = 14 } = {}) {
  const { startStr, endStr, series, weeks } = await collectDailySeries({ fromDate, toDate, days });

  const totalGoals = series.reduce((s, d) => s + d.goals_total, 0);
  const achievedGoals = series.reduce((s, d) => s + d.goals_achieved, 0);
  const weekGoalsAll = weeks.flatMap((w) => w.week_goals || []);
  const weekGoalsDone = weekGoalsAll.filter((wg) => wg.is_checked).length;

  const avgBedMins = avg(series.map((d) => timeToMins(d.sleep_time, true)).filter((v) => v !== null));
  const avgWakeMins = avg(series.map((d) => timeToMins(d.wake_up_time, false)).filter((v) => v !== null));

  const prayersDone = series.reduce((s, d) => s + d.prayers_done, 0);
  const prayersTotal = series.reduce((s, d) => s + d.prayers_total, 0);

  return {
    from_date: startStr,
    to_date: endStr,
    tracked_days: series.length,
    avg_sleep_hours: round2(avg(series.map((d) => d.sleep_hours))),
    avg_bedtime: minsToTimeStr(avgBedMins),
    avg_wake_up_time: minsToTimeStr(avgWakeMins),
    avg_work_hours: round2(avg(series.map((d) => d.work_hours))),
    total_work_hours: round1(series.reduce((s, d) => s + (d.work_hours || 0), 0)),
    avg_energy: round1(avg(series.map((d) => d.energy))),
    avg_focus: round1(avg(series.map((d) => d.focus))),
    avg_satisfaction: round1(avg(series.map((d) => d.satisfaction))),
    goals_achieved: achievedGoals,
    goals_total: totalGoals,
    goal_completion_pct: totalGoals > 0 ? round1((achievedGoals / totalGoals) * 100) : null,
    prayers_done: prayersDone,
    prayers_total: prayersTotal,
    prayer_completion_pct: prayersTotal > 0 ? round1((prayersDone / prayersTotal) * 100) : null,
    week_goals_done: weekGoalsDone,
    week_goals_total: weekGoalsAll.length,
  };
}

async function getHabitStreaks({ goalId, includeAllCategories = false } = {}) {
  const where = { is_active: true };
  if (goalId) {
    where.id = Number(goalId);
  } else if (!includeAllCategories) {
    where.category = { name: { equals: 'Habits', mode: 'insensitive' } };
  }

  const habits = await prisma.goal.findMany({
    where,
    include: {
      category: true,
      day_goals: {
        include: {
          completions: true,
          week: true,
        },
      },
    },
    orderBy: [{ sort_order: 'asc' }, { id: 'asc' }],
  });

  const todayStr = todayUtcStr();
  const analytics = habits.map((h) => {
    const a = buildHabitAnalytics(h, todayStr);
    // Keep tool payload compact and clear
    return {
      id: a.id,
      name: a.name,
      category: h.category?.name || null,
      habit_type: a.habit_type,
      tracked_since: a.tracked_since,
      today_status: a.today_status,
      current_clean_streak: a.current_clean_streak,
      current_missed_streak: a.current_missed_streak,
      best_clean_streak: a.best_clean_streak,
      worst_missed_streak: a.worst_missed_streak,
      clean_rate_pct: a.clean_rate,
      relapse_count: a.relapse_count,
      last_7_days: a.last_7_days,
      last_30_days: a.last_30_days,
      weak_days: a.weak_days,
    };
  });

  return {
    as_of: todayStr,
    count: analytics.length,
    habits: analytics,
  };
}

async function getPrayerConsistency({ days = 30 } = {}) {
  const { startStr, endStr, series } = await collectDailySeries({ days });
  const stats = {};

  for (const p of FIVE_PRAYERS) {
    stats[p.key] = { key: p.key, title: p.title, done: 0, total: 0, missed_dates: [] };
  }

  for (const day of series) {
    for (const p of FIVE_PRAYERS) {
      if (day.prayers[p.key] !== undefined) {
        stats[p.key].total++;
        if (day.prayers[p.key]) {
          stats[p.key].done++;
        } else {
          stats[p.key].missed_dates.push(day.date);
        }
      }
    }
  }

  const breakdown = FIVE_PRAYERS.map((p) => {
    const s = stats[p.key];
    return {
      prayer: s.title,
      key: s.key,
      completed: s.done,
      tracked_days: s.total,
      completion_pct: s.total > 0 ? round1((s.done / s.total) * 100) : null,
      recent_missed_dates: s.missed_dates.slice(-5),
    };
  }).sort((a, b) => (a.completion_pct ?? 101) - (b.completion_pct ?? 101));

  const totalDone = breakdown.reduce((s, b) => s + b.completed, 0);
  const totalTracked = breakdown.reduce((s, b) => s + b.tracked_days, 0);

  return {
    from_date: startStr,
    to_date: endStr,
    overall_prayer_pct: totalTracked > 0 ? round1((totalDone / totalTracked) * 100) : null,
    weakest_prayer: breakdown[0] || null,
    prayers: breakdown,
  };
}

async function getSleepWorkTrends({ days = 14 } = {}) {
  const { startStr, endStr, series } = await collectDailySeries({ days });
  const compactDays = series.map((d) => ({
    date: d.date,
    day: d.day_name.slice(0, 3),
    sleep_time: d.sleep_time,
    wake_up_time: d.wake_up_time,
    sleep_hours: d.sleep_hours,
    work_hours: d.work_hours,
    energy: d.energy,
    focus: d.focus,
    satisfaction: d.satisfaction,
    goals_pct: d.goals_pct,
  }));

  return {
    from_date: startStr,
    to_date: endStr,
    avg_sleep_hours: round2(avg(series.map((d) => d.sleep_hours))),
    avg_work_hours: round2(avg(series.map((d) => d.work_hours))),
    avg_energy: round1(avg(series.map((d) => d.energy))),
    avg_focus: round1(avg(series.map((d) => d.focus))),
    avg_satisfaction: round1(avg(series.map((d) => d.satisfaction))),
    days: compactDays,
  };
}

async function getDayBreakdown({ date } = {}) {
  const targetStr = date || todayUtcStr();
  const targetDate = new Date(`${targetStr}T12:00:00.000Z`);
  const { year, week } = getISOWeekInfo(targetDate);
  const dayOfWeek = targetDate.getUTCDay();

  const weekRecord = await prisma.week.findUnique({
    where: { year_week_number: { year, week_number: week } },
    include: {
      day_goals: {
        where: { day_of_week: dayOfWeek },
        include: {
          goal: { include: { category: true } },
          completions: true,
        },
      },
      week_goals: { orderBy: { order: 'asc' } },
      daily_insights: { where: { day_of_week: dayOfWeek } },
    },
  });

  if (!weekRecord) {
    return {
      date: targetStr,
      found: false,
      message: `No tracking data exists for ${targetStr}.`,
    };
  }

  const insight = weekRecord.daily_insights[0] || null;
  const goals = weekRecord.day_goals.map((dg) => {
    const required = dg.goal?.times_a_day ?? 1;
    const completed = dg.completions?.length ?? 0;
    return {
      id: dg.id,
      goal_id: dg.goal_id,
      title: dg.goal?.title,
      category: dg.goal?.category?.name || null,
      prayer_time: dg.prayer_time,
      time_from: dg.time_from,
      time_to: dg.time_to,
      completed_count: completed,
      required_count: required,
      is_completed: completed >= required,
      notes: dg.notes,
    };
  });

  const activeReminders = await prisma.reminders.findMany({
    where: { is_active: true },
    select: { id: true, title: true, content: true },
    orderBy: { updated_at: 'desc' },
    take: 10,
  });

  return {
    date: targetStr,
    day_name: DAY_NAMES[dayOfWeek],
    week: { id: weekRecord.id, year: weekRecord.year, week_number: weekRecord.week_number },
    found: true,
    insight: insight
      ? {
          sleep_time: insight.sleep_time,
          wake_up_time: insight.wake_up_time,
          sleep_hours: calcHoursBetween(insight.sleep_time, insight.wake_up_time),
          work_hours: insight.work_hours,
          energy: insight.energy,
          focus: insight.focus,
          satisfaction: insight.satisfaction,
          goals_pct: insight.goals_pct,
          evaluation: insight.evaluation,
          lesson: insight.lesson,
        }
      : null,
    day_goals: goals,
    week_goals: weekRecord.week_goals,
    active_reminders_count: activeReminders.length,
  };
}

/** Deterministic coaching diagnostics: correlations, momentum, relapse risks & bottlenecks. */
async function getImprovementDiagnostics({ days = 30 } = {}) {
  const safeDays = Math.min(Math.max(7, Number(days) || 30), 90);
  const { startStr, endStr, series, weeks } = await collectDailySeries({ days: safeDays });
  const recent7Start = addUtcDaysStr(endStr, -6);

  const last7 = series.filter((d) => d.date >= recent7Start);
  const prevPeriod = series.filter((d) => d.date < recent7Start);

  const summarizeSlice = (slice) => {
    const gt = slice.reduce((s, d) => s + d.goals_total, 0);
    const ga = slice.reduce((s, d) => s + d.goals_achieved, 0);
    const pt = slice.reduce((s, d) => s + d.prayers_total, 0);
    const pd = slice.reduce((s, d) => s + d.prayers_done, 0);
    return {
      days: slice.length,
      goals_pct: gt > 0 ? round1((ga / gt) * 100) : null,
      prayer_pct: pt > 0 ? round1((pd / pt) * 100) : null,
      avg_sleep_hours: round2(avg(slice.map((d) => d.sleep_hours))),
      avg_work_hours: round2(avg(slice.map((d) => d.work_hours))),
      avg_energy: round1(avg(slice.map((d) => d.energy))),
      avg_focus: round1(avg(slice.map((d) => d.focus))),
      avg_satisfaction: round1(avg(slice.map((d) => d.satisfaction))),
    };
  };

  // 1. Sleep -> Next-day correlation
  const byDate = new Map(series.map((d) => [d.date, d]));
  const goodSleepNext = [];
  const poorSleepNext = [];
  for (const d of series) {
    if (d.sleep_hours === null && !d.sleep_time) continue;
    const nextStr = addUtcDaysStr(d.date, 1);
    const nextDay = byDate.get(nextStr);
    if (!nextDay) continue;

    const bedMins = timeToMins(d.sleep_time, true);
    const isLateOrShort =
      (d.sleep_hours !== null && d.sleep_hours < 6.5) ||
      (bedMins !== null && bedMins > 24 * 60 + 30); // after 00:30 AM

    const targetBucket = isLateOrShort ? poorSleepNext : goodSleepNext;
    targetBucket.push({
      goals_pct: nextDay.goals_pct,
      energy: nextDay.energy,
      focus: nextDay.focus,
      fajr_done: nextDay.prayers?.fajr,
    });
  }

  const bucketStats = (bucket) => {
    const fajrTracked = bucket.filter((b) => b.fajr_done !== undefined);
    const fajrDone = fajrTracked.filter((b) => b.fajr_done).length;
    return {
      sample_days: bucket.length,
      next_day_goals_pct: round1(avg(bucket.map((b) => b.goals_pct))),
      next_day_energy: round1(avg(bucket.map((b) => b.energy))),
      next_day_focus: round1(avg(bucket.map((b) => b.focus))),
      next_day_fajr_pct: fajrTracked.length > 0 ? round1((fajrDone / fajrTracked.length) * 100) : null,
    };
  };

  // 2. Day-of-week performance ranking
  const dowStats = Array.from({ length: 7 }, (_, i) => ({
    day: DAY_NAMES[i],
    samples: 0,
    goals_total: 0,
    goals_achieved: 0,
    energy_vals: [],
  }));
  for (const d of series) {
    const row = dowStats[d.day_of_week];
    if (!row) continue;
    row.samples++;
    row.goals_total += d.goals_total;
    row.goals_achieved += d.goals_achieved;
    if (d.energy !== null) row.energy_vals.push(d.energy);
  }
  const dayOfWeekRanking = dowStats
    .filter((r) => r.goals_total > 0)
    .map((r) => ({
      day: r.day,
      samples: r.samples,
      goals_pct: round1((r.goals_achieved / r.goals_total) * 100),
      avg_energy: round1(avg(r.energy_vals)),
    }))
    .sort((a, b) => (a.goals_pct ?? 0) - (b.goals_pct ?? 0));

  // 3. Habit risks & drops + Prayer bottlenecks
  const [habitData, prayerData] = await Promise.all([
    getHabitStreaks({}),
    getPrayerConsistency({ days: safeDays }),
  ]);

  const streaksAtRiskToday = habitData.habits.filter(
    (h) => h.today_status === 'pending' && h.current_clean_streak >= 2
  );
  const decliningHabits = habitData.habits
    .filter((h) => h.last_30_days.total >= 5 && h.last_7_days.rate < h.last_30_days.rate - 10)
    .map((h) => ({
      name: h.name,
      rate_7d: h.last_7_days.rate,
      rate_30d: h.last_30_days.rate,
      drop_pts: h.last_30_days.rate - h.last_7_days.rate,
      weak_days: h.weak_days,
    }));

  // 4. Current week goals still open
  const todayInfo = getISOWeekInfo(new Date());
  const currentWeek = await getOrCreateWeek(todayInfo.year, todayInfo.week);
  const openWeekGoals = (
    await prisma.week_Goal.findMany({
      where: { week_id: currentWeek.id, is_checked: false },
      orderBy: { order: 'asc' },
      select: { id: true, designation: true, notes: true },
    })
  );

  // 5. Work & overload check
  const highWorkDays = series.filter((d) => d.work_hours !== null && d.work_hours >= 7);
  const lowWorkDays = series.filter((d) => d.work_hours !== null && d.work_hours < 4);

  return {
    window: { from_date: startStr, to_date: endStr, days: safeDays },
    momentum: {
      last_7_days: summarizeSlice(last7),
      previous_period: summarizeSlice(prevPeriod),
    },
    sleep_impact_correlation: {
      good_sleep: bucketStats(goodSleepNext),
      short_or_late_sleep: bucketStats(poorSleepNext),
    },
    work_balance: {
      high_work_days_count: highWorkDays.length,
      high_work_avg_satisfaction: round1(avg(highWorkDays.map((d) => d.satisfaction))),
      high_work_avg_energy: round1(avg(highWorkDays.map((d) => d.energy))),
      low_work_days_count: lowWorkDays.length,
      low_work_avg_satisfaction: round1(avg(lowWorkDays.map((d) => d.satisfaction))),
    },
    weakest_days_of_week: dayOfWeekRanking.slice(0, 3),
    strongest_days_of_week: dayOfWeekRanking.slice(-2).reverse(),
    weakest_prayer: prayerData.weakest_prayer,
    prayers_summary: prayerData.prayers,
    streaks_at_risk_today: streaksAtRiskToday.map((h) => ({
      name: h.name,
      current_clean_streak: h.current_clean_streak,
      habit_type: h.habit_type,
    })),
    declining_habits: decliningHabits,
    open_week_goals: openWeekGoals,
    current_week: { year: currentWeek.year, week_number: currentWeek.week_number },
    days_with_reflections: series.filter((d) => d.has_reflection).length,
  };
}

module.exports = {
  DAY_NAMES,
  FIVE_PRAYERS,
  calcHoursBetween,
  timeStrTo12h,
  formatHoursAndMins,
  timeToMins,
  minsToTimeStr,
  dayGoalToUtcDateStr,
  addUtcDaysStr,
  todayUtcStr,
  buildHabitAnalytics,
  collectDailySeries,
  getRangeSummary,
  getHabitStreaks,
  getPrayerConsistency,
  getSleepWorkTrends,
  getDayBreakdown,
  getImprovementDiagnostics,
};
