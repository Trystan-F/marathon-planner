# AGENTS.md — Adaptive Marathon Training App

## 1. Mission

Build a personal, mobile-first running training planner that helps the athlete prepare for a first marathon on **Sunday 14 March 2027**, with a stretch/primary performance goal of **sub-3:30:00** (approximately **4:58.6/km** over 42.195 km).

The app must work around a busy schedule of tennis coaching, padel, strength training, travel and other commitments. It must support a minimum of two runs per week and a preferred three-run week, without treating missed optional sessions as failures.

The product is a practical training planner, not a medical device, a generic running social network or a substitute for a qualified coach or clinician. It must not promise a finishing time or assume that a workout or pace proves medical safety.

## 2. Instructions to the coding agent

- Inspect the existing repository before making changes. Follow its conventions and reuse existing components, services and tooling.
- If starting from an empty repository, use Vue 3, TypeScript, Vite, Pinia and a lightweight persistence layer (IndexedDB or local storage for the MVP). Prefer a responsive PWA that works well on a phone and desktop. A backend, authentication and cloud sync are optional future upgrades, not MVP requirements.
- Use strict TypeScript, small composable components, pure functions for plan calculations, and a clear separation between training rules, UI, persistence and integrations.
- Use metric units, UK date formatting, Monday-start weeks, and Europe/London calendar dates. Store local calendar dates as YYYY-MM-DD and avoid UTC conversion errors for race and workout dates.
- Build a working MVP, not just mockups. Persist edits, completed workouts and historical plan versions across reloads.
- Implement real controls and meaningful empty/error states. Do not invent wearable data or imply a Garmin/WHOOP integration exists unless it has been implemented and authorised.
- Add tests for the planning and rescheduling engine before relying on it. Document setup, commands, architecture and known limitations in README.md.
- Keep medical information private and local by default. Do not send personal training or health data to an external AI service without explicit opt-in.
- Do not silently change the athlete's targets, actual completed workouts or upcoming commitments. Present proposed adjustments for confirmation, with a reason and a before/after preview.

## 3. Athlete context / initial profile

Race and training defaults below are editable seed values. They are historical running context, not permanent assumptions.

Body metrics (age, height, weight), clinician notes, injury history and symptoms are not stored in this repository. The athlete enters them on a first-run screen. They remain in on-device storage only.

| Field | Initial value |
|---|---|
| Race date | 2027-03-14 |
| Race distance | 42.195 km |
| Primary time goal | 03:29:59 |
| Secondary goal | 03:35:00 |
| Fallback goal | 03:40:00 or a healthy finish |
| Minimum running frequency | 2 runs/week |
| Preferred running frequency | 3 runs/week when feasible |
| Recent long-run history | Typically 9–12 km, approximately 50–65 min |
| 10K result, Newbury, 9 Aug 2026 | 44:59 GPS; official result not independently confirmed in this brief |
| 10K result, Greenham, 4 Oct 2026 | 44:30 official chip; 43:53 GPS 10K split before finish |
| Recent speed sessions | 5 × 1 km in 3:44/4:03/4:00/3:56/4:05 with 90 s recovery; 3 × 1.5 km at 3:50/4:04/4:03 per km with 2 min walking recovery |
| Other activity | Tennis coaching, padel, gym, hiking, occasional skiing |
| Devices | Garmin and WHOOP; manual entry/import first |

The athlete is relatively new to structured running and has improved quickly on two runs per week. Marathon-specific durability, sustained mileage and fuelling are less established than short-distance speed. Do not infer marathon readiness from interval pace alone. Downhill first repetitions have often been faster; road crossings also distort individual splits.

Clinician guidance, restrictions, injury notes and symptoms are entered in the app and stored only on the device. Do not mark an investigation as cleared unless the user confirms it in the app. Before prescribing strenuous work or increased endurance load, require confirmation of clinician guidance appropriate to that activity. If guidance is unknown, pending, restricted or not cleared, support planning and activity the user says is allowed; never encourage a maximal test or treat a heart-rate value as a safety guarantee.

Do not assume an injury note is still active or definitively diagnosed. Symptoms and current status must stay editable.

## 4. Weekly scheduling model

The user prefers this real-life routine:

| Day | Default commitment | Running rule |
|---|---|---|
| Monday | Tennis coaching | No scheduled run by default |
| Tuesday | Padel | Optional 5–7 km easy run, only if fresh |
| Wednesday | Available for running | Priority structured workout |
| Thursday | Tennis coaching | No scheduled run by default |
| Friday | Available / rest | Backup slot; avoid hard running immediately before Saturday long run |
| Saturday | Long run + gym | Priority endurance run; optional upper-body gym only if appropriate |
| Sunday | Run or rest | Backup/overflow slot or recovery; not an automatic fourth run |

### Scheduling requirements

- Let the user choose 2-run or 3-run mode per week; default to flexible 3-run mode.
- A two-run week retains Wednesday's structured run and the weekend long run (unless safety/recovery requires changes). An optional easy run is dropped first.
- Third run is genuinely easy, not an additional quality session. If Tuesday padel is hard, skip Tuesday's easy run or change Wednesday to easy / move it to a suitable slot.
- Permit moving workouts between days by date picker and, if convenient, drag and drop. Flag adjacent hard sessions and conflicts with padel, coaching, heavy lower-body training, travel, and long runs. Coaching load may vary; do not assume it is always easy.
- Allow Sunday as an alternative long-run day; consider Monday coaching and the following week's recovery when moving it.
- If a workout is missed, never automatically stack it with another workout or carry its distance forward. Keep a missed/skip record and recalculate prospective sessions.
- Support holidays and skiing as calendar blocks/cutback weeks. Do not invent exact holiday dates. Hiking or skiing can be logged as cross-training and fatigue, but do not count their kilometres as running mileage.
- Support an optional fourth run only as a future user-configured mode; never default to four runs or pressure the user to use it.

## 5. Seed training plan (editable baseline)

Plan start: week of 30 November 2026. Race: 14 March 2027. All distances in km, and structured-run distances include warm-up, recoveries and cooldown. This is a conditional baseline, not a mandatory prescription. Prior long-run completion has not been confirmed; start from actual recently tolerated distance if needed. Do not advance simply because the calendar advances. If the user has not established the required base or recovery, revise the goal and/or race plan rather than forcing mileage to fit the date.

| Week commencing | Optional Tuesday easy | Priority Wednesday | Weekend long run | 2-run / 3-run total |
|---|---:|---|---|---|
| 2026-11-30 | 5 | 7 steady | 14 easy | 21 / 26 |
| 2026-12-07 | 5 | 8 incl. 3 × 1.5 km threshold | 16 easy | 24 / 29 |
| 2026-12-14 | 6 | 9 incl. 5 km marathon pace | 18 easy | 27 / 33 |
| 2026-12-21 | 0–5 | 7 easy | 14 easy (cutback) | 21 / 21–26 |
| 2026-12-28 | 6 | 9 incl. 2 × 2 km threshold | 20 easy | 29 / 35 |
| 2027-01-04 | 6 | 10 incl. 6 km marathon pace | 22 easy | 32 / 38 |
| 2027-01-11 | 0–6 | 8 easy | 16 easy (cutback) | 24 / 24–30 |
| 2027-01-18 | 7 | 10 incl. 3 × 2 km marathon pace | 24 easy | 34 / 41 |
| 2027-01-25 | 7 | 10 incl. 2 × 2 km threshold | 26 easy | 36 / 43 |
| 2027-02-01 | 6 | 8 easy | 20 incl. up to 5 km MP if ready (cutback) | 28 / 34 |
| 2027-02-08 | 7 | 10 incl. 6 km marathon pace | 28 easy | 38 / 45 |
| 2027-02-15 | 6 | 8 easy | 28–30 easy, conditional peak | 36–38 / 42–44 |
| 2027-02-22 | 5 | 8 incl. 4 km marathon pace | 20 easy (taper) | 28 / 33 |
| 2027-03-01 | 5 | 6 incl. 3 km marathon pace | 12 easy (taper) | 18 / 23 |
| 2027-03-08 | 0 | 5 easy, optional relaxed strides | Sunday marathon 42.195 | 47.195 (includes race) |

The optional Tuesday distances are upper planning targets, not obligations. Allow shorter runs and 2-run weeks from the start. The baseline contains ambitious single-run progression given the athlete's historical volume; the adaptation engine must be allowed to hold or reduce distances, omit marathon-pace blocks, and downgrade a time goal. Avoid presenting 28–30 km or any other single checkpoint as mandatory or a guarantee of sub-3:30.

### Pace presets

| Type | Initial pace range | Effort guidance |
|---|---|---|
| Recovery | 5:35–6:00/km | Very relaxed, RPE 2–3/10 |
| Easy / long | 5:15–5:45/km | Conversational, RPE 3–4/10; slower is fine |
| Steady | 5:00–5:15/km | Controlled, RPE 4–5/10 |
| Marathon pace (MP) | 4:55–5:00/km | Controlled, goal-specific; not required early in the block |
| Threshold | 4:20–4:30/km | Hard but controlled, RPE about 7/10, subject to clearance |
| Faster intervals | 3:55–4:10/km | Faster structured work, not central to this block |

Use RPE and talk test alongside pace. Do not treat these as medical thresholds or insist on a pace in heat, hills, fatigue, or pain. The athlete sometimes naturally runs easy sessions closer to 5:05–5:15/km; show a warning only when actual effort suggests the session has become too hard. Do not automatically increase targets when a workout is completed faster.

## 6. Adaptation engine

Implement a deterministic, explainable rules engine first. No LLM is needed to generate the baseline or make simple adjustments. Prefer pure functions with test fixtures. Return proposals, not unreviewed writes.

### Inputs

- Scheduled and actual distance, duration, steps, intensity and date.
- Completion status: planned, completed, partial, skipped, rescheduled, cancelled.
- Athlete RPE (1–10), perceived effort, pain symptoms and recovery notes.
- Optional average/max HR, HR trend, sleep/recovery, resting HR and HRV. Never require a wearable to use the app.
- Other exercise duration, subjective intensity, travel and availability.
- Most recent tolerated long-run distance, recent running volume, consecutive training weeks and upcoming race date.
- Clinician exercise guidance status: unknown/pending, cleared with no reported restrictions, cleared with restrictions, or not cleared; free-text restrictions and date. Never infer clearance from lack of symptoms or wearable metrics.

### Rules (ordered by priority)

1. **Safety first.** If new chest pain, fainting/near-fainting, severe unusual breathlessness, sustained palpitations or exertional dizziness is reported, do not prescribe further exercise; show stop/medical assessment advice and urgent help guidance appropriate to the severity. If the user reports current serious symptoms, direct them to emergency services (999 in the UK). Do not use the app to diagnose. With pending cardiac investigation or unconfirmed restrictions, do not propose strenuous sessions or endurance progression beyond clinician guidance.
2. **Injury and recovery.** If pain is worsening, changes gait, persists at rest or is associated with swelling/focal bone tenderness, do not recommend pushing through. Suggest stopping aggravating activity and getting appropriate assessment. Mild or uncertain symptoms warrant a conservative hold or reduced/easy proposal, not automatic progression.
3. **Respect availability.** Remove the optional third run first when busy; allow the user to choose rest. Never double up missed workouts to catch up.
4. **Protect the long run, but not at all costs.** Increase only after the preceding distance and overall week were tolerated. Hold or shorten the next long run after excessive fatigue, missed long runs, illness or demanding cross-training. Review actual history, not merely last week's planned distance. Avoid rigid claims that a fixed percentage increase is universally safe.
5. **Manage intensity.** Default to at most one structured quality running session per week, and reduce that session if padel/tennis or lower-body gym has been unusually strenuous. Later marathon-pace blocks within long runs should replace some midweek intensity, not simply add more hard work.
6. **Respect taper.** No catch-up mileage, maximal fitness tests or late peak long runs in the final weeks. Adapt downwards if necessary, and preserve recovery.
7. **Goal review.** If endurance milestones are not tolerated, show that the time goal is uncertain and offer a more conservative pace/finish goal. Do not generate unsupported numerical success probabilities.

Example responses from the engine:

- Missed Tuesday easy run -> leave Wednesday and Saturday unchanged if recovery and safety permit; record skipped optional workout.
- Hard padel Tuesday + poor recovery Wednesday -> propose easy/shorter Wednesday or a suitable alternative day; do not schedule hard Friday plus long Saturday.
- Planned 18 km long run after only tolerating 14 km -> propose holding or modestly increasing from 14 km, not automatically running 18 km.
- Ski trip next week -> mark blocked days, use as a cutback, resume based on actual recovery and recent running rather than calendar targets.
- Tough but symptom-free long run, RPE 8/10 -> consider repeating or reducing distance and remove fast finish.
- Exertional dizziness reported -> pause automated hard/long prescriptions pending medical guidance; surface safety message.

Each proposal must include the reason, changed workouts, unchanged workouts, projected mileage and whether medical guidance/confirmation is needed. Log accepted changes with timestamp; allow undo for future sessions. Never edit actual data or erase skipped sessions.

## 7. Workout builder

The user wants to know exactly what to run and frequently programs sessions in Garmin Connect. Provide structured, ordered steps and a compact copyable prescription.

Supported step types: warm-up, easy, run/work, recovery, cool-down, strides, repeat group, race. Durations: distance, time, or lap button. Targets: pace range, RPE or none. Optional recovery method: walk, jog, rest. Optional notes for hills, road crossings and effort control.

Example for a marathon-specific quality day (when cleared):

- Warm-up: 1.5 km easy.
- Repeat twice: 2 km controlled threshold at 4:20–4:30/km; 2 min easy jog/walk between work reps only.
- Cooldown: easy running to the planned total distance, if appropriate.

Provide a preview showing work distance/time, recovery, total distance estimate, target splits, and Garmin Connect steps. If the recovery is time-based, label total distance as an estimate. Repeat semantics must distinguish recoveries between reps from recoveries after every rep. Generate sensible warm-up and cooldown; avoid 0.5 km warm-ups for hard intervals where practical.

MVP: manual Garmin workout instructions with a copy button. Do not imply a workout has been sent to the watch. Future: investigate standards-compatible workout export or supported Garmin API after verifying current requirements, permissions and device compatibility.

## 8. Fuel and hydration

Generate a practical, editable fuelling reminder for long runs, not a rigid medical prescription. Use planned duration and carb tolerance rather than distance alone. Initial progression from the existing plan:

| Long-run distance | Practice target |
|---|---|
| 14–16 km | Practise 1–2 gels as tolerated |
| 18–20 km | 30–40 g carbohydrate/hour |
| 22–24 km | 40–50 g/hour |
| 26–30 km | 50–70 g/hour if tolerated |
| Marathon | 60–75 g/hour if practised and tolerated |

- Allow the user to enter gel carb content, preferred products and water carrying capacity, plus aid-station availability and actual intake.
- Calculate approximate number of gels and suggested times from duration and carbohydrate goal. Show rounding and actual grams/hour, including other carbohydrate sources. Never force consumption or treat excess as better.
- Water: drink according to thirst and conditions; do not force fixed fluid amounts. Support handheld flask, belt, vest, refills and route loops. Remind user to test gels and drinks during training, not on race day.
- Capture GI tolerance, missed gels and practical hydration issues for future proposals.
- Familiar pre-race breakfast: plain bagels, banana, honey, electrolyte drink; adjust timing to the event and personal tolerance. No need to automate precise medical or nutrition advice.

## 9. Product screens and UX

### A. Dashboard / Today

- Race countdown, goal time/pace, current week, next session, completed/planned weekly distance and run count (e.g. 2/3 preferred; minimum 2/2).
- One-tap switch between 2-run and 3-run mode for the week, with preview of affected sessions.
- Upcoming commitments, proposed adjustment banner if relevant, and a simple action to log a run.
- Make the next workout and its exact steps the primary focus, not a wall of metrics.

### B. Training calendar

- Week view and full block view; dates, session type, priority, planned distance, completion and cross-training.
- Edit/move/skip a session, mark a holiday, set availability, and view the next several weeks.
- Display cutback, peak and taper weeks. Clearly distinguish planned vs actual mileage.
- Show warnings before accepting conflicting or excessive scheduling. Do not use red failure badges for skipped optional runs.

### C. Session detail / builder

- Ordered workout steps, pace ranges, RPE guidance, estimated duration, total distance, purpose, and fuelling if relevant.
- Copy workout in plain text for Garmin Connect; optional print-friendly view.
- Complete/log actual workout with summary and individual rep data, including recovery type and terrain notes.
- Record why a workout changed and user-reported symptoms/recovery.

### D. Progress / insights

- Planned vs actual running mileage by week, number of runs, and longest completed run.
- Long-run progression and recovery trend; mark cross-training separately.
- Pace vs average HR on comparable easy runs, with route/weather/RPE caveats. Never infer an abnormal rhythm, cardiac safety or true VO2 max from optical wearable HR.
- Quality session history with split-level data and context (downhill, road crossing, walking recovery).
- Race results: keep official chip time and GPS split separate. Track milestone completion without claiming a predicted result is guaranteed.
- Goal readiness: transparent qualitative status based on actual training consistency, recovery and long-run tolerance, not a fake precision score. Show which data is missing.

### E. Profile / settings

- Race details, targets, preferred run days, default weekly frequency, units, pace presets, injury notes, cross-training defaults, clinician guidance status and restrictions.
- Travel/holiday blocks and availability overrides.
- Data export/import, delete all local data, privacy controls. Export JSON for full backup and CSV for workout summaries.

Design direction: clean, practical, sports-oriented dashboard with compact cards, responsive tables and readable charts. Use accessible contrast, keyboard navigation and large mobile touch targets. Avoid horizontal scrolling on mobile. Keep optional and required workouts visually distinct. Do not make the user fill in numerous forms before logging a run.

## 10. Suggested data model

Keep identifiers stable and schema versioned. The exact database implementation can follow the existing repo.

```ts
type LocalDate = string; // YYYY-MM-DD in local calendar

type RunType = 'easy' | 'recovery' | 'steady' | 'threshold' | 'marathon-pace' | 'intervals' | 'long' | 'race';
type SessionStatus = 'planned' | 'completed' | 'partial' | 'skipped' | 'rescheduled' | 'cancelled';
type Priority = 'core' | 'optional';
type ExerciseGuidance = 'unknown' | 'pending' | 'cleared' | 'restricted' | 'not-cleared';

type PaceRange = { fastSecPerKm: number; slowSecPerKm: number };
type Duration = { kind: 'distance'; metres: number } | { kind: 'time'; seconds: number } | { kind: 'lap-button' };
type WorkoutStep = {
  id: string;
  kind: 'warm-up' | 'easy' | 'work' | 'recovery' | 'cool-down' | 'strides' | 'race';
  duration: Duration;
  pace?: PaceRange;
  rpe?: [number, number];
  recoveryMethod?: 'walk' | 'jog' | 'rest';
  notes?: string;
};
type RepeatGroup = { kind: 'repeat'; id: string; count: number; steps: WorkoutStep[]; omitFinalRecovery: boolean };

type PlannedSession = {
  id: string;
  date: LocalDate;
  originalDate: LocalDate;
  weekId: string;
  type: RunType;
  priority: Priority;
  status: SessionStatus;
  plannedMetres?: number;
  distanceIsEstimate: boolean;
  steps: (WorkoutStep | RepeatGroup)[];
  purpose: string;
  notes?: string;
  planVersion: number;
};

type RunLog = {
  id: string;
  sessionId?: string;
  date: LocalDate;
  actualMetres: number;
  elapsedSeconds: number;
  movingSeconds?: number;
  averageHR?: number;
  maxHR?: number;
  rpe?: number;
  feel?: 'strong' | 'normal' | 'tired' | 'struggling';
  pain?: { severity?: number; location: string; notes: string; worsening?: boolean; alteredGait?: boolean };
  symptoms?: string[];
  notes?: string;
  reps?: { metres: number; seconds: number; recoverySeconds?: number; notes?: string }[];
  fuel?: { carbGrams?: number; fluidMl?: number; tolerance?: string };
};
```

Also model AthleteProfile, Race, WeekPlan, Commitment, AvailabilityOverride, PlanChange and RecoveryCheckIn. Treat missing metrics as unknown, not zero. Store time in seconds, distance in metres and pace in seconds/km; derive formatted values. Use official chip time separately from GPS-estimated splits. Never overwrite imported/actual records when regenerating plans.

## 11. MVP implementation order

1. Scaffold app and persistence, seed the profile and 15-week plan, implement race and pace calculations.
2. Dashboard, weekly schedule, two/three-run switch, session detail and workout builder.
3. Manual run logging, completion history, editing/rescheduling and commitments.
4. Deterministic adjustment engine, medical/recovery guardrails, confirmation and change history.
5. Progress charts, fuelling calculator, backup/export/import, mobile polish and tests.

Future enhancements (not required for initial release): calendar integration (ICS export first), Garmin/WHOOP import via official supported interfaces with permission, GPX/FIT parsing where suitable, cloud sync/authentication, optional AI-generated explanations grounded in logged data. Do not require a paid API or an external service to use the basic planner.

## 12. Acceptance tests / definition of done

- The seeded plan has 15 Monday-start weeks, 2026-11-30 through 2027-03-08, and the marathon appears exactly once on Sunday 2027-03-14.
- The goal pace calculator derives approximately 4:59/km from 03:29:59 and 42.195 km; calculations use the full distance rather than 42 km.
- Switching a week from three to two runs removes/skips only the optional workout by default and updates the total; completed logs are untouched.
- Moving a run keeps its ID and history, checks adjacent sessions/commitments and updates weekly summaries correctly across week boundaries.
- Skipping a long run does not add kilometres to the next run; the proposed plan uses actual tolerated history and explains any hold/reduction.
- Time-based recoveries produce estimated totals; step and repeat arithmetic is correct, including an omitted final recovery.
- Unknown/pending exercise guidance blocks strenuous recommendations and unsupported progression, while allowing a user to record actual activity and plan within confirmed restrictions.
- Reported exertional dizziness or other red-flag symptoms blocks automatic workout progression and displays appropriate safety guidance.
- An unusually hard padel day or poor recovery can produce a reduced/easy Wednesday proposal, never a hard Friday automatically stacked before a Saturday long run.
- Ski/travel blocks and taper weeks do not cause automatic catch-up workouts.
- The app distinguishes chip results from GPS splits, running distance from hiking distance, and planned from actual totals.
- Fuel estimates use actual gel carb content and duration; zero/empty/invalid inputs do not produce NaN or infinite values.
- Reloading preserves plan edits, logs, settings and change history; export/import round-trip works with schema validation.
- All primary workflows function on a narrow phone viewport and a desktop; no broken controls or mock integrations.

## 13. Coaching interaction style

Keep recommendations direct, specific and concise. Explain what a session is for and why it changes. The athlete prefers a realistic programme that fits around existing commitments rather than generic mileage targets, and often runs faster than prescribed on rolling terrain. Challenge unnecessary intensity, but do not patronise or assume the athlete is unfit. Acknowledge uncertainty, avoid invented physiological conclusions and use actual completed workouts as the evidence for adapting the plan.

The core principle: **two priority runs, an optional third easy run, progressive endurance, consistent fuelling practice, and enough flexibility to arrive healthy rather than simply complete every box on a calendar.**
