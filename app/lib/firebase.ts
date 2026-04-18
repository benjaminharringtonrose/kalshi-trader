import { initializeApp, getApps } from "firebase/app";
import { getFirestore } from "firebase/firestore";
import { getFunctions } from "firebase/functions";

export const firebaseConfig = {
  apiKey: "AIzaSyDGIcqX8BfpKBq8cbgmfVnOsJ839BDV1pY",
  authDomain: "kalshi-trader-1476b.firebaseapp.com",
  projectId: "kalshi-trader-1476b",
  storageBucket: "kalshi-trader-1476b.firebasestorage.app",
  messagingSenderId: "314536641542",
  appId: "1:314536641542:web:e902710c84aa44e57a6f87",
};

const app =
  getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0]!;

export const firestore = getFirestore(app);
/** Must match the region where `commandHandler` is deployed (v2 defaults to us-central1). */
export const functions = getFunctions(app, "us-central1");
