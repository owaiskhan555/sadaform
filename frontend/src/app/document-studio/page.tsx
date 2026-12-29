"use client";

import { MouseEvent, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FileDown,
  Loader2,
  Mic,
  Plus,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
} from "lucide-react";
import { Navbar } from "@/components/Navbar";
import { getStoredToken, getStoredUser, mediaUrl, sadaApi } from "@/lib/api";
import { CustomDocument, CustomFieldPlacement, User } from "@/types/sadaform";

function encodePcmToWav(samples: Float32Array, inputSampleRate: number): Blob | null {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const abs = Math.abs(samples[i]);
    if (abs > peak) peak = abs;
  }
  // Pure digital silence means Windows mic is muted or wrong input device is selected
  if (peak < 0.001) {
    return null;
  }

  // Normalize quiet laptop mic input up to 85% full scale so Whisper hears clearly
  const gain = Math.min(25, 0.85 / peak);

  const targetRate = 16000;
  const ratio = inputSampleRate / targetRate;
  const newLength = Math.round(samples.length / ratio);
  const downsampled = new Int16Array(newLength);

  for (let i = 0; i < newLength; i++) {
    const srcIdx = Math.min(samples.length - 1, Math.round(i * ratio));
    const amplified = Math.max(-1, Math.min(1, samples[srcIdx] * gain));
    downsampled[i] = amplified < 0 ? amplified * 0x8000 : amplified * 0x7fff;
  }

  const buffer = new ArrayBuffer(44 + downsampled.length * 2);
  const view = new DataView(buffer);
  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + downsampled.length * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, downsampled.length * 2, true);

  for (let i = 0; i < downsampled.length; i++) {
    view.setInt16(44 + i * 2, downsampled[i], true);
  }
  return new Blob([buffer], { type: "audio/wav" });
}


export default function DocumentStudioPage() {
  const [user, setUser] = useState<User | null>(null);
  const [documents, setDocuments] = useState<CustomDocument[]>([]);
  const [activeDoc, setActiveDoc] = useState<CustomDocument | null>(null);
  const [docTitle, setDocTitle] = useState("Citizen Service Application Form");
  const [placements, setPlacements] = useState<CustomFieldPlacement[]>([]);
  const [activeStepIdx, setActiveStepIdx] = useState(0);
  const [editCoordsMode, setEditCoordsMode] = useState(false);

  // Voice, TTS & Live Mic Level State
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [playingAudio, setPlayingAudio] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [lastAttempt, setLastAttempt] = useState<{
    documentId: string;
    fieldId: string;
    rawTranscript: string;
    feedbackUr: string;
  } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const pcmChunksRef = useRef<Float32Array[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function initSession() {
      try {
        let activeUser = getStoredUser();
        if (!activeUser || !getStoredToken()) {
          const guest = await sadaApi.continueAsGuest();
          activeUser = guest.user;
        }
        if (cancelled) return;
        setUser(activeUser);
        await loadDocuments();
        if (!cancelled) {
          const refreshedUser = getStoredUser();
          if (refreshedUser) setUser(refreshedUser);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to initialize session");
        }
      }
    }

    void initSession();
    return () => {
      cancelled = true;
    };
  }, []);

  async function loadDocuments() {
    try {
      const list = await sadaApi.listCustomDocuments();
      setDocuments(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load uploaded documents");
    }
  }

  function selectDocument(doc: CustomDocument) {
    setActiveDoc(doc);
    setDocTitle(doc.title);
    const cleaned = (doc.placements_json || []).map((p) => ({
      ...p,
      label: p.label.replace(/^\d+[\.\)]\s*/, ""),
    }));
    setPlacements(cleaned);
    setActiveStepIdx(0);
    setLastAttempt(null);
    setError(null);
    setSuccessMsg(null);
  }

  const currentField: CustomFieldPlacement | undefined = placements[activeStepIdx];
  const lastRawTranscript =
    lastAttempt &&
    lastAttempt.documentId === activeDoc?.id &&
    lastAttempt.fieldId === currentField?.id
      ? lastAttempt.rawTranscript
      : "";
  const lastFeedbackUr =
    lastAttempt &&
    lastAttempt.documentId === activeDoc?.id &&
    lastAttempt.fieldId === currentField?.id
      ? lastAttempt.feedbackUr
      : "";

  useEffect(() => {
    if (!activeDoc || !currentField || editCoordsMode) return;
    playUrduPromptAudio(currentField.prompt_ur);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDoc?.id, activeStepIdx]);

  async function playUrduPromptAudio(textUr: string) {
    if (!textUr) return;
    setPlayingAudio(true);
    try {
      const res = await sadaApi.speakUrdu(textUr);
      if (res.audio_url && audioRef.current) {
        audioRef.current.src = mediaUrl(res.audio_url);
        await audioRef.current.play();
        return;
      }
    } catch {
      // Fallback to browser SpeechSynthesis if backend TTS is offline
    } finally {
      setPlayingAudio(false);
    }

    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(textUr);
      utter.lang = "ur-PK";
      window.speechSynthesis.speak(utter);
    }
  }

  async function handleFileUpload(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const created = await sadaApi.uploadCustomDocument(
        file.name.replace(/\.[^.]+$/, ""),
        file
      );
      await loadDocuments();
      selectDocument(created);
      setSuccessMsg(
        `Detected ${created.placements_json.length} form fields automatically! Follow the Urdu audio prompts to fill each box.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to upload document image");
    } finally {
      setUploading(false);
    }
  }

  function handleCanvasClick(e: MouseEvent<HTMLDivElement>) {
    if (!editCoordsMode || !currentField) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x_pct = Number(
      Math.max(0.03, Math.min(0.88, (e.clientX - rect.left) / rect.width)).toFixed(3)
    );
    const y_pct = Number(
      Math.max(0.05, Math.min(0.92, (e.clientY - rect.top) / rect.height)).toFixed(3)
    );
    updateField(currentField.id, { x_pct, y_pct });
  }

  function updateField(id: string, patch: Partial<CustomFieldPlacement>) {
    setPlacements((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  }

  async function startVoiceRecording() {
    if (!currentField) return;
    setError(null);
    setLastAttempt({
      documentId: activeDoc?.id ?? "",
      fieldId: currentField.id,
      rawTranscript: "",
      feedbackUr: "",
    });

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const audioCtx = new AudioContext();
      if (audioCtx.state === "suspended") {
        await audioCtx.resume();
}
      audioCtxRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      const processor = audioCtx.createScriptProcessor(4096, 1, 1);
      const silentGain = audioCtx.createGain();
      silentGain.gain.value = 0;

      pcmChunksRef.current = [];
      processor.onaudioprocess = (ev) => {
        const input = ev.inputBuffer.getChannelData(0);
        pcmChunksRef.current.push(new Float32Array(input));

        let sum = 0;
        for (let i = 0; i < input.length; i++) sum += Math.abs(input[i]);
        const avg = sum / input.length;
        setMicLevel(Math.min(100, Math.round(avg * 650)));
      };

      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(audioCtx.destination);
      processorRef.current = processor;
      setRecording(true);
    } catch {
      setError("Microphone permission blocked in browser. Allow mic access or type below.");
    }
  }

  async function stopVoiceRecording() {
    if (!recording || !currentField) return;
    const attemptDocumentId = activeDoc?.id ?? "";
    const attemptFieldId = currentField.id;
    setRecording(false);
    setMicLevel(0);

    const sampleRate = audioCtxRef.current?.sampleRate || 48000;
    processorRef.current?.disconnect();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    await audioCtxRef.current?.close().catch(() => {});

    const totalLen = pcmChunksRef.current.reduce((acc, arr) => acc + arr.length, 0);
    const merged = new Float32Array(totalLen);
    let offset = 0;
    for (const chunk of pcmChunksRef.current) {
      merged.set(chunk, offset);
      offset += chunk.length;
    }

    if (merged.length < sampleRate * 0.4) {
      setError("Recording was too short. Hold for 1–2 seconds while speaking, then click Stop.");
      return;
    }

    const wavBlob = encodePcmToWav(merged, sampleRate);
    if (!wavBlob) {
      setError(
        "Microphone captured 0% audio (pure silence). Check Windows Sound Settings → Input Microphone or unmute your mic."
  );
      return;
}

    setTranscribing(true);
    try {
      const res = await sadaApi.quickTranscribeUrdu(wavBlob, currentField.label);
      setLastAttempt({
        documentId: attemptDocumentId,
        fieldId: attemptFieldId,
        rawTranscript: res.raw_transcript,
        feedbackUr: res.feedback_ur,
      });

      if (res.feedback_audio_url && audioRef.current) {
        audioRef.current.src = mediaUrl(res.feedback_audio_url);
        audioRef.current.play().catch(() => {});
      }

      const finalVal = (res.english_value || res.raw_transcript || "").trim();
      if (finalVal) {
        updateField(currentField.id, {
          value: finalVal,
          status: "CONFIRMED",
        });
        if (activeStepIdx < placements.length - 1) {
          setTimeout(() => setActiveStepIdx((prev) => prev + 1), 1800);
        }
      } else {
        setError(
          "No words recognized. Check your Windows microphone input device or type the answer below."
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Voice transcription failed");
    } finally {
      setTranscribing(false);
    }
  }

  async function handleCompleteDocument() {
    if (!activeDoc) return;
    setRendering(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const updated = await sadaApi.saveAndRenderCustomDocument(
        activeDoc.id,
        docTitle,
        placements
      );
      setActiveDoc(updated);
      await loadDocuments();
      await playUrduPromptAudio("آپ کا فارم مکمل ہو گیا ہے، اب آپ پی ڈی ایف ڈاؤن لوڈ کر سکتے ہیں");
      setSuccessMsg("Form completed! All spoken answers have been stamped onto the image and PDF.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to render completed document");
    } finally {
      setRendering(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <Navbar user={user} />
      <audio ref={audioRef} className="hidden" />

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-8">
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
              <Sparkles className="h-3.5 w-3.5" />
              Hands-Free Urdu Voice Document Completion
            </div>
            <h1 className="mt-1 text-xl font-bold text-slate-900">
              Upload Any Form Picture — Guided Step-by-Step in Urdu
            </h1>
            <p className="text-xs text-slate-500">
              SadaForm automatically finds every blank field on your form, highlights it, asks the
              question in Urdu audio, and writes your answer in English.
            </p>
          </div>

          {activeDoc && (
            <button
              onClick={() => setActiveDoc(null)}
              className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              Upload Another Form ({documents.length})
            </button>
          )}
        </div>

        {error && (
          <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{successMsg}</span>
          </div>
        )}

        {!activeDoc ? (
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-5">
              <h2 className="text-base font-bold text-slate-900">1. Upload Paper Form Picture</h2>
              <p className="mt-1 text-xs text-slate-500">
                Take a photo or upload a scan of any paper form. Fields are detected automatically.
              </p>

              <label className="mt-5 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-emerald-400 bg-emerald-50/30 p-10 text-center transition hover:bg-emerald-50">
                <Upload className="h-9 w-9 text-emerald-600" />
                <span className="mt-3 text-sm font-bold text-slate-900">
                  {uploading ? "Scanning Form Fields..." : "Click to Upload Form Picture"}
                </span>
                <span className="mt-1 text-xs text-emerald-800" dir="rtl">
                  فارم کی تصویر اپ لوڈ کرنے کے لیے یہاں کلک کریں
                </span>
                <input
                  type="file"
                  accept="image/*"
                  disabled={uploading}
                  onChange={(e) => handleFileUpload(e.target.files?.[0])}
                  className="hidden"
                />
              </label>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-7">
              <h2 className="text-base font-bold text-slate-900">Previous Uploaded Forms</h2>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {documents.map((doc) => (
                  <div
                    key={doc.id}
                    className="flex flex-col justify-between rounded-xl border border-slate-200 p-4"
                  >
                    <div>
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold">
                        {doc.status}
                      </span>
                      <p className="mt-1.5 text-sm font-bold text-slate-900">{doc.title}</p>
                      <p className="text-xs text-slate-500">
                        {doc.placements_json?.length || 0} detected fields
                      </p>
                    </div>
                    <div className="mt-4 flex gap-2">
                      <button
                        onClick={() => selectDocument(doc)}
                        className="flex-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                      >
                        Open Guided Wizard
                      </button>
                      {doc.completed_pdf_path && (
                        <a
                          href={mediaUrl(doc.completed_pdf_path)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white"
                        >
                          <FileDown className="h-3.5 w-3.5" />
                          PDF
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Left 6 Cols: Live Highlighted Paper Form */}
            <div className="space-y-4 lg:col-span-6">
              <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3">
                <span className="text-xs font-bold text-slate-800">
                  Live Document Preview (Active box highlighted in green)
                </span>
                <button
                  type="button"
                  onClick={() => setEditCoordsMode((v) => !v)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                    editCoordsMode
                      ? "bg-amber-100 text-amber-900"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {editCoordsMode ? "Done Adjusting Positions" : "Adjust Box Positions"}
                </button>
              </div>

              <div
                onClick={handleCanvasClick}
                className={`relative overflow-hidden rounded-xl border border-slate-300 bg-white shadow ${
                  editCoordsMode ? "cursor-crosshair" : ""
                }`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={mediaUrl(activeDoc.original_image_path)}
                  alt={activeDoc.title}
                  className="block h-auto w-full"
                />

                {placements.map((p, idx) => {
                  const isCurrent = idx === activeStepIdx;
                  return (
                    <div
                      key={p.id}
                      onClick={(ev) => {
                        ev.stopPropagation();
                        setActiveStepIdx(idx);
                      }}
                      style={{ left: `${p.x_pct * 100}%`, top: `${p.y_pct * 100}%` }}
                      className={`absolute -translate-y-1/2 cursor-pointer rounded px-2.5 py-1 text-xs font-bold shadow transition ${
                        isCurrent
                          ? "z-20 scale-105 bg-emerald-500 text-slate-950 ring-4 ring-emerald-500/40"
                          : p.value
                          ? "z-10 border border-emerald-600 bg-emerald-50/95 text-slate-900"
                          : "z-10 border border-slate-400 bg-white/90 text-slate-500"
                      }`}
                    >
                      {p.value ? p.value : `← ${idx + 1}. ${p.label}`}
                    </div>
                  );
                })}
              </div>

              {activeDoc.completed_image_path && (
                <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <span className="text-xs font-bold text-emerald-950">
                      Final Stamped &amp; Verified Document
                    </span>
                    {activeDoc.completed_pdf_path && (
                      <a
                        href={mediaUrl(activeDoc.completed_pdf_path)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                      >
                        <FileDown className="h-4 w-4" />
                        Download Official PDF
                      </a>
                    )}
                  </div>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`${mediaUrl(activeDoc.completed_image_path)}?t=${Date.now()}`}
                    alt="Completed Form"
                    className="w-full rounded-lg border border-emerald-200"
                  />
                </div>
              )}
            </div>

            {/* Right 6 Cols: Large Citizen-Friendly Urdu Voice Assistant Card */}
            <div className="space-y-4 lg:col-span-6">
              {currentField && (
                <div className="rounded-2xl border-2 border-slate-900 bg-white p-6 shadow-md">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                    <span className="rounded-full bg-slate-900 px-3 py-1 font-mono text-xs font-bold text-white">
                      Step {activeStepIdx + 1} of {placements.length}
                    </span>
                    <button
                      type="button"
                      disabled={playingAudio}
                      onClick={() => playUrduPromptAudio(currentField.prompt_ur)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50"
                    >
                      <Volume2 className="h-4 w-4 text-emerald-600" />
                      {playingAudio ? "Playing Urdu..." : "سوال دوبارہ سنیں (Replay Question)"}
                    </button>
                  </div>

                  {/* Large Urdu Question */}
                  <div className="my-5 rounded-xl bg-emerald-50 p-5 text-right" dir="rtl">
                    <p className="text-xs font-semibold text-emerald-700">
                      خانہ #{activeStepIdx + 1}: {currentField.label}
                    </p>
                    <p className="mt-2 text-2xl font-bold leading-relaxed text-slate-900">
                      {currentField.prompt_ur}
                    </p>
                  </div>

                  {/* Big Speak / Stop Button + Live Mic Level Bar */}
                  <div className="space-y-3">
                    {transcribing ? (
                      <div className="flex w-full items-center justify-center gap-3 rounded-xl bg-slate-800 px-6 py-4 text-base font-bold text-white">
                        <Loader2 className="h-6 w-6 animate-spin text-emerald-400" />
                        Transcribing Urdu Speech...
                      </div>
                    ) : !recording ? (
                      <button
                        type="button"
                        onClick={startVoiceRecording}
                        className="flex w-full items-center justify-center gap-3 rounded-xl bg-emerald-600 px-6 py-4 text-base font-bold text-white shadow hover:bg-emerald-700"
                      >
                        <Mic className="h-6 w-6" />
                        بولنے کے لیے دبائیں (Speak Answer in Urdu)
                      </button>
                    ) : (
                      <div className="space-y-2">
                        <button
                          type="button"
                          onClick={stopVoiceRecording}
                          className="flex w-full items-center justify-center gap-3 rounded-xl bg-red-600 px-6 py-4 text-base font-bold text-white shadow hover:bg-red-700"
                        >
                          <Square className="h-6 w-6" />
                          بولنے کے بعد یہاں دبائیں (Stop &amp; Fill Box)
                        </button>
                        <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                          <div
                            style={{ width: `${Math.max(8, micLevel)}%` }}
                            className="h-full bg-emerald-500 transition-all duration-75"
                          />
                        </div>
                        <p className="text-center text-[11px] font-medium text-slate-500">
                          Microphone active — speak clearly, then click the red button above
                        </p>
                      </div>
                    )}

                    {(lastRawTranscript || lastFeedbackUr) && (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                        {lastRawTranscript && (
                          <p className="text-slate-600">
                            Whisper Heard:{" "}
                            <strong className="text-slate-900">{lastRawTranscript}</strong>
                          </p>
                        )}
                        {lastFeedbackUr && (
                          <p
                            className="mt-1 text-right text-sm font-semibold text-emerald-800"
                            dir="rtl"
                          >
                            {lastFeedbackUr}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Direct Verified English Value Box */}
                    <div className="pt-2">
                      <label className="block text-xs font-semibold text-slate-600">
                        Filled English Value (Auto-filled from Urdu voice or editable):
                      </label>
                      <input
                        type="text"
                        value={currentField.value}
                        onChange={(e) =>
                          updateField(currentField.id, {
                            value: e.target.value,
                            status: "CONFIRMED",
                          })
                        }
                        placeholder="Answer appears here automatically..."
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 font-mono text-sm font-bold text-slate-900 focus:border-slate-900 focus:outline-none"
                      />
                    </div>

                    {/* Step Navigation */}
                    <div className="flex items-center justify-between pt-2">
                      <button
                        type="button"
                        disabled={activeStepIdx === 0}
                        onClick={() => setActiveStepIdx((i) => Math.max(0, i - 1))}
                        className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 disabled:opacity-40"
                      >
                        ← Previous Field
                      </button>
                      <button
                        type="button"
                        disabled={activeStepIdx >= placements.length - 1}
                        onClick={() =>
                          setActiveStepIdx((i) => Math.min(placements.length - 1, i + 1))
                        }
                        className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white disabled:opacity-40"
                      >
                        Next Field →
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Summary Checklist & Final PDF Button */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    All Form Fields ({placements.filter((p) => p.value).length} /{" "}
                    {placements.length} Filled)
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      setPlacements((prev) => [
                        ...prev,
                        {
                          id: `f_${Date.now().toString(36)}`,
                          label: `Extra Field ${prev.length + 1}`,
                          prompt_ur: "براہ کرم اضافی معلومات بتائیں",
                          x_pct: 0.2,
                          y_pct: 0.88,
                          value: "",
                          status: "PENDING",
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Field
                  </button>
                </div>

                <div className="space-y-1.5">
                  {placements.map((p, idx) => (
                    <div
                      key={p.id}
                      onClick={() => setActiveStepIdx(idx)}
                      className={`flex cursor-pointer items-center justify-between rounded-lg border px-3 py-2 text-xs ${
                        idx === activeStepIdx
                          ? "border-slate-900 bg-slate-50 font-bold"
                          : "border-slate-100 hover:bg-slate-50"
                      }`}
                    >
                      <span>
                        {idx + 1}. {p.label}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-emerald-700">{p.value || "Empty"}</span>
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            setPlacements((prev) => prev.filter((item) => item.id !== p.id));
                          }}
                          className="text-slate-400 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleCompleteDocument}
                  disabled={rendering || placements.length === 0}
                  className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  <Sparkles className="h-4 w-4 text-emerald-400" />
                  {rendering
                    ? "Generating Completed Form & PDF..."
                    : "Finish & Generate Completed Form PDF"}
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
