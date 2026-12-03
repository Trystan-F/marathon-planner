import type { StoredActivity } from './activity';
import { csvObjects, parseDurationSeconds, parseNumber, parsePaceSecPerKm, pick } from './csv';
import { toLondonDate } from './time';

const RUN = /run|trail|treadmill|track/i;

export function parseGarminActivitiesCsv(text: string, idFor: (key: string) => string = (key) => key): StoredActivity[] {
  return csvObjects(text).flatMap((row) => {
    const sport = pick(row, ['Activity Type', 'Activity type', 'Type']);
    const date = toLondonDate(pick(row, ['Date', 'Start time', 'Activity date']));
    if (!sport || !date) return [];
    const distanceHeader = Object.keys(row).find((key) => key.startsWith('distance')) ?? '';
    const distanceRaw = pick(row, ['Distance', 'Distance km', 'Distance mi']);
    const distanceMetres = distanceToMetres(distanceRaw, distanceHeader);
    const moving = pick(row, ['Moving Time', 'Time', 'Elapsed Time', 'Duration']);
    const durationSeconds = moving ? parseDurationSeconds(moving, moving.includes(':') ? 'clock' : 'clock') : undefined;
    const pace = parsePaceSecPerKm(pick(row, ['Avg Pace', 'Average Pace', 'Pace']));
    const title = pick(row, ['Title', 'Activity Name', 'Name']) || sport;
    const roundedDistance = distanceMetres == null ? 0 : Math.round(distanceMetres);
    const roundedDuration = durationSeconds == null ? 0 : Math.round(durationSeconds);
    const dedupeKey = `garmin-csv:${date}:${sport.toLowerCase()}:${roundedDistance}:${roundedDuration}`;
    const activity: StoredActivity = {
      id: idFor(dedupeKey),
      dedupeKey,
      source: 'garmin',
      kind: RUN.test(sport) ? 'run' : 'other',
      date,
      name: title,
      sport,
    };
    if (distanceMetres != null) activity.distanceMetres = Math.round(distanceMetres);
    if (durationSeconds != null) activity.durationSeconds = Math.round(durationSeconds);
    const avgHr = parseNumber(pick(row, ['Avg HR', 'Average HR', 'Average Heart Rate']));
    const maxHr = parseNumber(pick(row, ['Max HR', 'Max Heart Rate']));
    const cadence = parseNumber(pick(row, ['Avg Run Cadence', 'Avg Cadence', 'Average Run Cadence', 'Average Cadence']));
    const elevation = parseNumber(pick(row, ['Elev Gain', 'Elevation Gain', 'Total Ascent', 'Ascent']));
    const effect = parseNumber(pick(row, ['Aerobic TE', 'Training Effect', 'Aerobic Training Effect']));
    const load = parseNumber(pick(row, ['Training Load', 'Training Stress Score']));
    const computedPace =
      pace ??
      (activity.distanceMetres && activity.durationSeconds && activity.distanceMetres > 0
        ? Math.round(activity.durationSeconds / (activity.distanceMetres / 1000))
        : undefined);
    if (avgHr != null) activity.averageHr = Math.round(avgHr);
    if (maxHr != null) activity.maxHr = Math.round(maxHr);
    if (computedPace != null && computedPace > 0) activity.avgPaceSecPerKm = computedPace;
    if (cadence != null) activity.cadenceSpm = Math.round(cadence);
    if (elevation != null) activity.elevationGainMetres = Math.round(elevation);
    if (effect != null) activity.trainingEffect = effect;
    if (load != null) activity.trainingLoad = load;
    return [activity];
  });
}

function distanceToMetres(raw: string, header: string): number | undefined {
  const value = parseNumber(raw);
  if (value == null || value < 0) return undefined;
  if (header.includes('mi')) return value * 1609.344;
  if (header.includes('km')) return value * 1000;
  if (value >= 500) return value;
  return value * 1000;
}
