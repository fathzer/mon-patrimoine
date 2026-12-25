/// <reference types="bun-types" />
import { describe, it, expect } from "bun:test";
import { HistoryChartView } from "./HistoryChartView.js";

const point = (date: string, gross: number) => ({ date, gross, net: gross });

describe("HistoryChartView period slicing", () => {
  const sliceYtd = (points: ReturnType<typeof point>[]) => {
    const view = new HistoryChartView();
    view._fullPoints = points;
    view._period = 'YTD';
    return view._sliceForPeriod(points);
  };

  it("starts from a record dated exactly on the period start", () => {
    const points = [point("2025-06-01", 100), point("2026-01-01", 80), point("2026-09-01", 90)];
    expect(sliceYtd(points)).toEqual([point("2026-01-01", 80), point("2026-09-01", 90)]);
  });

  it("carries the previous state to the period start when nothing is recorded there", () => {
    const points = [point("2025-06-01", 100), point("2026-09-01", 90)];
    expect(sliceYtd(points)).toEqual([point("2026-01-01", 100), point("2026-09-01", 90)]);
  });
});
