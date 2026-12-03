import type { ActivitySourceAdapter, ImportFile, ImportResult, StoredActivity } from './activity';
import { parseGarminActivitiesCsv } from './garminCsv';
import { parseGarminFit } from './garminFit';
import { mergeActivities } from './merge';
import { detectWhoopKind, parseWhoopCsv } from './whoopCsv';

export const garminFileAdapter: ActivitySourceAdapter = {
  id: 'garmin-file',
  label: 'Garmin file import',
  async readFiles(files) {
    return readImportFiles(files);
  },
};

export const whoopFileAdapter: ActivitySourceAdapter = {
  id: 'whoop-file',
  label: 'WHOOP file import',
  async readFiles(files) {
    return readImportFiles(files);
  },
};

/** Reserved. The app does not call this. A worker sync would implement `pull`. */
export const garminLiveAdapter: ActivitySourceAdapter = {
  id: 'garmin-live',
  label: 'Garmin Connect live',
  async pull() {
    return { activities: [], warnings: ['Live Garmin sync is not built. Import a CSV or FIT file.'] };
  },
};

export const whoopLiveAdapter: ActivitySourceAdapter = {
  id: 'whoop-live',
  label: 'WHOOP live',
  async pull() {
    return { activities: [], warnings: ['Live WHOOP sync is not built. Import the CSV export.'] };
  },
};

export const stravaLiveAdapter: ActivitySourceAdapter = {
  id: 'strava-live',
  label: 'Strava live',
  async pull() {
    return { activities: [], warnings: ['Live Strava sync is not built.'] };
  },
};

export const sourceAdapters: readonly ActivitySourceAdapter[] = [
  garminFileAdapter,
  whoopFileAdapter,
  garminLiveAdapter,
  whoopLiveAdapter,
  stravaLiveAdapter,
];

export async function readImportFiles(files: readonly ImportFile[], idFor?: (key: string) => string): Promise<ImportResult> {
  const activities: StoredActivity[] = [];
  const warnings: string[] = [];
  for (const file of files) {
    const name = file.name || 'file';
    try {
      if (/\.fit$/i.test(name)) {
        if (!file.bytes) {
          warnings.push(`${name} had no FIT bytes.`);
          continue;
        }
        const parsed = await parseGarminFit(file.bytes, name, idFor);
        if (parsed.length === 0) warnings.push(`${name} had no session.`);
        activities.push(...parsed);
        continue;
      }
      if (/\.zip$/i.test(name)) {
        warnings.push(`${name} is a zip. Unzip it and import the .fit or .csv files inside.`);
        continue;
      }
      const text = file.text ?? '';
      if (!text.trim()) {
        warnings.push(`${name} was empty.`);
        continue;
      }
      if (looksLikeGarmin(text)) {
        const parsed = parseGarminActivitiesCsv(text, idFor);
        if (parsed.length === 0) warnings.push(`${name} had no activity rows.`);
        activities.push(...parsed);
        continue;
      }
      if (detectWhoopKind(text) !== 'unknown') {
        const parsed = parseWhoopCsv(text, idFor);
        if (parsed.length === 0) warnings.push(`${name} had no WHOOP rows.`);
        activities.push(...parsed);
        continue;
      }
      warnings.push(`${name} was not a Garmin activities CSV, a FIT file, or a WHOOP export.`);
    } catch {
      warnings.push(`${name} could not be read.`);
    }
  }
  return { activities: mergeActivities([], activities).activities, warnings };
}

function looksLikeGarmin(text: string): boolean {
  const header = text.split(/\r?\n/, 1)[0]?.toLowerCase() ?? '';
  return header.includes('activity type') || (header.includes('distance') && header.includes('avg'));
}
