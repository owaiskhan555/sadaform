"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FileDown,
  FileScan,
  Mic,
  Play,
  ScanText,
  Send,
  Square,
  Volume2,
} from "lucide-react";
import { Navbar } from "@/components/Navbar";
import { getStoredToken, getStoredUser, mediaUrl, sadaApi } from "@/lib/api";
import {
  FormField,
  FormTemplate,
  Submission,
  User,
  VoiceAttemptResult,
} from "@/types/sadaform";

export default function ApplicantPage() {
  const [user, setUser] = useState<User | null>(null);
  const [templates, setTemplates] = useState<FormTemplate[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [activeSub, setActiveSub] = useState<Submission | null>(null);
  const [activeFieldIdx, setActiveFieldIdx] = useState(0);

  // Audio & OCR states
  const [recording, setRecording] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [scanningOcr, setScanningOcr] = useState(false);
  const [ocrBanner, setOcrBanner] = useState<string | null>(null);
  const [promptAudioUrl, setPromptAudioUrl] = useState<string>("");
  const [lastResult, setLastResult] = useState<VoiceAttemptResult | null>(null);
  const [fallbackInput, setFallbackInput] = useState("");
  const [error, setError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);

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
        await loadInitialData();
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

  async function loadInitialData() {
    try {
      const [tplList, subList] = await Promise.all([
        sadaApi.getTemplates(),
        sadaApi.listSubmissions(),
      ]);
      setTemplates(tplList);
      setSubmissions(subList);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load form data");
    }
  }

  const activeTemplate = templates.find((t) => t.id === activeSub?.template_id) || templates[0];
  const fields: FormField[] = activeTemplate?.fields || [];
  const currentField: FormField | undefined = fields[activeFieldIdx];
  const currentResponse = activeSub?.responses.find((r) => r.field_id === currentField?.id);

  useEffect(() => {
    if (!activeSub || !currentField) return;

    sadaApi
      .getPromptAudio(currentField.id)
      .then((res) => {
        const fullUrl = mediaUrl(res.audio_url);
        setPromptAudioUrl(fullUrl);
        if (audioPlayerRef.current && fullUrl) {
          audioPlayerRef.current.src = fullUrl;
          audioPlayerRef.current.play().catch(() => {});
        }
      })
      .catch(() => {});
  }, [activeSub, currentField]);

  async function handleStartNew(templateId: string) {
    setError(null);
    setOcrBanner(null);
    setLastResult(null);
    setFallbackInput("");
    setProcessing(true);
    try {
      const created = await sadaApi.startSubmission(templateId);
      setActiveSub(created);
      setActiveFieldIdx(0);
      await loadInitialData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start submission");
    } finally {
      setProcessing(false);
    }
  }

  async function handleOcrDocumentUpload(file: File | undefined) {
    if (!file || !activeSub) return;
    setScanningOcr(true);
    setError(null);
    setOcrBanner(null);
    try {
      const res = await sadaApi.ocrAutofillSubmission(activeSub.id, file);
      setActiveSub(res.submission);
      if (res.updated_fields.length > 0) {
        setOcrBanner(
          `OCR Auto-Filled ${res.updated_fields.length} field(s): ${res.updated_fields.join(
            ", "
          )}. Review and click Confirm on each field below.`
        );
      } else {
        setOcrBanner(
          "Document image attached. No standard CNIC/Phone patterns detected automatically—continue filling via Urdu voice."
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "OCR scan failed");
    } finally {
      setScanningOcr(false);
    }
  }

  async function startRecording() {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: "audio/webm" });
        await uploadVoiceBlob(blob);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setError("Microphone access denied or unavailable. Use the text/Urdu input box below.");
    }
  }

  function stopRecording() {
    if (mediaRecorderRef.current && recording) {
      mediaRecorderRef.current.stop();
      setRecording(false);
    }
  }

  async function uploadVoiceBlob(blob: Blob) {
    if (!activeSub || !currentField) return;
    setProcessing(true);
    setError(null);
    try {
      const res = await sadaApi.submitVoiceAttempt(activeSub.id, currentField.id, blob);
      await handleAttemptResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Voice transcription failed");
    } finally {
      setProcessing(false);
    }
  }

  async function handleFallbackSubmit() {
    if (!activeSub || !currentField || !fallbackInput.trim()) return;
    setProcessing(true);
    setError(null);
    try {
      const res = await sadaApi.submitTextAttempt(
        activeSub.id,
        currentField.id,
        fallbackInput.trim()
      );
      await handleAttemptResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Validation failed");
    } finally {
      setProcessing(false);
    }
  }

  async function handleAttemptResult(res: VoiceAttemptResult) {
    setLastResult(res);
    if (audioPlayerRef.current && res.feedback_audio_url) {
      audioPlayerRef.current.src = mediaUrl(res.feedback_audio_url);
      audioPlayerRef.current.play().catch(() => {});
    }
    if (activeSub) {
      const refreshed = await sadaApi.getSubmission(activeSub.id);
      setActiveSub(refreshed);
    }
  }

  async function handleConfirmField() {
    if (!activeSub || !currentField) return;
    setProcessing(true);
    try {
      await sadaApi.confirmField(activeSub.id, currentField.id);
      const refreshed = await sadaApi.getSubmission(activeSub.id);
      setActiveSub(refreshed);
      setLastResult(null);
      setFallbackInput("");
      if (activeFieldIdx < fields.length - 1) {
        setActiveFieldIdx((prev) => prev + 1);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Confirmation failed");
    } finally {
      setProcessing(false);
    }
  }

  async function handleFinalize() {
    if (!activeSub) return;
    setProcessing(true);
    setError(null);
    try {
      const finalized = await sadaApi.finalizeSubmission(activeSub.id);
      setActiveSub(finalized);
      await loadInitialData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Cannot finalize submission yet");
    } finally {
      setProcessing(false);
    }
  }

  const allResolved =
    activeSub &&
    activeSub.responses.length > 0 &&
    activeSub.responses.every((r) => r.status === "CONFIRMED" || r.status === "ESCALATED");

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <Navbar user={user} />
      <audio ref={audioPlayerRef} className="hidden" />

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">
        {error && (
          <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
            <span>{error}</span>
          </div>
        )}

        {!activeSub ? (
          <div className="space-y-6">
            {/* Quick Banner to Document Picture Studio */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-slate-900 p-5 text-white shadow-sm">
              <div className="flex items-start gap-3">
                <div className="rounded-lg bg-emerald-500/20 p-2.5 text-emerald-400">
                  <FileScan className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-sm font-bold">
                    Have a Picture of a Physical Paper Form?
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-300">
                    Upload any scanned form photo, click where text goes, speak in Urdu, and download
                    the completed document image &amp; PDF.
                  </p>
                </div>
              </div>
              <Link
                href="/document-studio"
                className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
              >
                Open Document Picture Studio
              </Link>
            </div>

            <div className="grid gap-6 md:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
                <h2 className="text-base font-bold text-slate-900">Start Structured Voice Form</h2>
                <p className="mt-1 text-xs text-slate-500">
                  Select an official template with Urdu audio guidance and regex verification.
                </p>
                <div className="mt-4 space-y-3">
                  {templates.map((tpl) => (
                    <div
                      key={tpl.id}
                      className="flex items-center justify-between rounded-lg border border-slate-200 p-4"
                    >
                      <div>
                        <p className="text-sm font-semibold text-slate-900">{tpl.title_en}</p>
                        <p className="mt-0.5 text-sm text-emerald-700" dir="rtl">
                          {tpl.title_ur}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">{tpl.fields.length} fields</p>
                      </div>
                      <button
                        onClick={() => handleStartNew(tpl.id)}
                        disabled={processing}
                        className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800"
                      >
                        Begin
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
                <h2 className="text-base font-bold text-slate-900">Your Submissions</h2>
                <p className="mt-1 text-xs text-slate-500">
                  Resume drafts, check escalation status, or download verified English PDFs.
                </p>
                <div className="mt-4 space-y-2.5">
                  {submissions.length === 0 && (
                    <p className="text-xs text-slate-400">No submissions yet.</p>
                  )}
                  {submissions.map((sub) => (
                    <div
                      key={sub.id}
                      className="flex items-center justify-between rounded-lg border border-slate-200 p-3 text-xs"
                    >
                      <div>
                        <p className="font-mono font-semibold text-slate-800">
                          #{sub.id.slice(0, 8)}
                        </p>
                        <span className="mt-1 inline-block rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold">
                          {sub.status}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        {sub.pdf_path ? (
                          <a
                            href={mediaUrl(sub.pdf_path)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded bg-emerald-600 px-3 py-1.5 font-medium text-white hover:bg-emerald-700"
                          >
                            <FileDown className="h-3.5 w-3.5" />
                            PDF
                          </a>
                        ) : (
                          <button
                            onClick={() => {
                              setActiveSub(sub);
                              setActiveFieldIdx(0);
                            }}
                            className="rounded border border-slate-300 px-3 py-1.5 font-medium hover:bg-slate-100"
                          >
                            Open
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* Active Voice + Smart OCR Wizard */
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-sm">
              <div>
                <p className="text-xs text-slate-500">
                  Submission <span className="font-mono">#{activeSub.id.slice(0, 8)}</span>
                </p>
                <h1 className="text-lg font-bold text-slate-900">{activeTemplate?.title_en}</h1>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {/* Smart ID / Document OCR Auto-Fill Upload Button */}
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100">
                  <ScanText className="h-4 w-4 text-emerald-600" />
                  {scanningOcr ? "Scanning Document..." : "Auto-Fill from ID / Doc Photo"}
                  <input
                    type="file"
                    accept="image/*"
                    disabled={scanningOcr}
                    onChange={(e) => handleOcrDocumentUpload(e.target.files?.[0])}
                    className="hidden"
                  />
                </label>

                <span className="rounded-md bg-slate-100 px-2.5 py-1 font-mono text-xs font-semibold">
                  {activeSub.status}
                </span>
                <button
                  onClick={() => setActiveSub(null)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium hover:bg-slate-100"
                >
                  Back to List
                </button>
              </div>
            </div>

            {ocrBanner && (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                <ScanText className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>{ocrBanner}</span>
              </div>
            )}

            {/* Stepper Pills */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {fields.map((f, idx) => {
                const resp = activeSub.responses.find((r) => r.field_id === f.id);
                const isCurrent = idx === activeFieldIdx;
                return (
                  <button
                    key={f.id}
                    onClick={() => setActiveFieldIdx(idx)}
                    className={`rounded-lg border p-3 text-left transition ${
                      isCurrent
                        ? "border-slate-900 bg-white shadow-sm"
                        : "border-slate-200 bg-white/70 hover:bg-white"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[11px] font-semibold text-slate-500">
                        Step {f.field_order}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                          resp?.status === "CONFIRMED"
                            ? "bg-emerald-100 text-emerald-800"
                            : resp?.status === "ESCALATED"
                            ? "bg-amber-100 text-amber-800"
                            : resp?.status === "AWAITING_CONFIRMATION"
                            ? "bg-sky-100 text-sky-800"
                            : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {resp?.status || "PENDING"}
                      </span>
                    </div>
                    <p className="mt-1 truncate text-xs font-semibold text-slate-900">
                      {f.label_en}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Active Field Card */}
            {currentField && currentResponse && (
              <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                  <div>
                    <span className="font-mono text-xs text-slate-500">
                      Field {currentField.field_order} of {fields.length} • Regex:{" "}
                      {currentField.validation_regex}
                    </span>
                    <h2 className="mt-1 text-lg font-bold text-slate-900">
                      {currentField.label_en}
                    </h2>
                    <p className="mt-2 text-lg font-medium text-emerald-800" dir="rtl">
                      {currentField.prompt_ur}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (audioPlayerRef.current && promptAudioUrl) {
                        audioPlayerRef.current.src = promptAudioUrl;
                        audioPlayerRef.current.play().catch(() => {});
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    <Volume2 className="h-4 w-4 text-emerald-600" />
                    Replay Urdu Prompt
                  </button>
                </div>

                {currentResponse.status === "ESCALATED" ? (
                  <div className="mt-5 rounded-lg border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900">
                    <p className="font-semibold">
                      Field Escalated After 2 Failed Validation Attempts
                    </p>
                    <p className="mt-1">
                      Voice input is locked for this field. Proceed to the remaining fields and
                      finalize so a Review Officer can verify your audio recording.
                    </p>
                  </div>
                ) : currentResponse.status === "CONFIRMED" ? (
                  <div className="mt-5 flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      <span>
                        Confirmed Value:{" "}
                        <strong className="font-mono">{currentResponse.normalized_value}</strong>
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="mt-5 space-y-5">
                    <div className="flex flex-wrap items-center gap-3">
                      {!recording ? (
                        <button
                          type="button"
                          onClick={startRecording}
                          disabled={processing}
                          className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                        >
                          <Mic className="h-4 w-4 text-emerald-400" />
                          {processing ? "Processing Speech..." : "Record Urdu Answer"}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={stopRecording}
                          className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-xs font-medium text-white hover:bg-red-700"
                        >
                          <Square className="h-4 w-4" />
                          Stop &amp; Transcribe
                        </button>
                      )}

                      <span className="font-mono text-xs text-slate-500">
                        Attempts used: {currentResponse.attempt_count} / 2
                      </span>
                    </div>

                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                      <label className="block text-[11px] font-medium text-slate-600">
                        Direct / Simulated Urdu Transcript Input (e.g.{" "}
                        <span className="font-mono">۴۲۱۰۱ ۱۲۳۴۵۶۷ ۱</span> or{" "}
                        <span className="font-mono">Owais Khan</span>)
                      </label>
                      <div className="mt-2 flex gap-2">
                        <input
                          type="text"
                          value={fallbackInput}
                          onChange={(e) => setFallbackInput(e.target.value)}
                          placeholder="Speak above or type Urdu/English value to validate..."
                          className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={handleFallbackSubmit}
                          disabled={processing || !fallbackInput.trim()}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50"
                        >
                          <Send className="h-3.5 w-3.5" />
                          Validate
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {(lastResult || currentResponse.normalized_value) && (
                  <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-4">
                    <div className="grid gap-2 text-xs sm:grid-cols-2">
                      <div>
                        <span className="text-slate-500">Source / Raw Transcript:</span>
                        <p className="font-medium text-slate-900">
                          {currentResponse.raw_transcript || "—"}
                        </p>
                      </div>
                      <div>
                        <span className="text-slate-500">Normalized English Value:</span>
                        <p className="font-mono font-semibold text-slate-900">
                          {currentResponse.normalized_value || "—"}
                        </p>
                      </div>
                    </div>

                    {lastResult && (
                      <div className="mt-3 flex items-center justify-between border-t border-slate-200 pt-3">
                        <p className="text-sm font-medium text-slate-800" dir="rtl">
                          {lastResult.feedback_ur}
                        </p>
                        {lastResult.feedback_audio_url && (
                          <button
                            type="button"
                            onClick={() => {
                              if (audioPlayerRef.current) {
                                audioPlayerRef.current.src = mediaUrl(
                                  lastResult.feedback_audio_url
                                );
                                audioPlayerRef.current.play().catch(() => {});
                              }
                            }}
                            className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline"
                          >
                            <Play className="h-3.5 w-3.5" />
                            Play Read-Back
                          </button>
                        )}
                      </div>
                    )}

                    {currentResponse.status === "AWAITING_CONFIRMATION" && (
                      <div className="mt-4 flex justify-end">
                        <button
                          type="button"
                          onClick={handleConfirmField}
                          disabled={processing}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-700"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          Confirm Value &amp; Next Field
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5">
              <div className="text-xs text-slate-600">
                {allResolved
                  ? "All fields are resolved. Ready to finalize submission."
                  : "Confirm or resolve all fields above to unlock final submission."}
              </div>

              <div className="flex items-center gap-3">
                {activeSub.pdf_path ? (
                  <a
                    href={mediaUrl(activeSub.pdf_path)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-medium text-white hover:bg-emerald-700"
                  >
                    <FileDown className="h-4 w-4" />
                    Download Official English PDF
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={handleFinalize}
                    disabled={!allResolved || processing}
                    className="rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-40"
                  >
                    Finalize &amp; Generate PDF
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
