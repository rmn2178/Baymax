/**
 * Camera3D — 3D projection with gyroscope parallax.
 *
 * Uses Gyroscope (rotational velocity) as primary input for smooth parallax.
 * Falls back to Accelerometer (tilt/gravity) when gyroscope is unavailable.
 * Each AI state has a unique organic rotation profile layered on top.
 */
import { Gyroscope, Accelerometer } from 'expo-sensors';
import type { SwarmState } from '../neurons/NeuronSystem';

interface RotationProfile {
  rotXamp: number; rotXfreq: number;
  rotYamp: number; rotYfreq: number;
  rotZamp: number; rotZfreq: number;
}

const ROTATION_PROFILES: Record<SwarmState, RotationProfile> = {
  idle: {
    rotXamp: 0.08, rotXfreq: 0.07,
    rotYamp: 0.12, rotYfreq: 0.05,
    rotZamp: 0.03, rotZfreq: 0.03,
  },
  listening: {
    rotXamp: 0.15, rotXfreq: 0.2,
    rotYamp: 0.06, rotYfreq: 0.12,
    rotZamp: 0.04, rotZfreq: 0.15,
  },
  processing: {
    rotXamp: 0.10, rotXfreq: 0.04,
    rotYamp: 0.20, rotYfreq: 0.06,
    rotZamp: 0.06, rotZfreq: 0.025,
  },
  speaking: {
    rotXamp: 0.06, rotXfreq: 0.1,
    rotYamp: 0.10, rotYfreq: 0.15,
    rotZamp: 0.05, rotZfreq: 0.08,
  },
};

export interface Projected {
  sx: number;
  sy: number;
  scale: number;
  depth: number;
}

/** Sensor source used for parallax input */
type SensorSource = 'gyroscope' | 'accelerometer' | 'none';

export class Camera3D {
  rotX = 0;
  rotY = 0;
  rotZ = 0;

  // Gyroscope-integrated user rotation (accumulated from angular velocity)
  private gyroRotX = 0;
  private gyroRotY = 0;

  // Accelerometer fallback
  private accelRotX = 0;
  private accelRotY = 0;

  // Auto-rotation from AI state
  private autoRotX = 0;
  private autoRotY = 0;
  private autoRotZ = 0;

  private perspective = 600;
  private cx: number;
  private cy: number;
  private currentProfile: RotationProfile = ROTATION_PROFILES.idle;

  private gyroSubscription: ReturnType<typeof Gyroscope.addListener> | null = null;
  private accelSubscription: ReturnType<typeof Accelerometer.addListener> | null = null;
  private sensorSource: SensorSource = 'none';

  // Gyroscope drift correction: slowly decay integrated values toward zero
  private static readonly GYRO_DECAY = 0.995;
  // Sensitivity: how much gyroscope rad/s maps to visual rotation
  private static readonly GYRO_SENSITIVITY = 0.35;
  // Clamp gyro-integrated rotation to prevent runaway drift
  private static readonly GYRO_MAX_ROT = 0.8;
  // Smoothing factor for blending sensor input into camera rotation
  private static readonly SMOOTH_FACTOR = 0.12;

  constructor(width: number, height: number) {
    this.cx = width / 2;
    this.cy = height / 2;
    this.initSensors();
  }

  private async initSensors() {
    // Try gyroscope first (preferred — gives smooth parallax)
    try {
      const gyroAvailable = await Gyroscope.isAvailableAsync();
      if (gyroAvailable) {
        Gyroscope.setUpdateInterval(16); // ~60 fps
        this.gyroSubscription = Gyroscope.addListener(({ x, y, z }) => {
          // Integrate angular velocity into rotation angle
          // x = rotation around X axis (pitch), y = around Y (yaw), z = around Z (roll)
          // Inverted: swarm tracks toward the user (parallax looks AT you, not away)
          this.gyroRotX -= x * Camera3D.GYRO_SENSITIVITY;
          this.gyroRotY -= y * Camera3D.GYRO_SENSITIVITY;

          // Apply drift decay (slowly return to center when device is still)
          this.gyroRotX *= Camera3D.GYRO_DECAY;
          this.gyroRotY *= Camera3D.GYRO_DECAY;

          // Clamp to prevent extreme values from accumulated drift
          this.gyroRotX = Math.max(-Camera3D.GYRO_MAX_ROT, Math.min(Camera3D.GYRO_MAX_ROT, this.gyroRotX));
          this.gyroRotY = Math.max(-Camera3D.GYRO_MAX_ROT, Math.min(Camera3D.GYRO_MAX_ROT, this.gyroRotY));
        });
        this.sensorSource = 'gyroscope';
        return;
      }
    } catch {
      // Gyroscope not available
    }

    // Fallback to accelerometer (tilt-based, less smooth)
    try {
      const accelAvailable = await Accelerometer.isAvailableAsync();
      if (accelAvailable) {
        Accelerometer.setUpdateInterval(16);
        this.accelSubscription = Accelerometer.addListener(({ x, y }) => {
          this.accelRotY = -x * 0.6;
          this.accelRotX = -(y - 0.5) * 0.5;
        });
        this.sensorSource = 'accelerometer';
      }
    } catch {
      this.sensorSource = 'none';
    }
  }

  /** Which sensor is driving the parallax */
  getSensorSource(): SensorSource {
    return this.sensorSource;
  }

  setProfile(state: SwarmState) {
    this.currentProfile = ROTATION_PROFILES[state] || ROTATION_PROFILES.idle;
  }

  update(time: number) {
    const p = this.currentProfile;

    // Auto-rotation from AI state profile
    this.autoRotX = Math.sin(time * p.rotXfreq) * p.rotXamp;
    this.autoRotY = Math.sin(time * p.rotYfreq + 0.7) * p.rotYamp;
    this.autoRotZ = Math.sin(time * p.rotZfreq + 1.4) * p.rotZamp;

    // Choose user input based on sensor source
    let userRotX: number;
    let userRotY: number;

    if (this.sensorSource === 'gyroscope') {
      userRotX = this.gyroRotX;
      userRotY = this.gyroRotY;
    } else {
      userRotX = this.accelRotX;
      userRotY = this.accelRotY;
    }

    // Blend user input + auto rotation with smooth interpolation
    this.rotX += (userRotX + this.autoRotX - this.rotX) * Camera3D.SMOOTH_FACTOR;
    this.rotY += (userRotY + this.autoRotY - this.rotY) * Camera3D.SMOOTH_FACTOR;
    this.rotZ += (this.autoRotZ - this.rotZ) * 0.01;
  }

  project(x: number, y: number, z: number): Projected {
    let dx = x - this.cx;
    let dy = y - this.cy;
    let dz = z;

    // Rotate Z
    let c = Math.cos(this.rotZ), s = Math.sin(this.rotZ);
    let rx = dx * c - dy * s;
    let ry = dx * s + dy * c;
    dx = rx; dy = ry;

    // Rotate Y
    c = Math.cos(this.rotY); s = Math.sin(this.rotY);
    rx = dx * c - dz * s;
    let rz = dx * s + dz * c;
    dx = rx; dz = rz;

    // Rotate X
    c = Math.cos(this.rotX); s = Math.sin(this.rotX);
    ry = dy * c - dz * s;
    rz = dy * s + dz * c;
    dy = ry; dz = rz;

    const scale = this.perspective / (this.perspective + dz);
    return {
      sx: this.cx + dx * scale,
      sy: this.cy + dy * scale,
      scale,
      depth: dz,
    };
  }

  destroy() {
    this.gyroSubscription?.remove();
    this.accelSubscription?.remove();
  }
}
