"use client";

// The dereverb tool. The visitor's file is decoded and analysed here in the
// browser; the audible result runs through an AudioWorklet STFT processor
// (public/worklets/dereverb-worklet.js) so the strength slider and the A/B
// switch answer live during playback, and the downloads are rendered offline
// with the same processor at the current strength. Nothing is uploaded.

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent as ReactChangeEvent,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Dropzone } from "@/components/Layout";
import { SiteEvents } from "@/components/SiteEvents";
import { formatMessage, type UiStrings } from "@/lib/ui-strings";

type ToolState = "idle" | "working" | "success" | "error";

const HOP = 512;
const COLUMNS = 560;
const AUDIO_EXT = /\.(mp3|wav|m4a|aac|ogg|oga|opus|flac|webm|aif|aiff|aifc|mp4|caf)$/i;

function isAudioFile(file: File): boolean {
  return (file.type || "").startsWith("audio/") || AUDIO_EXT.test(file.name);
}

function fmtTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function safeName(name: string): string {
  return (name.replace(/\.[^.]+$/, "").replace(/[^\w\-. ]+/g, "_").trim().slice(0, 60)) || "audio";
}

const yieldToBrowser = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function downsampleMax(src: Float32Array, columns: number, norm: number): Float32Array {
  const out = new Float32Array(columns);
  const per = src.length / columns;
  for (let c = 0; c < columns; c++) {
    const s = Math.floor(c * per);
    const e = Math.min(src.length, Math.max(s + 1, Math.floor((c + 1) * per)));
    let m = 0;
    for (let i = s; i < e; i++) m = Math.max(m, Math.abs(src[i]));
    out[c] = m / norm;
  }
  return out;
}

/** 16-bit PCM WAV of a rendered buffer. */
function encodeWav(buffer: AudioBuffer): Blob {
  const channels = Math.min(2, buffer.numberOfChannels);
  const len = buffer.length;
  const blockAlign = channels * 2;
  const dataSize = len * blockAlign;
  const out = new ArrayBuffer(44 + dataSize);
  const view = new DataView(out);
  const str = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  str(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  str(8, "WAVE");
  str(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  str(36, "data");
  view.setUint32(40, dataSize, true);
  const chans: Float32Array[] = [];
  for (let c = 0; c < channels; c++) chans.push(buffer.getChannelData(c));
  let off = 44;
  for (let i = 0; i < len; i++) {
    for (let c = 0; c < channels; c++) {
      const s = Math.max(-1, Math.min(1, chans[c][i]));
      view.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      off += 2;
    }
  }
  return new Blob([out], { type: "audio/wav" });
}

function toInt16(f: Float32Array): Int16Array {
  const out = new Int16Array(f.length);
  for (let i = 0; i < f.length; i++) {
    const s = Math.max(-1, Math.min(1, f[i]));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}

type LameEncoder = {
  encodeBuffer(left: Int16Array, right?: Int16Array): Uint8Array;
  flush(): Uint8Array;
};

/** Real MP3 (LAME) of a rendered buffer, encoded in yielded slices so the page stays responsive. */
async function encodeMp3(buffer: AudioBuffer): Promise<Blob> {
  const mod = (await import("@breezystack/lamejs").catch(() => { throw new Error("mp3-load"); })) as unknown as {
    Mp3Encoder: new (channels: number, sampleRate: number, kbps: number) => LameEncoder;
  };
  const channels = Math.min(2, buffer.numberOfChannels);
  const enc = new mod.Mp3Encoder(channels, buffer.sampleRate, 192);
  const left = toInt16(buffer.getChannelData(0));
  const right = channels > 1 ? toInt16(buffer.getChannelData(1)) : left;
  const block = 1152;
  const chunks: BlobPart[] = [];
  for (let i = 0; i < left.length; i += block) {
    const l = left.subarray(i, Math.min(left.length, i + block));
    const r = right.subarray(i, Math.min(right.length, i + block));
    const out = channels > 1 ? enc.encodeBuffer(l, r) : enc.encodeBuffer(l);
    if (out && out.length) chunks.push(new Uint8Array(out));
    if ((i / block) % 64 === 0) await yieldToBrowser();
  }
  const tail = enc.flush();
  if (tail && tail.length) chunks.push(new Uint8Array(tail));
  return new Blob(chunks, { type: "audio/mpeg" });
}

/** Offline render of the whole file through the same worklet at this strength. */
async function renderProcessed(buffer: AudioBuffer, strength: number): Promise<AudioBuffer> {
  const w = window as unknown as { OfflineAudioContext?: typeof OfflineAudioContext; webkitOfflineAudioContext?: typeof OfflineAudioContext };
  const OAC = w.OfflineAudioContext || w.webkitOfflineAudioContext;
  if (!OAC) throw new Error("no-offline-context");
  const off = new OAC(buffer.numberOfChannels, buffer.length, buffer.sampleRate);
  try { await off.audioWorklet.addModule("/worklets/dereverb-worklet.js"); }
  catch { throw new Error("worklet-load"); }
  const src = off.createBufferSource();
  src.buffer = buffer;
  const node = new AudioWorkletNode(off, "dereverb-processor", {
    processorOptions: { strength },
    numberOfInputs: 1,
    numberOfOutputs: 1,
    outputChannelCount: [2],
    channelCount: 2,
    channelCountMode: "explicit",
  });
  src.connect(node);
  node.connect(off.destination);
  src.start(0);
  return off.startRendering();
}

export default function DereverbTool({ strings: t }: { strings: UiStrings }) {
  const [state, setState] = useState<ToolState>("idle");
  const [stageText, setStageText] = useState("");
  const [progress, setProgress] = useState(0);
  const [errorText, setErrorText] = useState("");
  const [errorCode, setErrorCode] = useState("");
  const [fileLabel, setFileLabel] = useState("");
  const [metaText, setMetaText] = useState("");
  const [duration, setDuration] = useState(0);
  const [strength, setStrength] = useState(50);
  const [playing, setPlaying] = useState(false);
  const [listen, setListen] = useState<"a" | "b">("b");
  const [wavUrl, setWavUrl] = useState<string | null>(null);
  const [mp3Url, setMp3Url] = useState<string | null>(null);
  const [wavBusy, setWavBusy] = useState(false);
  const [mp3Busy, setMp3Busy] = useState(false);
  const [over, setOver] = useState(false);
  const [seekFrac, setSeekFrac] = useState(0);
  const [exportError, setExportError] = useState("");

  const aliasRef = useRef<HTMLInputElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const waveRef = useRef<HTMLDivElement | null>(null);
  const playheadRef = useRef<HTMLDivElement | null>(null);
  const timeRef = useRef<HTMLSpanElement | null>(null);

  const ctxRef = useRef<AudioContext | null>(null);
  const mediaSrcRef = useRef<MediaElementAudioSourceNode | null>(null);
  const graphRef = useRef<{ worklet: AudioWorkletNode; wet: GainNode; dry: GainNode } | null>(null);
  const bufferRef = useRef<AudioBuffer | null>(null);
  const fileRef = useRef<File | null>(null);
  const framesRef = useRef<{ wet: Float32Array; frameDur: number } | null>(null);
  const peaksRef = useRef<{ wet: Float32Array; dry: Float32Array } | null>(null);
  const listenRef = useRef<"a" | "b">("b");
  const strengthRef = useRef(50);
  const exportTokenRef = useRef(0);
  const objectUrlRef = useRef<string | null>(null);
  const wavUrlRef = useRef<string | null>(null);
  const mp3UrlRef = useRef<string | null>(null);
  const rafRef = useRef(0);
  const dryRafRef = useRef(0);
  const refreshTimerRef = useRef<number | null>(null);
  const waveDragRef = useRef(false);
  const busyRef = useRef(false);

  const syncPlayheadDom = useCallback(() => {
    const el = audioRef.current;
    if (!el) return;
    const frac = el.duration > 0 ? Math.min(1, el.currentTime / el.duration) : 0;
    if (playheadRef.current) playheadRef.current.style.left = `${frac * 100}%`;
    if (timeRef.current) timeRef.current.textContent = fmtTime(el.currentTime);
  }, []);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const wrap = waveRef.current;
    if (!canvas || !wrap) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = wrap.clientWidth;
    const h = wrap.clientHeight;
    if (!w || !h) return;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const g = canvas.getContext("2d");
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const peaks = peaksRef.current;
    if (!peaks) return;
    const mid = h / 2;
    const amp = mid - 5;
    const cols = peaks.wet.length;
    const valueAt = (arr: Float32Array, x: number) => arr[Math.min(cols - 1, Math.floor((x / w) * cols))];
    // wet: the original, as a filled envelope
    g.beginPath();
    g.moveTo(0, mid);
    for (let x = 0; x <= w; x++) g.lineTo(x, mid - valueAt(peaks.wet, Math.min(x, w - 1)) * amp);
    for (let x = w; x >= 0; x--) g.lineTo(x, mid + valueAt(peaks.wet, Math.min(x, w - 1)) * amp);
    g.closePath();
    g.fillStyle = "rgba(70, 83, 79, 0.32)";
    g.fill();
    // dry: after removal, as an olive line over it
    g.beginPath();
    for (let x = 0; x <= w; x++) {
      const y = mid - valueAt(peaks.dry, Math.min(x, w - 1)) * amp;
      if (x === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    for (let x = w; x >= 0; x--) g.lineTo(x, mid + valueAt(peaks.dry, Math.min(x, w - 1)) * amp);
    g.strokeStyle = "#566310";
    g.lineWidth = 1.75;
    g.stroke();
  }, []);

  useEffect(() => {
    const el = waveRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => draw());
    ro.observe(el);
    return () => ro.disconnect();
  }, [draw]);

  useEffect(() => {
    listenRef.current = listen;
    const ctx = ctxRef.current;
    const g = graphRef.current;
    if (!ctx || !g) return;
    const now = ctx.currentTime;
    g.wet.gain.setTargetAtTime(listen === "b" ? 1 : 0, now, 0.02);
    g.dry.gain.setTargetAtTime(listen === "b" ? 0 : 1, now, 0.02);
  }, [listen]);

  useEffect(() => {
    if (!playing) {
      syncPlayheadDom();
      return;
    }
    const tick = () => {
      syncPlayheadDom();
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [playing, syncPlayheadDom]);

  useEffect(
    () => () => {
      cancelAnimationFrame(rafRef.current);
      cancelAnimationFrame(dryRafRef.current);
      if (refreshTimerRef.current) window.clearTimeout(refreshTimerRef.current);
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
      if (wavUrlRef.current) URL.revokeObjectURL(wavUrlRef.current);
      if (mp3UrlRef.current) URL.revokeObjectURL(mp3UrlRef.current);
      ctxRef.current?.close().catch(() => {});
    },
    []
  );

  const ensureContext = useCallback((): AudioContext => {
    if (!ctxRef.current) {
      const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
      const AC = w.AudioContext || w.webkitAudioContext;
      if (!AC) throw new Error("no-audio-context");
      ctxRef.current = new AC();
    }
    return ctxRef.current;
  }, []);

  const ensureGraph = useCallback(
    async (file: File) => {
      const ctx = ensureContext();
      const el = audioRef.current;
      if (!el) throw new Error("no-element");
      if (!ctx.audioWorklet) throw new Error("no-worklet");
      const withModule = ctx as AudioContext & { __rrModule?: Promise<void> };
      if (!withModule.__rrModule) withModule.__rrModule = ctx.audioWorklet.addModule("/worklets/dereverb-worklet.js");
      try { await withModule.__rrModule; }
      catch {
        delete withModule.__rrModule;
        throw new Error("worklet-load");
      }
      const url = URL.createObjectURL(file);
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = url;
      el.src = url;
      el.load();
      if (mediaSrcRef.current) mediaSrcRef.current.disconnect();
      else mediaSrcRef.current = ctx.createMediaElementSource(el);
      const worklet = new AudioWorkletNode(ctx, "dereverb-processor", {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        channelCount: 2,
        channelCountMode: "explicit",
      });
      worklet.port.postMessage({ strength: strengthRef.current });
      const wet = ctx.createGain();
      const dry = ctx.createGain();
      const delay = ctx.createDelay(0.25);
      delay.delayTime.value = 1536 / ctx.sampleRate;
      const src = mediaSrcRef.current;
      src.connect(worklet);
      worklet.connect(wet);
      wet.connect(ctx.destination);
      src.connect(delay);
      delay.connect(dry);
      dry.connect(ctx.destination);
      const now = ctx.currentTime;
      wet.gain.value = listenRef.current === "b" ? 1 : 0;
      dry.gain.value = listenRef.current === "b" ? 0 : 1;
      graphRef.current = { worklet, wet, dry };
    },
    [ensureContext]
  );

  const computeFrames = useCallback(async (buffer: AudioBuffer, onProgress: (p: number) => void) => {
    const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : buffer.getChannelData(0);
    const ch0 = buffer.getChannelData(0);
    const count = Math.max(1, Math.floor(buffer.length / HOP));
    const wet = new Float32Array(count);
    const step = Math.max(200, Math.floor(count / 50));
    for (let i = 0; i < count; i++) {
      const start = i * HOP;
      const end = Math.min(buffer.length, start + HOP);
      let sum = 0;
      for (let j = start; j < end; j++) {
        const a = (ch0[j] + ch1[j]) * 0.5;
        sum += a * a;
      }
      wet[i] = Math.sqrt(sum / Math.max(1, end - start));
      if (i % step === 0) {
        onProgress(i / count);
        await yieldToBrowser();
      }
    }
    framesRef.current = { wet, frameDur: HOP / buffer.sampleRate };
  }, []);

  const computeDry = useCallback(() => {
    const f = framesRef.current;
    if (!f) return;
    const cut = strengthRef.current / 100;
    const tau = Math.max(0.02, 0.25 - 0.15 * cut);
    const decay = Math.exp(-f.frameDur / tau);
    const wet = f.wet;
    const n = wet.length;
    const dry = new Float32Array(n);
    let env = 0;
    let max = 1e-6;
    for (let i = 0; i < n; i++) max = Math.max(max, Math.abs(wet[i]));
    for (let i = 0; i < n; i++) {
      env = Math.max(env * decay, wet[i] * 0.4);
      dry[i] = Math.max(wet[i] - cut * env, 0.05 * wet[i]);
    }
    peaksRef.current = { wet: downsampleMax(wet, COLUMNS, max), dry: downsampleMax(dry, COLUMNS, max) };
  }, []);

  const kickExport = useCallback(async () => {
    const buffer = bufferRef.current;
    if (!buffer) return;
    const token = ++exportTokenRef.current;
    setWavBusy(true);
    setMp3Busy(true);
    setExportError("");
    try {
      const rendered = await renderProcessed(buffer, strengthRef.current);
      if (token !== exportTokenRef.current) return;
      const nextwav = URL.createObjectURL(encodeWav(rendered));
      if (wavUrlRef.current) URL.revokeObjectURL(wavUrlRef.current);
      wavUrlRef.current = nextwav;
      setWavUrl(wavUrlRef.current);
      setWavBusy(false);
      const mp3Blob = await encodeMp3(rendered);
      if (token !== exportTokenRef.current) return;
      const nextmp3 = URL.createObjectURL(mp3Blob);
      if (mp3UrlRef.current) URL.revokeObjectURL(mp3UrlRef.current);
      mp3UrlRef.current = nextmp3;
      setMp3Url(mp3UrlRef.current);
      setMp3Busy(false);
    } catch (error) {
      if (token !== exportTokenRef.current) return;
      setWavBusy(false);
      setMp3Busy(false);
      const code = error instanceof Error ? error.message : "";
      setExportError(code === "mp3-load" ? "The MP3 encoder could not load. Check your connection and try again."
        : code === "worklet-load" ? "The audio processor could not load. Check your connection and try again."
        : "Export failed. Try again. Any earlier downloads still use their previous settings.");
    }
  }, []);

  const run = useCallback(async () => {
    if (busyRef.current || state === "working") return;
    const file = fileRef.current;
    if (!file) {
      setErrorCode("no_file");
      setErrorText(t.errorNoFile);
      setState("error");
      inputRef.current?.focus();
      return;
    }
    if (!isAudioFile(file)) {
      setErrorCode("unsupported_format");
      setErrorText(formatMessage(t.errorNotAudio, { name: file.name }));
      setState("error");
      return;
    }
    busyRef.current = true;
    setState("working");
    setErrorText("");
    setErrorCode("");
    setProgress(3);
    try {
      setStageText(formatMessage(t.stageDecode, { name: file.name }));
      const ctx = ensureContext();
      void ctx.resume().catch(() => { /* Playback can resume on a user gesture. */ });
      setProgress(10);
      const data = await file.arrayBuffer();
      setProgress(16);
      const buffer = await ctx.decodeAudioData(data);
      bufferRef.current = buffer;
      setDuration(buffer.duration);
      setMetaText(
        formatMessage(t.fileReady, {
          name: file.name,
          duration: fmtTime(buffer.duration),
          rate: String(Math.round(buffer.sampleRate / 100) / 10),
          channels: buffer.numberOfChannels === 1 ? "mono" : "stereo",
        })
      );
      setStageText(t.stageAnalyze);
      setProgress(22);
      await computeFrames(buffer, (p) => setProgress(22 + Math.round(p * 60)));
      setStageText(t.stageDraw);
      setProgress(86);
      await ensureGraph(file);
      computeDry();
      draw();
      await kickExport();
      void audioRef.current?.play().catch(() => { /* Manual play remains available. */ });
      setProgress(100);
      setState("success");
      setSeekFrac(0);
    } catch (err) {
      const code = String((err as Error)?.message || "");
      if (code === "worklet-load") {
        setErrorCode("worklet_load");
        setErrorText("The audio processor could not load. Check your connection and try again.");
      } else if (code === "no-worklet" || code === "no-audio-context") {
        setErrorCode("worklet_missing");
        setErrorText(t.errorWorklet);
      } else {
        setErrorCode("decode_failed");
        setErrorText(formatMessage(t.errorDecode, { name: file?.name ?? "" }));
      }
      setState("error");
    } finally {
      busyRef.current = false;
    }
  }, [state, t, ensureContext, ensureGraph, computeFrames, computeDry, draw, kickExport]);

  const acceptFile = useCallback(
    (file: File | null | undefined) => {
      if (!file) return;
      exportTokenRef.current++;
      const el = audioRef.current;
      if (el) {
        el.pause();
        el.removeAttribute("src");
        el.load();
      }
      if (mediaSrcRef.current) mediaSrcRef.current.disconnect();
      mediaSrcRef.current = null;
      graphRef.current = null;
      bufferRef.current = null;
      framesRef.current = null;
      peaksRef.current = null;
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
      if (wavUrlRef.current) URL.revokeObjectURL(wavUrlRef.current);
      wavUrlRef.current = null;
      if (mp3UrlRef.current) URL.revokeObjectURL(mp3UrlRef.current);
      mp3UrlRef.current = null;
      fileRef.current = file;
      setFileLabel(file.name);
      setMetaText("");
      setDuration(0);
      setPlaying(false);
      setListen("b");
      setExportError("");
      setWavUrl(null);
      setMp3Url(null);
      setWavBusy(false);
      setMp3Busy(false);
      setErrorText("");
      setErrorCode("");
      setStageText("");
      setProgress(0);
      setSeekFrac(0);
      setState("idle");
      draw();
    },
    [draw]
  );

  const onStrength = useCallback(
    (e: ReactChangeEvent<HTMLInputElement>) => {
      const v = Number(e.currentTarget.value);
      if (!Number.isFinite(v)) return;
      strengthRef.current = v;
      setStrength(v);
      graphRef.current?.worklet.port.postMessage({ strength: v });
      if (state !== "success") return;
      cancelAnimationFrame(dryRafRef.current);
      dryRafRef.current = requestAnimationFrame(() => {
        computeDry();
        draw();
      });
      if (refreshTimerRef.current) window.clearTimeout(refreshTimerRef.current);
      ++exportTokenRef.current;
      setWavBusy(true);
      setMp3Busy(true);
      setExportError("");
      refreshTimerRef.current = window.setTimeout(async () => { await kickExport(); }, 900);
    },
    [state, computeDry, draw, kickExport]
  );

  const togglePlay = useCallback(async () => {
    const el = audioRef.current;
    const ctx = ctxRef.current;
    if (!el || !el.src || !ctx) return;
    if (el.paused) {
      try {
        if (ctx.state === "suspended") await ctx.resume();
      } catch {}
      try {
        await el.play();
      } catch {}
    } else {
      el.pause();
    }
  }, []);

  const seekTo = useCallback(
    (clientX?: number, frac?: number) => {
      const wrap = waveRef.current;
      const el = audioRef.current;
      if (!wrap || !el || !el.duration) return;
      let f = frac ?? 0;
      if (clientX !== undefined) {
        const rect = wrap.getBoundingClientRect();
        f = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      }
      el.currentTime = f * el.duration;
      setSeekFrac(f);
      syncPlayheadDom();
    },
    [syncPlayheadDom]
  );

  const onWavePointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      waveDragRef.current = true;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      seekTo(e.clientX);
    },
    [seekTo]
  );

  const onWavePointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (waveDragRef.current) seekTo(e.clientX);
    },
    [seekTo]
  );

  const endWaveDrag = useCallback(() => {
    waveDragRef.current = false;
  }, []);

  const onWaveKey = useCallback(
    (e: ReactKeyboardEvent<HTMLDivElement>) => {
      const el = audioRef.current;
      if (!el || !el.duration) return;
      let time = el.currentTime;
      if (e.key === "ArrowLeft") time = Math.max(0, time - 5);
      else if (e.key === "ArrowRight") time = Math.min(el.duration, time + 5);
      else if (e.key === "Home") time = 0;
      else if (e.key === "End") time = el.duration;
      else return;
      e.preventDefault();
      el.currentTime = time;
      setSeekFrac(time / el.duration);
      syncPlayheadDom();
    },
    [syncPlayheadDom]
  );

  const downloadGuard = (ready: boolean) => async (e: ReactMouseEvent<HTMLAnchorElement>) => {
    if (!ready) {
      e.preventDefault();
      if (!wavBusy && !mp3Busy) await kickExport();
    }
  };

  const onDragOver = useCallback((e: ReactDragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setOver(true);
  }, []);
  const onDragLeave = useCallback(() => setOver(false), []);
  const onDrop = useCallback(
    (e: ReactDragEvent<HTMLDivElement>) => {
      e.preventDefault();
      setOver(false);
      const f = e.dataTransfer?.files?.[0];
      if (f) {
        if (inputRef.current) inputRef.current.files = e.dataTransfer.files;
        if (aliasRef.current) aliasRef.current.files = e.dataTransfer.files;
        acceptFile(f);
      }
    },
    [acceptFile]
  );

  const ready = Boolean(fileLabel);
  const primaryLabel = state === "working" ? t.primaryWorking : ready ? t.primaryReady : t.primaryNotReady;
  const doneText = formatMessage(t.outputDone, { strength, duration: fmtTime(duration) });
  const baseName = safeName(fileLabel || "audio");

  function onFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    if (file) acceptFile(file);
    const current = event.currentTarget;
    const chooser = current === inputRef.current ? aliasRef.current : inputRef.current;
    if (chooser) chooser.files = current.files;
  }

  return (
    <section
      className="ss-tool rr-tool"
      data-tool=""
      data-capability="dereverb"
      data-operation="tool-spec"
      data-state={state}
      data-error={state === "error" ? errorCode : undefined}
      aria-label={t.toolRegionLabel}
    >
      <SiteEvents />
      <div className="ss-tool-body" data-split="">
        <div className="ss-tool-part rr-col-input">
          <div className="rr-dropwrap" onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
            <input ref={aliasRef} aria-hidden="true" tabIndex={-1} className="rr-file-input" accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.oga,.opus,.flac,.webm,.aif,.aiff,.aifc,.mp4,.caf" id="rrFileAlias" type="file" data-tool-input="rrfile" onChange={onFileChange} />
            <Dropzone
              over={over}
              file={
                <input
                  ref={inputRef}
                  type="file"
                  className="rr-file-input"
                  id="rrFile"
                  name="rrFile"
                  data-tool-input="rrFile"
                  accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.oga,.opus,.flac,.webm,.aif,.aiff,.aifc,.mp4,.caf"
                  aria-label={t.chooseLabel}
                  onChange={onFileChange}
                />
              }
              choose={ready ? t.chooseAgainLabel : t.chooseLabel}
            >
              <label htmlFor="rrFileAlias" style={{cursor:"pointer"}}><svg className="rr-upload-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d="M12 3l4.5 4.5-1.4 1.4L13 6.8V15h-2V6.8L8.9 8.9 7.5 7.5 12 3z" fill="currentColor" />
                <path d="M5 15v4h14v-4h2v6H3v-6h2z" fill="currentColor" opacity="0.55" />
              </svg>
              {ready ? <span className="rr-file-name">{fileLabel}</span> : <span className="rr-drop-title">{t.dropTitle}</span>}</label>
              <p className="rr-drop-hint">{ready ? metaText || formatMessage(t.fileReady, { name: fileLabel, duration: "—", rate: "—", channels: "" }) : t.dropHint}</p>
            </Dropzone>
          </div>

          <div className="rr-strength">
            <div className="rr-strength-head">
              <label className="ss-field-label rr-strength-label" htmlFor="rr-strength">
                {t.strengthLabel}
              </label>
              <output htmlFor="rr-strength" className="rr-strength-value" data-rr-str-value="">
                {strength}
              </output>
            </div>
            <input
              id="rr-strength"
              className="rr-slider"
              type="range"
              min={0}
              max={100}
              step={1}
              value={strength}
              data-tool-input="rrstr"
              data-rr-str={strength}
              onChange={onStrength}
              aria-describedby="rr-strength-hint"
            />
            <p className="rr-hint" id="rr-strength-hint">
              {t.strengthHint}
            </p>
          </div>

          <div className="capability-actions rr-primary-row">
            <button
              type="button"
              className="ss-primary rr-primary primary"
              data-jtbd-action=""
              disabled={state === "working"}
              aria-busy={state === "working" || undefined}
              onClick={() => void run()}
            >
              {primaryLabel}
            </button>
            {state === "idle" && (
              <p className="ss-hint" data-tool-output="">
                {t.idleHint}
              </p>
            )}
            {state === "error" && (
              <p className="rr-error" data-tool-output="">
                {errorText}
              </p>
            )}
          </div>
        </div>

        <div className="ss-tool-part rr-col-result">
          {state === "working" && (
            <div className="rr-progress">
              <div
                className="rr-progress-bar"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progress}
                aria-label={t.progressLabel}
              >
                <div className="rr-progress-fill" style={{ width: `${progress}%` }} />
              </div>
              <p className="rr-progress-stage" data-tool-output="">
                {stageText} {progress}%
              </p>
            </div>
          )}
          {state === "success" && (
            <div className="rr-result">
              <p className="rr-output" data-tool-output="">
                {doneText}
              </p>
              <div className="rr-ab" role="group" aria-label={t.abLabel}>
                <button type="button" className={listen === "a" ? "rr-ab-btn is-on" : "rr-ab-btn"} aria-pressed={listen === "a"} onClick={() => setListen("a")}>
                  {t.abA}
                </button>
                <button type="button" className={listen === "b" ? "rr-ab-btn is-on" : "rr-ab-btn"} aria-pressed={listen === "b"} onClick={() => setListen("b")}>
                  {t.abB}
                </button>
                <span className="rr-ab-hint">{t.abHint}</span>
              </div>
              <div
                className="rr-wave"
                ref={waveRef}
                role="slider"
                tabIndex={0}
                aria-label={t.waveRegionLabel}
                aria-valuemin={0}
                aria-valuemax={1000}
                aria-valuenow={Math.round(seekFrac * 1000)}
                onPointerDown={onWavePointerDown}
                onPointerMove={onWavePointerMove}
                onPointerUp={endWaveDrag}
                onPointerCancel={endWaveDrag}
                onKeyDown={onWaveKey}
              >
                <canvas ref={canvasRef} aria-hidden="true" />
                <div className="rr-playhead" ref={playheadRef} aria-hidden="true" style={{ left: 0 }} />
              </div>
              <div className="rr-transport">
                <button
                  type="button"
                  className="ss-play"
                  data-playing={playing ? "true" : "false"}
                  onClick={() => void togglePlay()}
                  aria-label={playing ? t.pauseLabel : t.playLabel}
                >
                  <svg className="icon-play" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                    <path d="M8 5v14l11-7z" fill="currentColor" />
                  </svg>
                  <svg className="icon-pause" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                    <path d="M7 5h3.6v14H7zM13.4 5H17v14h-3.6z" fill="currentColor" />
                  </svg>
                </button>
                <span className="rr-time">
                  <span ref={timeRef}>0:00</span>
                  <span aria-hidden="true">
                    {" / "}
                    {fmtTime(duration)}
                  </span>
                </span>
              </div>
              <div className="rr-downloads">
                <a
                  className="rr-download"
                  href={wavBusy ? undefined : wavUrl ?? undefined}
                  download={`${baseName}-no-reverb.wav`}
                  aria-disabled={wavBusy || !wavUrl || undefined}
                  aria-busy={wavBusy || undefined}
                  onClick={downloadGuard(!wavBusy && Boolean(wavUrl))}
                >
                  {wavBusy ? t.downloadRendering : t.downloadWav}
                </a>
                <a
                  className="rr-download"
                  href={mp3Busy ? undefined : mp3Url ?? undefined}
                  download={`${baseName}-no-reverb.mp3`}
                  aria-disabled={mp3Busy || !mp3Url || undefined}
                  aria-busy={mp3Busy || undefined}
                  onClick={downloadGuard(!mp3Busy && Boolean(mp3Url))}
                >
                  {mp3Busy ? t.downloadEncoding : t.downloadMp3}
                </a>
              </div>
            </div>
          )}
        </div>
      </div>
      {exportError ? (
        <p className="rr-export-error" role="status">{exportError} <button type="button" onClick={async () => { await kickExport(); }}>Retry export</button></p>
      ) : null}
      <audio ref={audioRef} className="rr-audio" preload="auto" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
    </section>
  );
}
