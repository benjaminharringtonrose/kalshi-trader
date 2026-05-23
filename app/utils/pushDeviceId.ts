import AsyncStorage from "@react-native-async-storage/async-storage";

const STORAGE_KEY = "@kalshi-trader/push-device-id";

/** Stable id for `bot/pushDevices/devices/{deviceId}` (not the Expo push token). */
export async function getOrCreatePushDeviceId(): Promise<string> {
  const existing = await AsyncStorage.getItem(STORAGE_KEY);
  if (existing) return existing;
  const id =
    typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID()
      : `dev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  await AsyncStorage.setItem(STORAGE_KEY, id);
  return id;
}
