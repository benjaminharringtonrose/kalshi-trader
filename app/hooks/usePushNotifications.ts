/**
 * Registers Expo push token in Firestore for trade-taken alerts.
 * @see docs/PUSH_NOTIFICATIONS.md
 */
import { useEffect, useRef } from "react";
import { Platform } from "react-native";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { doc, setDoc } from "firebase/firestore";
import { firestore } from "../utils/firebase";
import { getOrCreatePushDeviceId } from "../utils/pushDeviceId";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

async function registerPushToken(): Promise<void> {
  if (Platform.OS === "web") return;
  if (!Device.isDevice) return;

  const { status: existing } = await Notifications.getPermissionsAsync();
  let finalStatus = existing;
  if (existing !== "granted") {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }
  if (finalStatus !== "granted") return;

  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ??
    Constants.easConfig?.projectId;
  if (!projectId) {
    console.warn("[push] Missing extra.eas.projectId — cannot register for push");
    return;
  }

  const tokenResult = await Notifications.getExpoPushTokenAsync({ projectId });
  const expoPushToken = tokenResult.data;
  const deviceId = await getOrCreatePushDeviceId();

  await setDoc(
    doc(firestore, "bot", "pushDevices", "devices", deviceId),
    {
      expoPushToken,
      platform: Platform.OS,
      updatedAt: new Date().toISOString(),
      enabled: true,
    },
    { merge: true },
  );
}

/** Registers this device for trade-taken push (Firestore `bot/pushDevices/devices`). */
export function usePushNotifications(): void {
  const registeredRef = useRef(false);

  useEffect(() => {
    if (registeredRef.current) return;
    registeredRef.current = true;
    void registerPushToken().catch((err) => {
      console.warn("[push] registration failed", err);
    });
  }, []);
}
