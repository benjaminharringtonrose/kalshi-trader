export interface Alert {
  id: string;
  severity: "info" | "warning" | "error" | "success" | "critical";
  message: string;
  timestamp: string;
}
