/**
 * React Native bridge for device pairing (channel authentication).
 * Used by IntegrationsScreen and SecurityScreen.
 */
import { NativeModules } from "react-native";

const { BaymaxDevicePairing } = NativeModules;

export type PairedDevice = {
  channelId: string;
  senderId: string;
  senderName: string;
  pairedAt: number;
};

export async function getPairingCode(): Promise<string> {
  if (!BaymaxDevicePairing) return "------";
  return BaymaxDevicePairing.getPairingCode();
}

export async function generateNewPairingCode(): Promise<string> {
  if (!BaymaxDevicePairing) return "------";
  return BaymaxDevicePairing.generateNewPairingCode();
}

export async function isPairingEnabled(): Promise<boolean> {
  if (!BaymaxDevicePairing) return false;
  return BaymaxDevicePairing.isPairingEnabled();
}

export async function setPairingEnabled(enabled: boolean): Promise<void> {
  if (!BaymaxDevicePairing) return;
  await BaymaxDevicePairing.setPairingEnabled(enabled);
}

export async function getPairedDevices(): Promise<PairedDevice[]> {
  if (!BaymaxDevicePairing) return [];
  return BaymaxDevicePairing.getPairedDevices();
}

export async function revokePairing(channelId: string, senderId: string): Promise<void> {
  if (!BaymaxDevicePairing) return;
  await BaymaxDevicePairing.revokePairing(channelId, senderId);
}

export type PairResult = {
  status: "success" | "wrong_code" | "locked_out" | "no_code" | "disabled";
  token?: string;
  attemptsRemaining?: number;
  remainingSeconds?: number;
};

export async function tryPair(
  code: string,
  channelId: string,
  senderId: string,
  senderName: string,
): Promise<PairResult> {
  if (!BaymaxDevicePairing) return { status: "disabled" };
  return BaymaxDevicePairing.tryPair(code, channelId, senderId, senderName);
}

export async function revokeAllPairings(): Promise<void> {
  if (!BaymaxDevicePairing) return;
  await BaymaxDevicePairing.revokeAll();
}
