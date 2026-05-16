import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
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
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { theme } from "../utils/theme";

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

const SLIDE_FROM = -96;
const ENTER_MS = 320;
const ENTER_OPACITY_MS = 240;

function AnimatedToastBanner({
  toast,
  maxWidth,
}: {
  toast: NonNullable<ToastState>;
  maxWidth: number;
}) {
  const translateY = useSharedValue(SLIDE_FROM);
  const opacity = useSharedValue(0);

  useEffect(() => {
    translateY.value = SLIDE_FROM;
    opacity.value = 0;
    translateY.value = withTiming(0, {
      duration: ENTER_MS,
      easing: Easing.out(Easing.cubic),
    });
    opacity.value = withTiming(1, {
      duration: ENTER_OPACITY_MS,
      easing: Easing.out(Easing.quad),
    });
  }, []);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
    opacity: opacity.value,
  }));

  return (
    <Animated.View
      style={[
        styles.toast,
        toast.type === "error" ? styles.toastError : styles.toastSuccess,
        { maxWidth },
        animatedStyle,
      ]}
    >
      <Text style={styles.toastText}>{toast.message}</Text>
    </Animated.View>
  );
}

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

  const topPad = Math.max(insets.top, Platform.OS === "web" ? 16 : 12) + 8;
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
            { paddingTop: topPad },
          ]}
        >
          <AnimatedToastBanner
            key={toast.id}
            toast={toast}
            maxWidth={maxToastWidth}
          />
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
    justifyContent: "flex-start",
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
        shadowColor: theme.shadow,
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.25,
        shadowRadius: 6,
      },
      android: { elevation: 4 },
      web: {
        boxShadow: theme.toastWebShadow,
      },
    }),
  },
  toastSuccess: {
    backgroundColor: theme.toastSuccessBg,
    borderColor: theme.toastSuccessBorder,
  },
  toastError: {
    backgroundColor: theme.toastErrorBg,
    borderColor: theme.toastErrorBorder,
  },
  toastText: {
    color: theme.textOnElevated,
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "monospace",
  },
});
