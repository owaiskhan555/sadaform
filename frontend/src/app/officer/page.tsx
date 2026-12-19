"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FileDown,
  FileImage,
  Filter,
  RefreshCw,
  Search,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { Navbar } from "@/components/Navbar";
import { getStoredUser, mediaUrl, sadaApi } from "@/lib/api";
import { CustomDocument, FormTemplate, Submission, User } from "@/types/sadaform";

type StatusFilter = "ALL" | "ESCALATED" | "SUBMITTED" | "APPROVED" | "REJECTED";

export default function OfficerPage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [activeTab, setActiveTab] = useState<"SUBMISSIONS" | "DOCUMENTS">("SUBMISSIONS");

  // Structured Submissions State
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [templates, setTemplates] = useState<FormTemplate[]>([]);
  const [selectedSub, setSelectedSub] = useState<Submission | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [corrections, setCorrections] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState("");
  const [processing, setProcessing] = useState(false);

  // Physical Documents State
  const [customDocs, setCustomDocs] = useState<CustomDocument[]>([]);
  const [selectedDoc, setSelectedDoc] = useState<CustomDocument | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadWorkspaceData = useCallback(async () => {
    setError(null);
    try {
      const [subs, tpls, docs] = await Promise.all([
        sadaApi.listSubmissions(),
        sadaApi.getTemplates(),
        sadaApi.listCustomDocuments(),
      ]);
      // Prioritize ESCALATED submissions at the top of the queue
      const sorted = [...subs].sort((a, b) => {
        if (a.status === "ESCALATED" && b.status !== "ESCALATED") return -1;
        if (b.status === "ESCALATED" && a.status !== "ESCALATED") return 1;
        return 0;
      });
      setSubmissions(sorted);
      setTemplates(tpls);
      setCustomDocs(docs);
      if (docs.length > 0) {
        setSelectedDoc((current) => current ?? docs[0]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load officer workstation data");
    }
  }, []);

  useEffect(() => {
    const stored = getStoredUser();
    if (!stored || (stored.role !== "OFFICER" && stored.role !== "ADMIN")) {
      router.push("/");
      return;
    }
    queueMicrotask(() => {
      setUser(stored);
      void loadWorkspaceData();
    });
  }, [router, loadWorkspaceData]);

  function openSubmission(sub: Submission) {
    setSelectedSub(sub);
    const initial: Record<string, string> = {};
    sub.responses.forEach((r) => {
      if (r.normalized_value) initial[r.field_id] = r.normalized_value;
    });
    setCorrections(initial);
    setNotes("");
    setError(null);
    setSuccessMsg(null);
  }

  async function handleDecision(decision: "APPROVED" | "REJECTED") {
    if (!selectedSub) return;
    setProcessing(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const updated = await sadaApi.reviewSubmission(
        selectedSub.id,
        decision,
        corrections,
        notes
      );
      setSelectedSub(updated);
      setSuccessMsg(
        decision === "APPROVED"
          ? "Submission approved and official SHA-256 English PDF generated."
          : "Submission marked as REJECTED in audit log."
      );
      await loadWorkspaceData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to record decision");
    } finally {
      setProcessing(false);
    }
  }

  const templateMap = new Map(templates.map((t) => [t.id, t]));

  const filteredSubmissions = submissions.filter((sub) => {
    const matchesStatus = statusFilter === "ALL" || sub.status === statusFilter;
    const matchesSearch =
      !searchQuery.trim() ||
      sub.id.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (templateMap.get(sub.template_id)?.title_en || "")
        .toLowerCase()
        .includes(searchQuery.toLowerCase());
    return matchesStatus && matchesSearch;
  });

  const escalatedCount = submissions.filter((s) => s.status === "ESCALATED").length;
  const submittedCount = submissions.filter((s) => s.status === "SUBMITTED").length;
  const approvedCount = submissions.filter((s) => s.status === "APPROVED").length;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <Navbar user={user} />

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-8">
        {/* Top Header & Refresh */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              Officer Governance &amp; Verification Workstation
            </h1>
            <p className="text-xs text-slate-500">
              Audit escalated voice fields, play raw applicant recordings, verify physical forms,
              and authorize official English PDFs.
            </p>
          </div>

          <button
            type="button"
            onClick={loadWorkspaceData}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh Queue
          </button>
        </div>

        {/* Live Queue Telemetry Cards */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-[11px] font-medium text-slate-500">Total Submissions</p>
            <p className="mt-1 font-mono text-2xl font-bold text-slate-900">{submissions.length}</p>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 shadow-sm">
            <p className="text-[11px] font-semibold text-amber-800">Escalated (Action Needed)</p>
            <p className="mt-1 font-mono text-2xl font-bold text-amber-900">{escalatedCount}</p>
          </div>
          <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-4 shadow-sm">
            <p className="text-[11px] font-semibold text-sky-800">Auto-Submitted</p>
            <p className="mt-1 font-mono text-2xl font-bold text-sky-900">{submittedCount}</p>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 shadow-sm">
            <p className="text-[11px] font-semibold text-emerald-800">Officer Approved</p>
            <p className="mt-1 font-mono text-2xl font-bold text-emerald-900">{approvedCount}</p>
          </div>
        </div>

        {/* Mode Switcher */}
        <div className="flex gap-2 border-b border-slate-200 pb-3">
          <button
            type="button"
            onClick={() => setActiveTab("SUBMISSIONS")}
            className={`rounded-lg px-4 py-2 text-xs font-semibold transition ${
              activeTab === "SUBMISSIONS"
                ? "bg-slate-900 text-white"
                : "bg-white text-slate-600 hover:bg-slate-100"
            }`}
          >
            Structured Voice Submissions ({submissions.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("DOCUMENTS")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition ${
              activeTab === "DOCUMENTS"
                ? "bg-slate-900 text-white"
                : "bg-white text-slate-600 hover:bg-slate-100"
            }`}
          >
            <FileImage className="h-3.5 w-3.5" />
            Completed Physical Paper Forms ({customDocs.length})
          </button>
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

        {activeTab === "SUBMISSIONS" ? (
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Left 5 Cols: Filterable Queue */}
            <div className="space-y-3 lg:col-span-5">
              <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3.5">
                <div className="relative">
                  <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter by Submission ID or form title..."
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <Filter className="mr-1 h-3.5 w-3.5 text-slate-400" />
                  {(["ALL", "ESCALATED", "SUBMITTED", "APPROVED", "REJECTED"] as StatusFilter[]).map(
                    (st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setStatusFilter(st)}
                        className={`rounded-md px-2 py-1 font-mono text-[10px] font-semibold transition ${
                          statusFilter === st
                            ? "bg-slate-900 text-white"
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                        }`}
                      >
                        {st}
                      </button>
                    )
                  )}
                </div>
              </div>

              <div className="max-h-160 space-y-2.5 overflow-y-auto pr-1">
                {filteredSubmissions.length === 0 && (
                  <div className="rounded-xl border border-slate-200 bg-white p-5 text-xs text-slate-400">
                    No matching submissions found.
                  </div>
                )}
                {filteredSubmissions.map((sub) => {
                  const isSelected = selectedSub?.id === sub.id;
                  const escalatedFields = sub.responses.filter(
                    (r) => r.status === "ESCALATED"
                  ).length;

                  return (
                    <button
                      key={sub.id}
                      onClick={() => openSubmission(sub)}
                      className={`w-full rounded-xl border p-4 text-left transition ${
                        isSelected
                          ? "border-slate-900 bg-white shadow-sm ring-1 ring-slate-900"
                          : "border-slate-200 bg-white/90 hover:border-slate-300"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs font-bold text-slate-900">
                          #{sub.id.slice(0, 8)}
                        </span>
                        <span
                          className={`rounded px-2 py-0.5 font-mono text-[10px] font-semibold ${
                            sub.status === "ESCALATED"
                              ? "bg-amber-100 text-amber-800"
                              : sub.status === "APPROVED"
                              ? "bg-emerald-100 text-emerald-800"
                              : sub.status === "REJECTED"
                              ? "bg-red-100 text-red-800"
                              : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          {sub.status}
                        </span>
                      </div>
                      <p className="mt-1 text-xs font-semibold text-slate-800">
                        {templateMap.get(sub.template_id)?.title_en || "Application Form"}
                      </p>
                      <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
                        <span className="font-mono">
                          {new Date(sub.created_at).toLocaleString()}
                        </span>
                        {escalatedFields > 0 && (
                          <span className="font-semibold text-amber-700">
                            {escalatedFields} escalated field(s)
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Right 7 Cols: Audio Forensics, Override Controls & Inline PDF Viewer */}
            <div className="lg:col-span-7">
              {!selectedSub ? (
                <div className="flex h-80 items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white text-xs text-slate-400">
                  Select a submission from the queue to inspect audio logs and verify fields.
                </div>
              ) : (
                <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
                    <div>
                      <h2 className="text-base font-bold text-slate-900">
                        Case #{selectedSub.id.slice(0, 8)} —{" "}
                        {templateMap.get(selectedSub.template_id)?.title_en}
                      </h2>
                      <p className="text-xs text-slate-500">
                        Status: <strong className="font-mono">{selectedSub.status}</strong>
                      </p>
                    </div>
                    {selectedSub.pdf_path && (
                      <a
                        href={mediaUrl(selectedSub.pdf_path)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                      >
                        <FileDown className="h-4 w-4" />
                        Download Official PDF
                      </a>
                    )}
                  </div>

                  <div className="space-y-4">
                    {selectedSub.responses.map((resp) => {
                      const tpl = templateMap.get(selectedSub.template_id);
                      const fieldDef = tpl?.fields.find((f) => f.id === resp.field_id);
                      const isEscalated = resp.status === "ESCALATED";

                      return (
                        <div
                          key={resp.id}
                          className={`rounded-lg border p-4 ${
                            isEscalated
                              ? "border-amber-300 bg-amber-50/70"
                              : "border-slate-200 bg-slate-50"
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              {isEscalated && <ShieldAlert className="h-4 w-4 text-amber-600" />}
                              <span className="text-xs font-bold text-slate-900">
                                {fieldDef?.label_en || resp.field_id}
                              </span>
                            </div>
                            <span className="rounded bg-white px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700 ring-1 ring-slate-200">
                              {resp.status} • Attempts: {resp.attempt_count}/2
                            </span>
                          </div>

                          <p className="mt-1.5 text-xs text-slate-600">
                            Raw Speech / OCR Transcript:{" "}
                            <span className="font-semibold text-slate-900">
                              {resp.raw_transcript || "No speech captured"}
                            </span>
                          </p>

                          {resp.audio_path && (
                            <div className="mt-2.5 rounded-md border border-slate-200 bg-white p-2">
                              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                Applicant Audio Evidence
                              </p>
                              <audio
                                controls
                                src={mediaUrl(resp.audio_path)}
                                className="h-8 w-full"
                              />
                            </div>
                          )}

                          <div className="mt-3">
                            <label className="block text-[11px] font-semibold text-slate-700">
                              Verified / Officer-Corrected English Value
                            </label>
                            <input
                              type="text"
                              value={corrections[resp.field_id] || ""}
                              onChange={(e) =>
                                setCorrections((prev) => ({
                                  ...prev,
                                  [resp.field_id]: e.target.value,
                                }))
                              }
                              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Officer Verification Notes (Recorded in Audit Log)
                    </label>
                    <input
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="e.g. Verified CNIC digits against applicant audio recording..."
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-100 pt-4">
                    <button
                      type="button"
                      onClick={() => handleDecision("REJECTED")}
                      disabled={processing}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
                    >
                      <XCircle className="h-4 w-4" />
                      Reject Application
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDecision("APPROVED")}
                      disabled={processing}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      Approve &amp; Stamp Official PDF
                    </button>
                  </div>

                  {/* Inline Embedded PDF Viewer */}
                  {selectedSub.pdf_path && (
                    <div className="space-y-2 border-t border-slate-200 pt-4">
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                          <Eye className="h-4 w-4 text-emerald-600" />
                          Live Stamped PDF Document Preview
                        </span>
                        <span className="font-mono text-[11px] text-slate-400">
                          SHA-256 Tamper-Evident Output
                        </span>
                      </div>
                      <iframe
                        src={`${mediaUrl(selectedSub.pdf_path)}#toolbar=0`}
                        title="Official SadaForm PDF Preview"
                        className="h-115 w-full rounded-lg border border-slate-300 bg-slate-100"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        ) : (
          /* Completed Physical Paper Forms Audit View */
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="space-y-3 lg:col-span-4">
              {customDocs.length === 0 && (
                <div className="rounded-xl border border-slate-200 bg-white p-5 text-xs text-slate-400">
                  No physical documents uploaded yet.
                </div>
              )}
              {customDocs.map((doc) => (
                <button
                  key={doc.id}
                  onClick={() => setSelectedDoc(doc)}
                  className={`w-full rounded-xl border p-4 text-left transition ${
                    selectedDoc?.id === doc.id
                      ? "border-slate-900 bg-white shadow-sm"
                      : "border-slate-200 bg-white/80 hover:border-slate-300"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-bold">#{doc.id.slice(0, 8)}</span>
                    <span className="rounded bg-emerald-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-800">
                      {doc.status}
                    </span>
                  </div>
                  <p className="mt-1 text-xs font-semibold text-slate-900">{doc.title}</p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {doc.placements_json?.length || 0} mapped fields
                  </p>
                </button>
              ))}
            </div>

            <div className="lg:col-span-8">
              {selectedDoc ? (
                <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <div>
                      <h2 className="text-base font-bold text-slate-900">{selectedDoc.title}</h2>
                      <p className="font-mono text-xs text-slate-500">ID: {selectedDoc.id}</p>
                    </div>
                    {selectedDoc.completed_pdf_path && (
                      <a
                        href={mediaUrl(selectedDoc.completed_pdf_path)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                      >
                        <FileDown className="h-4 w-4" />
                        Download Completed PDF
                      </a>
                    )}
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    <div>
                      <p className="mb-1.5 text-xs font-semibold text-slate-600">
                        Original Uploaded Scan
                      </p>
                      <Image
                        src={mediaUrl(selectedDoc.original_image_path)}
                        alt="Original Scan"
                        width={1200}
                        height={1600}
                        className="w-full rounded-lg border border-slate-200"
                      />
                    </div>
                    <div>
                      <p className="mb-1.5 text-xs font-semibold text-emerald-700">
                        Voice-Completed &amp; Stamped Output
                      </p>
                      {selectedDoc.completed_image_path ? (
                        <Image
                          src={mediaUrl(selectedDoc.completed_image_path)}
                          alt="Completed Output"
                          width={1200}
                          height={1600}
                          className="w-full rounded-lg border border-emerald-300"
                        />
                      ) : (
                        <div className="flex h-48 items-center justify-center rounded-lg border border-dashed border-slate-300 text-xs text-slate-400">
                          Not rendered yet
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white text-xs text-slate-400">
                  Select a document on the left to inspect.
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
