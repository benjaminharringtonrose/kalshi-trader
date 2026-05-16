import type { Alert } from "../../utils/types";
import { theme } from "../../utils/theme";

export const ALERT_DISPLAY_LIMIT = 50;

export const SEVERITY_COLOR: Record<Alert["severity"], string> = {
  info: theme.info,
  warning: theme.warningBright,
  error: theme.errorSoft,
  success: theme.successMuted,
};

export const ALERT_SEVERITY_LABEL: Record<Alert["severity"], string> = {
  info: "INFO",
  warning: "WARN",
  error: "ERROR",
  success: "OK",
};
