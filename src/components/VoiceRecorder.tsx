import { useRef, useState, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { RecorderState } from "@/types/voice";

interface VoiceRecorderProps {
  onTranscript: (text: string) => void;
  disabled?: boolean;
}

export function VoiceRecorder({ onTranscript, disabled }: VoiceRecorderProps) {
  const [state, setState] = useState<RecorderState>("idle");
  const [seconds, setSeconds] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const samplesRef = useRef<Float32Array[]>([]);
  const sampleRateRef = useRef<number>(16000);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const startRecording = useCallback(async () => {
    setErrorMsg(null);
    setState("recording");
    setSeconds(0);
    samplesRef.current = [];

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const ctx = new AudioContext({ sampleRate: 16000 });
      audioCtxRef.current = ctx;
      sampleRateRef.current = ctx.sampleRate;

      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;

      processor.onaudioprocess = (e) => {
        const data = e.inputBuffer.getChannelData(0);
        samplesRef.current.push(new Float32Array(data));
      };

      source.connect(processor);
      processor.connect(ctx.destination);

      timerRef.current = setInterval(() => {
        setSeconds((s) => s + 1);
      }, 1000);
    } catch (e) {
      setState("error");
      setErrorMsg(`Нет доступа к микрофону: ${e}`);
    }
  }, []);

  const stopRecording = useCallback(async () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      await audioCtxRef.current.close();
      audioCtxRef.current = null;
    }

    setState("transcribing");

    // Собираем все PCM-чанки в один массив
    const totalLen = samplesRef.current.reduce((acc, c) => acc + c.length, 0);
    const allSamples = new Float32Array(totalLen);
    let offset = 0;
    for (const chunk of samplesRef.current) {
      allSamples.set(chunk, offset);
      offset += chunk.length;
    }
    samplesRef.current = [];

    const wavBytes = encodeWAV(allSamples, sampleRateRef.current);

    try {
      const text = await invoke<string>("transcribe_audio", {
        audioBytes: Array.from(wavBytes),
      });
      setState("done");
      if (text.trim()) {
        onTranscript(text.trim());
      } else {
        setErrorMsg("Whisper не распознал речь. Попробуйте ещё раз.");
        setState("error");
      }
    } catch (e) {
      setState("error");
      setErrorMsg(String(e));
    }
  }, [onTranscript]);

  function resetRecorder() {
    setState("idle");
    setErrorMsg(null);
    setSeconds(0);
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-3">
        {state === "idle" && (
          <button
            type="button"
            onClick={startRecording}
            disabled={disabled}
            title="Начать запись"
            className={[
              "flex items-center gap-2 px-3 py-2 rounded-md text-sm font-medium transition-colors",
              disabled
                ? "bg-muted text-muted-foreground cursor-not-allowed"
                : "bg-card border border-border hover:bg-accent text-foreground",
            ].join(" ")}
          >
            <MicIcon className="w-4 h-4" />
            Записать голос
          </button>
        )}

        {state === "recording" && (
          <button
            type="button"
            onClick={stopRecording}
            title="Остановить запись"
            className="flex items-center gap-2 px-3 py-2 rounded-md text-sm font-medium
                       bg-destructive/10 border border-destructive/30 text-destructive
                       hover:bg-destructive/20 transition-colors"
          >
            <span className="w-2 h-2 rounded-full bg-destructive animate-pulse" />
            Остановить · {formatSeconds(seconds)}
          </button>
        )}

        {state === "transcribing" && (
          <div className="flex items-center gap-2 px-3 py-2 text-sm text-muted-foreground">
            <SpinnerIcon className="w-4 h-4 animate-spin" />
            Транскрибирую…
          </div>
        )}

        {state === "done" && (
          <button
            type="button"
            onClick={resetRecorder}
            className="flex items-center gap-2 px-3 py-2 rounded-md text-sm font-medium
                       bg-card border border-border hover:bg-accent text-foreground transition-colors"
          >
            <MicIcon className="w-4 h-4" />
            Записать ещё
          </button>
        )}

        {state === "error" && (
          <button
            type="button"
            onClick={resetRecorder}
            className="flex items-center gap-2 px-3 py-2 rounded-md text-sm font-medium
                       bg-card border border-border hover:bg-accent text-foreground transition-colors"
          >
            <MicIcon className="w-4 h-4" />
            Попробовать снова
          </button>
        )}
      </div>

      {errorMsg && (
        <p className="text-xs text-destructive">{errorMsg}</p>
      )}
    </div>
  );
}

// --- WAV encoding ---

function encodeWAV(samples: Float32Array, sampleRate: number): Uint8Array {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);

  function writeString(offset: number, str: string) {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  }

  writeString(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);        // PCM
  view.setUint16(22, 1, true);        // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);        // block align
  view.setUint16(34, 16, true);       // bits per sample
  writeString(36, "data");
  view.setUint32(40, samples.length * 2, true);

  let pcmOffset = 44;
  for (let i = 0; i < samples.length; i++, pcmOffset += 2) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(pcmOffset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }

  return new Uint8Array(buffer);
}

function formatSeconds(s: number): string {
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}:${String(sec).padStart(2, "0")}`;
}

// --- Иконки (inline SVG) ---

function MicIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z" />
      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
      <line x1="12" y1="19" x2="12" y2="23" />
      <line x1="8" y1="23" x2="16" y2="23" />
    </svg>
  );
}

function SpinnerIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 12a9 9 0 1 1-6.219-8.56" />
    </svg>
  );
}
