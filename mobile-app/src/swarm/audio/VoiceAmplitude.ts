/**
 * VoiceAmplitude — real-time voice amplitude for swarm visualization.
 *
 * Does NOT create its own Audio.Recording (conflicts with STT).
 * Instead, provides:
 *   1. feedAmplitude(db) — called by STT hooks with metering data
 *   2. simulateListening() — gentle pulsing when STT is active but no metering available
 *   3. start()/stop() — control simulation mode
 */
import { swarmStore } from '../SwarmController';

export class VoiceAmplitude {
  private simulationInterval: ReturnType<typeof setInterval> | null = null;
  private smoothedAmplitude = 0;
  private _isActive = false;
  private simulationPhase = 0;

  /**
   * Feed raw amplitude from STT or recording metering.
   * @param db — metering value, typically -160 (silence) to 0 (max)
   */
  feedAmplitude(db: number) {
    const raw = Math.max(0, Math.min(1, (db + 50) / 50));
    this.smoothedAmplitude += (raw - this.smoothedAmplitude) * 0.35;
    swarmStore.setAmplitude(this.smoothedAmplitude);
  }

  /**
   * Feed normalized 0..1 amplitude directly.
   */
  feedNormalized(value: number) {
    const clamped = Math.max(0, Math.min(1, value));
    this.smoothedAmplitude += (clamped - this.smoothedAmplitude) * 0.35;
    swarmStore.setAmplitude(this.smoothedAmplitude);
  }

  /**
   * Start gentle breathing simulation when STT is active but no metering.
   * Android SpeechRecognizer doesn't provide audio levels consistently,
   * so we generate a subtle organic pulse to show "listening" state.
   */
  start() {
    if (this._isActive) return;
    this._isActive = true;
    this.simulationPhase = 0;

    this.simulationInterval = setInterval(() => {
      this.simulationPhase += 0.08;
      // Organic breathing: gentle sine wave + noise
      const breath = 0.12 + Math.sin(this.simulationPhase) * 0.08 + Math.sin(this.simulationPhase * 2.7) * 0.04;
      this.smoothedAmplitude += (breath - this.smoothedAmplitude) * 0.15;
      swarmStore.setAmplitude(this.smoothedAmplitude);
    }, 32); // ~30fps for simulation
  }

  /**
   * Stop amplitude tracking and reset to zero.
   */
  stop() {
    this._isActive = false;
    if (this.simulationInterval) {
      clearInterval(this.simulationInterval);
      this.simulationInterval = null;
    }
    this.smoothedAmplitude = 0;
    swarmStore.setAmplitude(0);
  }

  get isActive(): boolean {
    return this._isActive;
  }
}

// Singleton
export const voiceAmplitude = new VoiceAmplitude();
