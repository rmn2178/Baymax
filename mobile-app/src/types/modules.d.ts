declare module "@siteed/expo-audio-studio" {
  export type AudioStreamEvent = { data?: string };
  export type AudioAnalysis = { dataPoints?: Array<{ amplitude?: number }> };

  export type StartRecordingOptions = {
    sampleRate: number;
    channels: number;
    encoding: string;
    interval: number;
    enableProcessing: boolean;
    onAudioStream?: (event: AudioStreamEvent) => Promise<void> | void;
    onAudioAnalysis?: (analysis: AudioAnalysis) => Promise<void> | void;
  };

  export type AudioRecorder = {
    startRecording: (opts: StartRecordingOptions) => Promise<void>;
    stopRecording: () => Promise<void>;
  };

  export function useAudioRecorder(): AudioRecorder;
}

declare module "whisper.rn" {
  export type WhisperContext = {
    transcribe: (
      audioUri: string,
      options?: { language?: string }
    ) => { promise: Promise<{ result?: string }> };
  };

  export function initWhisper(options: { filePath: string }): Promise<WhisperContext>;
}

// Keep this file for ambient module shims that do not ship their own TypeScript definitions.
