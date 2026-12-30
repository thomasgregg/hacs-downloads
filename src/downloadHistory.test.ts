import { describe, expect, it } from 'vitest';
import { buildGrowthSeries, calculateMetricGrowth, formatSnapshotInterval } from './App';

const snapshot = (capturedAt: string, total: number) => ({
  capturedAt,
  projects: { example: { total, releases: {}, assets: { card: total - 1, integration: 1 } } },
});
const history = (...snapshots: ReturnType<typeof snapshot>[]) => ({ schemaVersion: 1 as const, snapshots });
const downloads = (project: { total: number }) => project.total;
const before = snapshot('2026-12-13T19:11:38.022Z', 25);
const previous = snapshot('2026-12-14T21:03:24.535Z', 29);
const delayed = snapshot('2026-12-16T00:28:21.802Z', 32);
const latest = snapshot('2026-12-16T15:27:16.976Z', 32);

describe('irregular download history', () => {
  it('retains the two distinct same-day intervals and their real net changes', () => {
    const data = history(before, previous, delayed, latest);
    const series = buildGrowthSeries(data, 'example', 'daily', downloads, p => p.assets);
    expect(series.map(p => p.value)).toEqual([4, 3, 0]);
    expect(series[1].assets).toEqual({ card: 3, integration: 0 });
    expect(series.at(-1)).toMatchObject({ isLatest: true, baselineAt: delayed.capturedAt });
    expect(calculateMetricGrowth(data, 'example', downloads)).toMatchObject({
      day: { absolute: 0 }, dayHours: 15,
    });
  });

  it('keeps older bars when the newest interval exceeds 42 hours', () => {
    const data = history(before, previous, latest);
    const series = buildGrowthSeries(data, 'example', 'daily', downloads);
    expect(series).toHaveLength(1);
    expect(series[0]).toMatchObject({ value: 4, isLatest: false });
    expect(calculateMetricGrowth(data, 'example', downloads).day).toBeNull();
  });

  it('resumes after a gap without spanning it or comparing disconnected intervals', () => {
    const data = history(before, previous, latest, snapshot('2026-12-17T15:00:00Z', 35));
    const series = buildGrowthSeries(data, 'example', 'daily', downloads);
    expect(series.map(p => p.value)).toEqual([4, 3]);
    expect(series[1].isLatest).toBe(true);
    expect(series[1].baselineAt).not.toBe(series[0].capturedAt);
  });

  it('uses the nearest daily baseline even when a manual refresh is more recent', () => {
    const data = history(snapshot('2026-12-15T15:25:00Z', 30), delayed, latest);
    expect(buildGrowthSeries(data, 'example', 'daily', downloads).at(-1)?.value).toBe(2);
    expect(calculateMetricGrowth(data, 'example', downloads).day?.absolute).toBe(2);
  });

  it('keeps the last valid week when the newest week has no baseline', () => {
    const data = history(snapshot('2026-12-07T21:00:00Z', 20), previous, latest);
    expect(buildGrowthSeries(data, 'example', 'weekly', downloads)).toMatchObject([
      { value: 9, isLatest: false },
    ]);
    expect(calculateMetricGrowth(data, 'example', downloads).week).toBeNull();
  });
});

describe('daily comparison labels', () => {
  it.each([
    ['2026-12-01T22:59:59.999Z', 23],
    ['2026-12-01T23:00:00.000Z', 24],
    ['2026-12-01T23:25:00.000Z', 24],
    ['2026-12-02T00:00:00.000Z', 24],
    ['2026-12-02T01:00:00.000Z', 24],
    ['2026-12-02T01:00:00.001Z', 25],
  ])('labels the interval ending at %s without changing the delta', (end, hours) => {
    const start = '2026-12-01T00:00:00.000Z';
    const data = history(snapshot(start, 10), snapshot(end, 14));
    expect(calculateMetricGrowth(data, 'example', downloads)).toMatchObject({
      dayHours: hours, dayBaselineAt: start, capturedAt: end, day: { absolute: 4, percentage: 40 },
    });
  });

  it('keeps the measured interval and both timestamps in the tooltip', () => {
    const start = '2026-12-28T13:18:04.997Z';
    const end = '2026-12-29T12:42:55.097Z';
    expect(formatSnapshotInterval(start, end)).toBe('23h 24m 50s · 2026-12-28 13:18:04 – 2026-12-29 12:42:55 UTC');
  });
});
