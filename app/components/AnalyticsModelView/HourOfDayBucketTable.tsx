import React, { memo, useMemo } from "react";
import type { BucketRow } from "@kalshi/cli-trade-analysis";
import { filterUnknownBucketRows } from "./utils";
import { RankableBucketTable } from "./RankableBucketTable";

export const HourOfDayBucketTable = memo(function HourOfDayBucketTable({
  rows,
}: {
  rows: BucketRow[];
}) {
  const withoutUnknown = useMemo(
    () => filterUnknownBucketRows(rows),
    [rows],
  );
  return (
    <RankableBucketTable
      title="By entry hour of day"
      rows={withoutUnknown}
      orderChipLabel="Hour"
    />
  );
});
