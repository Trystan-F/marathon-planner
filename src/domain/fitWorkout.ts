import { RUN_LABEL } from './labels';
import { paceSecondsToMetresPerSecond } from './garminWorkout';
import type { PlannedSession, WorkoutBlock, WorkoutStep } from './types';

/**
 * Minimal FIT workout file. Step layout follows the FIT profile:
 * time is milliseconds, distance is centimetres, custom speed is millimetres
 * per second. A repeat step uses duration type repeat-until-steps-complete,
 * duration value = first child index, target value = iteration count.
 * This encoder is a fallback for Garmin Connect import and was not checked
 * against a watch.
 */

const CRC_TABLE = [
  0x0000, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401,
  0xa001, 0x6c00, 0x7800, 0xb401, 0x5000, 0x9c01, 0x8801, 0x4400,
] as const;

const GARMIN_EPOCH_OFFSET = 631065600;
const FILE_WORKOUT = 6;
const SPORT_RUNNING = 1;

const DURATION_TIME = 0;
const DURATION_DISTANCE = 1;
const DURATION_OPEN = 5;
const DURATION_REPEAT = 6;

const TARGET_SPEED = 0;
const TARGET_OPEN = 2;

const INTENSITY_ACTIVE = 0;
const INTENSITY_WARMUP = 2;
const INTENSITY_COOLDOWN = 3;
const INTENSITY_RECOVERY = 4;
const INTENSITY_INTERVAL = 5;

export function fitCrc(bytes: Uint8Array, start = 0, end = bytes.length, seed = 0): number {
  let crc = seed & 0xffff;
  for (let index = start; index < end; index += 1) {
    const byte = bytes[index] ?? 0;
    let tmp = CRC_TABLE[crc & 0xf] ?? 0;
    crc = (crc >> 4) & 0x0fff;
    crc = crc ^ tmp ^ (CRC_TABLE[byte & 0xf] ?? 0);
    tmp = CRC_TABLE[crc & 0xf] ?? 0;
    crc = (crc >> 4) & 0x0fff;
    crc = crc ^ tmp ^ (CRC_TABLE[(byte >> 4) & 0xf] ?? 0);
  }
  return crc & 0xffff;
}

type FitStep = {
  messageIndex: number;
  durationType: number;
  durationValue: number;
  targetType: number;
  targetValue: number;
  speedLow: number;
  speedHigh: number;
  intensity: number;
};

function intensityFor(kind: WorkoutStep['kind']): number {
  if (kind === 'warm-up') return INTENSITY_WARMUP;
  if (kind === 'cool-down') return INTENSITY_COOLDOWN;
  if (kind === 'recovery') return INTENSITY_RECOVERY;
  if (kind === 'work' || kind === 'strides' || kind === 'race') return INTENSITY_INTERVAL;
  return INTENSITY_ACTIVE;
}

function encodeStep(step: WorkoutStep, messageIndex: number): FitStep {
  let durationType = DURATION_OPEN;
  let durationValue = 0;
  if (step.duration.kind === 'time') {
    durationType = DURATION_TIME;
    durationValue = Math.round(step.duration.seconds * 1000);
  } else if (step.duration.kind === 'distance') {
    durationType = DURATION_DISTANCE;
    durationValue = Math.round(step.duration.metres * 100);
  }
  let targetType = TARGET_OPEN;
  let speedLow = 0;
  let speedHigh = 0;
  if (step.pace && step.pace.fastSecPerKm > 0 && step.pace.slowSecPerKm > 0) {
    targetType = TARGET_SPEED;
    const slow = paceSecondsToMetresPerSecond(step.pace.slowSecPerKm) * 1000;
    const fast = paceSecondsToMetresPerSecond(step.pace.fastSecPerKm) * 1000;
    speedLow = Math.round(Math.min(slow, fast));
    speedHigh = Math.round(Math.max(slow, fast));
  }
  return {
    messageIndex,
    durationType,
    durationValue,
    targetType,
    targetValue: 0,
    speedLow,
    speedHigh,
    intensity: intensityFor(step.kind),
  };
}

export function sessionToFitSteps(session: PlannedSession): FitStep[] {
  const steps: FitStep[] = [];
  const pushLeaf = (step: WorkoutStep): number => {
    const index = steps.length;
    steps.push(encodeStep(step, index));
    return index;
  };
  const walk = (block: WorkoutBlock): void => {
    if (block.kind !== 'repeat') {
      pushLeaf(block);
      return;
    }
    const first = steps.length;
    for (const step of block.steps) pushLeaf(step);
    steps.push({
      messageIndex: steps.length,
      durationType: DURATION_REPEAT,
      durationValue: first,
      targetType: TARGET_OPEN,
      targetValue: block.count,
      speedLow: 0,
      speedHigh: 0,
      intensity: INTENSITY_ACTIVE,
    });
  };
  for (const block of session.steps) walk(block);
  return steps;
}

function pushU16(out: number[], value: number): void {
  out.push(value & 0xff, (value >> 8) & 0xff);
}

function pushU32(out: number[], value: number): void {
  out.push(value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff, (value >> 24) & 0xff);
}

function stringField(text: string, size: number): number[] {
  const bytes = Array.from(new TextEncoder().encode(text)).slice(0, size - 1);
  while (bytes.length < size) bytes.push(0);
  return bytes;
}

function definition(local: number, global: number, fields: [number, number, number][]): number[] {
  const bytes = [0x40 | local, 0x00, 0x00, global & 0xff, (global >> 8) & 0xff, fields.length];
  for (const [field, size, base] of fields) bytes.push(field, size, base);
  return bytes;
}

export function sessionToFitFile(session: PlannedSession, createdAt = new Date('2026-12-01T00:00:00Z')): Uint8Array {
  const steps = sessionToFitSteps(session);
  const name = `${session.date} ${RUN_LABEL[session.type]}`.slice(0, 31);
  const created = Math.max(0, Math.floor(createdAt.getTime() / 1000) - GARMIN_EPOCH_OFFSET);
  const records: number[] = [];

  records.push(
    ...definition(0, 0, [
      [0, 1, 0x00],
      [1, 2, 0x84],
      [4, 4, 0x86],
    ]),
  );
  records.push(0x00, FILE_WORKOUT);
  pushU16(records, 1);
  pushU32(records, created);

  records.push(
    ...definition(1, 26, [
      [4, 1, 0x00],
      [6, 2, 0x84],
      [8, 32, 0x07],
    ]),
  );
  records.push(0x01, SPORT_RUNNING);
  pushU16(records, steps.length);
  records.push(...stringField(name, 32));

  records.push(
    ...definition(2, 27, [
      [254, 2, 0x84],
      [1, 1, 0x00],
      [2, 4, 0x86],
      [3, 1, 0x00],
      [4, 4, 0x86],
      [5, 4, 0x86],
      [6, 4, 0x86],
      [7, 1, 0x00],
    ]),
  );
  for (const step of steps) {
    records.push(0x02);
    pushU16(records, step.messageIndex);
    records.push(step.durationType);
    pushU32(records, step.durationValue);
    records.push(step.targetType);
    pushU32(records, step.targetValue);
    pushU32(records, step.speedLow);
    pushU32(records, step.speedHigh);
    records.push(step.intensity);
  }

  const body = Uint8Array.from(records);
  const header = new Uint8Array(14);
  header[0] = 14;
  header[1] = 0x20;
  header[2] = 0x54;
  header[3] = 0x08;
  header[4] = body.length & 0xff;
  header[5] = (body.length >> 8) & 0xff;
  header[6] = (body.length >> 16) & 0xff;
  header[7] = (body.length >> 24) & 0xff;
  header.set(new TextEncoder().encode('.FIT'), 8);
  const headerCrc = fitCrc(header, 0, 12);
  header[12] = headerCrc & 0xff;
  header[13] = (headerCrc >> 8) & 0xff;

  const file = new Uint8Array(header.length + body.length + 2);
  file.set(header, 0);
  file.set(body, header.length);
  const fileCrc = fitCrc(file, 0, file.length - 2);
  file[file.length - 2] = fileCrc & 0xff;
  file[file.length - 1] = (fileCrc >> 8) & 0xff;
  return file;
}

export function fitFileName(session: PlannedSession): string {
  return `${session.date}-${session.type}.fit`;
}
