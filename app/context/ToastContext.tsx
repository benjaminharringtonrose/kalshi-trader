import React, {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
} from "react";
import {
  View,
  Text,
  StyleSheet,
  Platform,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export type ToastType = "success" | "error";

export type ShowToastOptions = {
  message: string;
  type: ToastType;
  /** @default 4500 */
  durationMs?: number;
};

const DEFAULT_DURATION_MS = 4500;

type ToastState = {
  id: number;
  message: string;
  type: ToastType;
} | null;

type ToastContextValue = {
  showToast: (opts: ShowToastOptions) => void;
};

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<ToastState>(null);
  const idRef = useRef(0);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const insets = useSafeAreaInsets();
  const { width: windowW } = useWindowDimensions();

  const showToast = useCallback((opts: ShowToastOptions) => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    const id = ++idRef.current;
    setToast({ id, message: opts.message, type: opts.type });
    const ms = opts.durationMs ?? DEFAULT_DURATION_MS;
    timeoutRef.current = setTimeout(() => {
      setToast((t) => (t?.id === id ? null : t));
      timeoutRef.current = null;
    }, ms);
  }, []);

  const bottomPad = Math.max(insets.bottom, 12) + (Platform.OS === "web" ? 8 : 0);
  const maxToastWidth = Math.min(420, windowW - 24);

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      {toast ? (
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            styles.overlay,
            { paddingBottom: bottomPad },
          ]}
        >
          <View
            style={[
              styles.toast,
              toast.type === "error" ? styles.toastError : styles.toastSuccess,
              { maxWidth: maxToastWidth },
            ]}
          >
            <Text style={styles.toastText}>{toast.message}</Text>
          </View>
        </View>
      ) : null}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used within ToastProvider");
  }
  return ctx;
}

const styles = StyleSheet.create({
  overlay: {
    justifyContent: "flex-end",
    alignItems: "center",
    zIndex: 9999,
  },
  toast: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1,
    ...Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.25,
        shadowRadius: 6,
      },
      android: { elevation: 4 },
      web: {
        boxShadow: "0 4px 12px rgba(0,0,0,0.35)",
      },
    }),
  },
  toastSuccess: {
    backgroundColor: "#064e3b",
    borderColor: "#10b981",
  },
  toastError: {
    backgroundColor: "#450a0a",
    borderColor: "#ef4444",
  },
  toastText: {
    color: "#f1f5f9",
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "monospace",
  },
});
