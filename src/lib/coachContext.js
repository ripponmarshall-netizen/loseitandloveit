import { addDays, daysBetween, lastNDates } from './dates.js'
import { CONDITIONS, ageFromBirthYear, adaptiveTdee, cleanConditions, dailyTotals, entryTotals, goalProgress, latestWeighIn, milestones, projectGoalDate, trendOn, weeklyRate, workoutSummary } from './calc.js'
import { FREQUENCY_LABEL, MOOD_BY_V, SYMPTOM_BY_ID, SITE_BY_ID } from '../data/glp1.js'
import { planDoseStatus, doseStatusLabel, doseStep, formatDose, glp1Plan, summariseDailyLogs, waterTargetMl } from './glp1.js'
import { computeFindings, recentHealth } from './findings.js'
import { blockWeek, guidedPerWeek, weekProgress } from './block.js'

// The compact snapshot of the user's data sent with each coach message.
// Keep it small: it is re-sent every turn and billed as input tokens.
const moodsOn = (moods, date) => {
  const list = moods.filter((m) => m.log_date === date)
  return list.length > 1 ? list.map((m) => MOOD_BY_V[m.mood]?.label).join(' → ') : undefined
}

export async function buildCoachContext({ store, profile, series, weights, targets, today }) {
  // 60 days for the patterns; the day-by-day numbers below use the last 28.
  const history = await store.listEntries(addDays(today, -59), today)
  const entries = history.filter((e) => e.log_date >= addDays(today, -27))
  const daily = dailyTotals(entries)
  // Workouts are optional: if the table isn't there yet, coach without them.
  const workouts = await store.listWorkouts(addDays(today, -13), today).catch(() => [])
  // GLP-1 and check-ins are optional too (migration 0003).
  const [doses, longLogs, moods, trainingPlan, month] = await Promise.all([
    store.listRecentDoses(12).catch(() => []),
    store.listDailyLogs(addDays(today, -89), today).catch(() => []),
    store.listMoods ? store.listMoods(addDays(today, -13), today).catch(() => []) : [],
    // The workout buddy (0010): the active plan and a month of sessions.
    store.activePlan ? store.activePlan().catch(() => null) : null,
    store.listWorkouts(addDays(today, -27), today).catch(() => []),
  ])
  const logs = longLogs.filter((l) => l.log_date >= addDays(today, -13))
  const last = series[series.length - 1]
  // What the user sees as their weight: the newest reading, not the day's first.
  const newest = latestWeighIn(weights)
  const currentKg = newest ? Number(newest.weight_kg) : last?.weight
  const rate = weeklyRate(series)
  const now = new Date()
  const plan = glp1Plan(profile)
  const waterTarget = waterTargetMl(currentKg ?? Number(profile.start_weight_kg), profile.water_target_ml)
  const patterns = computeFindings({
    today, entries: history, dailyLogs: longLogs, weights, series, doses, plan, targets,
    units: profile.units || 'imperial', dayStartHour: profile.day_start_hour ?? 0,
  })
  const health = recentHealth({ today, dailyLogs: longLogs })

  return {
    note: 'All weights in kg. Talk to the user in their preferred units.',
    today,
    local_time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
    profile: {
      name: profile.display_name || undefined,
      sex: profile.sex,
      age: ageFromBirthYear(profile.birth_year),
      height_cm: Number(profile.height_cm),
      activity_level: profile.activity_level,
      goal_weight_kg: Number(profile.goal_weight_kg),
      planned_weekly_loss_kg: Number(profile.weekly_rate_kg),
      preferred_units: profile.units === 'imperial' ? 'lb, ft/in' : 'kg, cm',
      day_starts_at_hour: profile.day_start_hour,
      coach_notes: profile.coach_notes || undefined,
      exercise_eatback_pct: profile.exercise_eatback_pct ?? 0,
      health_conditions: cleanConditions(profile.conditions, profile.sex).map((c) => CONDITIONS[c].short),
    },
    targets: targets && {
      calories: targets.calories,
      protein_g: targets.protein,
      carbs_g: targets.carbs,
      fat_g: targets.fat,
      formula_maintenance_kcal: targets.tdee,
      macro_split: targets.split,
      warnings: targets.warnings.length ? targets.warnings : undefined,
    },
    weight: last && {
      current_kg: currentKg,
      note: 'current_kg (the latest weigh-in) is what the user sees as their weight: quote that. trend_kg is the smoothed trend, for direction and rate only.',
      latest_weigh_in: newest ? { date: newest.log_date, kg: currentKg } : { date: last.date, kg: last.weight },
      trend_kg: last.trend,
      start_kg: Number(profile.start_weight_kg),
      goal_kg: Number(profile.goal_weight_kg) || null,
      ...goalFields(profile, currentKg),
      weekly_change_kg: rate == null ? null : Math.round(rate * 100) / 100,
      projected_goal_date: projectGoalDate(series, Number(profile.goal_weight_kg), today, rate),
      weigh_ins_last_28_days: series.filter((p) => p.date >= addDays(today, -27)).length,
      milestones: milestones(profile.start_weight_kg, last.trend).map((m) => ({
        pct_loss: m.pct,
        target_kg: Math.round(m.targetKg * 10) / 10,
        reached: m.reached,
      })),
      recent_weigh_in_notes: series.filter((p) => p.note && p.date >= addDays(today, -13)).map((p) => ({ date: p.date, note: p.note })),
    },
    adaptive_maintenance: adaptiveTdee({ daily, series, endDate: addDays(today, -1) }) || 'not enough data yet',
    last_14_days: lastNDates(today, 14).map((d) => ({
      date: d,
      kcal: daily[d]?.calories ?? 0,
      protein_g: daily[d]?.protein ?? 0,
      items_logged: daily[d]?.count ?? 0,
    })),
    workouts_last_7_days: workoutSummary(workouts.filter((w) => w.log_date > addDays(today, -7))),
    workout_buddy: trainingContext(profile, trainingPlan, month, today),
    workouts_last_14_days: workouts.map((w) => ({
      date: w.log_date,
      type: w.kind === 'treadmill' ? `treadmill ${w.mode || ''}`.trim() : w.activity,
      name: w.name,
      minutes: Number(w.duration_min),
      speed_kmh: w.speed_kmh != null ? Number(w.speed_kmh) : undefined,
      incline_pct: w.incline_pct != null ? Number(w.incline_pct) : undefined,
      intensity: w.intensity || undefined,
      exercises: w.exercises?.length ? w.exercises.map((x) => `${x.name}${x.sets ? ` ${x.sets}x${x.reps}` : ''}`).join('; ') : undefined,
      effort_1to10: w.rpe ?? undefined,
      net_kcal: w.calories_burned,
    })),
    glp1: plan ? glp1Context({ plan, doses, series, today }) : 'not taking a GLP-1 medicine',
    water_target_ml: waterTarget,
    daily_checkins_last_14_days: logs.length
      ? {
          summary: (({ days, mood, energy, appetite, waterMl, symptoms }) => ({
            days_logged: days,
            avg_mood_1to5: mood,
            avg_energy_1to5: energy,
            avg_appetite_1to5_3_is_normal: appetite,
            avg_water_ml: waterMl,
            symptom_days: Object.fromEntries(symptoms.map(([id, n]) => [SYMPTOM_BY_ID[id]?.label || id, n])),
          }))(summariseDailyLogs(logs, moods)),
          days: logs.map((l) => ({
            date: l.log_date,
            mood: l.mood ? MOOD_BY_V[l.mood]?.label : undefined,
            // Several check-ins that day: how the mood moved (oldest first).
            mood_through_day: moodsOn(moods, l.log_date),
            energy: l.energy || undefined,
            appetite: l.appetite || undefined,
            water_ml: l.water_ml || undefined,
            symptoms: l.symptoms?.length ? l.symptoms.map((x) => SYMPTOM_BY_ID[x]?.label || x).join(', ') : undefined,
            note: l.note || undefined,
            sleep_h: l.sleep_min != null ? Math.round((l.sleep_min / 60) * 10) / 10 : undefined,
            steps: l.steps ?? undefined,
          })),
        }
      : 'no check-ins yet',
    // Worked out by the app with minimum sample sizes (lib/findings.js), most useful first.
    patterns_found_by_the_app: patterns.length ? patterns.slice(0, 5).map((f) => f.text) : undefined,
    sleep_and_steps_apple_health: health || undefined,
    today_log: entries
      .filter((e) => e.log_date === today)
      .map((e) => ({ meal: e.meal, food: e.name, servings: Number(e.servings), kcal: entryTotals(e).calories, protein_g: entryTotals(e).protein })),
  }
}

// The buddy's setup and plan, so Mimi's chat knows what they're training for.
function trainingContext(profile, plan, workouts, today) {
  const p = profile.training_prefs
  if (!p && !plan) return 'not set up'
  const progress = plan ? weekProgress(plan, workouts, today) : null
  return {
    kit: p?.kit?.length ? p.kit.join(', ') : 'bodyweight only',
    days_a_week: p?.days,
    minutes: p?.minutes,
    goal: p?.goal,
    no_jumping: p?.quiet || undefined,
    limits: p?.limits?.length ? p.limits.join(', ') : undefined,
    health_check: p?.screen?.flags?.length ? 'some yes answers: gentle plan, see a doctor first' : p?.screen ? 'all clear' : undefined,
    plan: plan
      ? { title: plan.title, week: `${Math.min(blockWeek(plan, today), plan.weeks)} of ${plan.weeks}`, sessions_this_week: `${progress.done} of ${progress.target}`, sessions: plan.sessions.map((s) => s.name).join(', ') }
      : 'no plan yet',
    guided_sessions_per_week_last_4: guidedPerWeek(workouts, today, 4).join(', '),
  }
}

function glp1Context({ plan, doses, series, today }) {
  const status = planDoseStatus(plan, doses, today)
  const step = doseStep(plan.id, plan.dose)
  const start = plan.startedOn ? trendOn(series, plan.startedOn) || series.find((p) => p.date >= plan.startedOn) : null
  const last = series[series.length - 1]
  return {
    medicine: plan.name,
    generic: plan.med.generic,
    route: plan.route,
    frequency: FREQUENCY_LABEL[plan.frequency],
    current_dose: formatDose(plan.dose, plan.unit),
    dose_step: step ? `step ${step.step} of ${step.of} on the usual ladder (${plan.med.doses.join(', ')} ${plan.unit})` : 'not a standard step',
    started_on: plan.startedOn || undefined,
    weeks_on_medicine: plan.startedOn ? Math.floor(daysBetween(plan.startedOn, today) / 7) : undefined,
    trend_change_since_start_kg: start && last ? Math.round((last.trend - start.trend) * 10) / 10 : undefined,
    next_dose: doseStatusLabel(status),
    days_since_last_dose: doses[0] ? daysBetween(doses[0].log_date, today) : plan.startedOn ? daysBetween(plan.startedOn, today) : undefined,
    doses_logged_in_app: doses.length ? undefined : 'none yet; schedule assumes the first dose was on the start date',
    recent_doses: doses.slice(0, 6).map((d) => ({
      date: d.log_date,
      dose: formatDose(d.dose, d.unit),
      site: d.site ? SITE_BY_ID[d.site]?.label : undefined,
      notes: d.notes || undefined,
    })),
  }
}

// The main goal from the profile, measured from the latest weigh-in (as the app shows it).
function goalFields(profile, currentKg) {
  const g = goalProgress(profile.start_weight_kg, profile.goal_weight_kg, currentKg)
  if (!g) return {}
  return {
    to_goal_kg: Math.round(g.toGoalKg * 10) / 10,
    goal_progress_pct: Math.round(g.fraction * 100),
    goal_reached: g.reached,
  }
}
