import React, { type ReactNode } from "react";

/** Web: native bottom-sheet is unavailable; passthrough only. */
export function AppBottomSheetProvider({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
