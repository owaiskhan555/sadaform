"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Database,
  Download,
  FileText,
  History,
  Plus,
  Search,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { Navbar } from "@/components/Navbar";
import { getStoredUser, sadaApi } from "@/lib/api";
import {
  AdminFieldCreate,
  AdminStats,
  AuditLog,
  FormTemplate,
  User,
  UserRole,
} from "@/types/sadaform";

const REGEX_PRESETS = [
  { label: "Pakistani CNIC", regex: "^\\d{5}-\\d{7}-\\d{1}$" },
  { label: "Mobile (03XXXXXXXXX)", regex: "^03\\d{9}$" },
  { label: "ISO Date (YYYY-MM-DD)", regex: "^\\d{4}-\\d{2}-\\d{2}$" },
  { label: "Full Name (Letters)", regex: "^[A-Za-z\\s]{3,60}$" },
  { label: "General Text / Address", regex: "^.{3,120}$" },
];

export default function AdminPage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [activeTab, setActiveTab] = useState<"TEMPLATES" | "USERS" | "AUDIT">("TEMPLATES");

  const [stats, setStats] = useState<AdminStats | null>(null);
  const [templates, setTemplates] = useState<FormTemplate[]>([]);
  const [usersList, setUsersList] = useState<User[]>([]);
  const [logs, setLogs] = useState<AuditLog[]>([]);

  // Template Builder State
  const [newTitleEn, setNewTitleEn] = useState("");
  const [newTitleUr, setNewTitleUr] = useState("");
  const [newFields, setNewFields] = useState<AdminFieldCreate[]>([
    {
      field_order: 1,
      field_key: "full_name",
      label_en: "Applicant Full Name",
      prompt_ur: "براہ کرم اپنا پورا نام بتائیں",
      validation_regex: "^[A-Za-z\\s]{3,60}$",
    },
  ]);

  // New User Provisioning State
  const [regName, setRegName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPassword, setRegPassword] = useState("pass1234");
  const [regRole, setRegRole] = useState<UserRole>("OFFICER");

  // Audit Filter State
  const [auditFilter, setAuditFilter] = useState("");

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    const stored = getStoredUser();
    if (!stored || stored.role !== "ADMIN") {
      router.push("/");
      return;
    }
    queueMicrotask(() => setUser(stored));
    loadAdminData();
  }, [router]);

  async function loadAdminData() {
    setError(null);
    try {
      const [statData, tplList, allUsers, auditList] = await Promise.all([
        sadaApi.getAdminStats(),
        sadaApi.getTemplates(),
        sadaApi.listUsers(),
        sadaApi.getAuditLogs(),
      ]);
      setStats(statData);
      setTemplates(tplList);
      setUsersList(allUsers);
      setLogs(auditList);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load admin telemetry");
    }
  }

  function addBuilderField() {
    setNewFields((prev) => [
      ...prev,
      {
        field_order: prev.length + 1,
        field_key: `field_${prev.length + 1}`,
        label_en: "",
        prompt_ur: "براہ کرم اس خانے کی تفصیل بتائیں",
        validation_regex: "^.{3,120}$",
      },
    ]);
  }

  function updateBuilderField(idx: number, patch: Partial<AdminFieldCreate>) {
    setNewFields((prev) => prev.map((f, i) => (i === idx ? { ...f, ...patch } : f)));
  }

  function removeBuilderField(idx: number) {
    setNewFields((prev) =>
      prev.filter((_, i) => i !== idx).map((f, i) => ({ ...f, field_order: i + 1 }))
    );
  }

  async function handleCreateTemplate(e: FormEvent) {
    e.preventDefault();
    if (!newTitleEn.trim() || !newTitleUr.trim() || newFields.length === 0) return;
    setSaving(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await sadaApi.createTemplate(newTitleEn.trim(), newTitleUr.trim(), newFields);
      setNewTitleEn("");
      setNewTitleUr("");
      setNewFields([
        {
          field_order: 1,
          field_key: "full_name",
          label_en: "Applicant Full Name",
          prompt_ur: "براہ کرم اپنا پورا نام بتائیں",
          validation_regex: "^[A-Za-z\\s]{3,60}$",
        },
      ]);
      setSuccessMsg("New form template published! Applicants can immediately fill it via Urdu voice.");
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create template");
    } finally {
      setSaving(false);
    }
  }

  async function handleArchiveTemplate(templateId: string) {
    setError(null);
    try {
      await sadaApi.archiveTemplate(templateId);
      setSuccessMsg("Form template archived.");
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to archive template");
    }
  }

  async function handleProvisionUser(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await sadaApi.registerUser(regName.trim(), regEmail.trim(), regPassword, regRole);
      setRegName("");
      setRegEmail("");
      setSuccessMsg(`Account created for ${regEmail} with role ${regRole}.`);
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create user");
    } finally {
      setSaving(false);
    }
  }

  async function handleRoleChange(userId: string, role: UserRole) {
    setError(null);
    try {
      await sadaApi.updateUserRole(userId, role);
      setSuccessMsg(`Updated user RBAC role to ${role}.`);
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update role");
    }
  }

  function exportAuditJson() {
    const blob = new Blob([JSON.stringify(logs, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sadaform_audit_logs_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const filteredLogs = logs.filter(
    (l) =>
      !auditFilter.trim() ||
      l.action.toLowerCase().includes(auditFilter.toLowerCase()) ||
      (l.submission_id || "").toLowerCase().includes(auditFilter.toLowerCase()) ||
      JSON.stringify(l.metadata_json).toLowerCase().includes(auditFilter.toLowerCase())
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <Navbar user={user} />

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-8">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            System Administration, Schema Builder &amp; RBAC Governance
          </h1>
          <p className="text-xs text-slate-500">
            Configure dynamic Urdu voice forms, enforce regular-expression validators, manage user
            roles, and export immutable audit logs.
          </p>
        </div>

        {/* Live Telemetry Cards */}
        {stats && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-[11px] font-medium text-slate-500">Registered Users</p>
              <p className="mt-1 font-mono text-2xl font-bold text-slate-900">{stats.total_users}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-[11px] font-medium text-slate-500">Form Templates</p>
              <p className="mt-1 font-mono text-2xl font-bold text-slate-900">
                {stats.total_templates}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-[11px] font-medium text-slate-500">Submissions</p>
              <p className="mt-1 font-mono text-2xl font-bold text-slate-900">
                {stats.total_submissions}
              </p>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 shadow-sm">
              <p className="text-[11px] font-semibold text-amber-800">Escalated</p>
              <p className="mt-1 font-mono text-2xl font-bold text-amber-900">
                {stats.escalated_submissions}
              </p>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 shadow-sm">
              <p className="text-[11px] font-semibold text-emerald-800">Approved PDFs</p>
              <p className="mt-1 font-mono text-2xl font-bold text-emerald-900">
                {stats.approved_submissions}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-[11px] font-medium text-slate-500">Audit Events</p>
              <p className="mt-1 font-mono text-2xl font-bold text-slate-900">
                {stats.audit_events}
              </p>
            </div>
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
          <button
            type="button"
            onClick={() => setActiveTab("TEMPLATES")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition ${
              activeTab === "TEMPLATES"
                ? "bg-slate-900 text-white"
                : "bg-white text-slate-600 hover:bg-slate-100"
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            Form Schema Builder ({templates.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("USERS")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition ${
              activeTab === "USERS"
                ? "bg-slate-900 text-white"
                : "bg-white text-slate-600 hover:bg-slate-100"
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            Users &amp; RBAC Roles ({usersList.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("AUDIT")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition ${
              activeTab === "AUDIT"
                ? "bg-slate-900 text-white"
                : "bg-white text-slate-600 hover:bg-slate-100"
            }`}
          >
            <History className="h-3.5 w-3.5" />
            Immutable Audit Logs ({logs.length})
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

        {/* TAB 1: FORM TEMPLATE & REGEX BUILDER */}
        {activeTab === "TEMPLATES" && (
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Left 6 Cols: Create New Template */}
            <form
              onSubmit={handleCreateTemplate}
              className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-6"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h2 className="text-sm font-bold text-slate-900">Create New Voice Form Template</h2>
                <span className="rounded bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-700">
                  Live Schema
                </span>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    English Form Title
                  </label>
                  <input
                    type="text"
                    required
                    value={newTitleEn}
                    onChange={(e) => setNewTitleEn(e.target.value)}
                    placeholder="e.g. Hospital Outpatient Registration"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Urdu Form Title
                  </label>
                  <input
                    type="text"
                    required
                    dir="rtl"
                    value={newTitleUr}
                    onChange={(e) => setNewTitleUr(e.target.value)}
                    placeholder="ہسپتال رجسٹریشن فارم"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-2">
                <span className="text-xs font-bold text-slate-700">
                  Form Fields &amp; Deterministic Regex Rules ({newFields.length})
                </span>
                <button
                  type="button"
                  onClick={addBuilderField}
                  className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-200"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Field
                </button>
              </div>

              <div className="max-h-105 space-y-3 overflow-y-auto pr-1">
                {newFields.map((f, idx) => (
                  <div
                    key={idx}
                    className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[11px] font-bold text-slate-500">
                        Field #{f.field_order}
                      </span>
                      {newFields.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeBuilderField(idx)}
                          className="text-slate-400 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="grid gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        required
                        value={f.field_key}
                        onChange={(e) => updateBuilderField(idx, { field_key: e.target.value })}
                        placeholder="key (e.g. patient_age)"
                        className="rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                      />
                      <input
                        type="text"
                        required
                        value={f.label_en}
                        onChange={(e) => updateBuilderField(idx, { label_en: e.target.value })}
                        placeholder="English Label"
                        className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>

                    <input
                      type="text"
                      required
                      dir="rtl"
                      value={f.prompt_ur}
                      onChange={(e) => updateBuilderField(idx, { prompt_ur: e.target.value })}
                      placeholder="اردو سوال یہاں لکھیں"
                      className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />

                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        required
                        value={f.validation_regex}
                        onChange={(e) =>
                          updateBuilderField(idx, { validation_regex: e.target.value })
                        }
                        placeholder="Validation Regex"
                        className="flex-1 rounded border border-slate-300 bg-white px-2.5 py-1 font-mono text-[11px]"
                      />
                      <select
                        onChange={(e) => {
                          if (e.target.value) {
                            updateBuilderField(idx, { validation_regex: e.target.value });
                          }
                        }}
                        defaultValue=""
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-700"
                      >
                        <option value="" disabled>
                          Regex Preset...
                        </option>
                        {REGEX_PRESETS.map((p) => (
                          <option key={p.label} value={p.regex}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                ))}
              </div>

              <button
                type="submit"
                disabled={saving}
                className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {saving ? "Publishing Template..." : "Publish Form Template"}
              </button>
            </form>

            {/* Right 6 Cols: Active Templates Directory */}
            <div className="space-y-4 lg:col-span-6">
              {templates.map((tpl) => (
                <div
                  key={tpl.id}
                  className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">{tpl.title_en}</h3>
                      <p className="text-xs text-emerald-700" dir="rtl">
                        {tpl.title_ur}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleArchiveTemplate(tpl.id)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                    >
                      <Archive className="h-3 w-3" />
                      Archive
                    </button>
                  </div>

                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                          <th className="p-2">#</th>
                          <th className="p-2">Key</th>
                          <th className="p-2">Urdu Prompt</th>
                          <th className="p-2">Regex</th>
                        </tr>
                      </thead>
                      <tbody>
                        {tpl.fields.map((f) => (
                          <tr key={f.id} className="border-b border-slate-100">
                            <td className="p-2 font-mono">{f.field_order}</td>
                            <td className="p-2 font-mono font-semibold">{f.field_key}</td>
                            <td className="p-2 text-emerald-800" dir="rtl">
                              {f.prompt_ur}
                            </td>
                            <td className="p-2 font-mono text-[10px] text-slate-500">
                              {f.validation_regex}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 2: USERS & RBAC ROLE GOVERNANCE */}
        {activeTab === "USERS" && (
          <div className="grid gap-6 lg:grid-cols-12">
            <form
              onSubmit={handleProvisionUser}
              className="space-y-3.5 rounded-xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-4"
            >
              <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                <UserPlus className="h-4 w-4 text-slate-700" />
                <h2 className="text-sm font-bold text-slate-900">Provision New Account</h2>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">Full Name</label>
                <input
                  type="text"
                  required
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  placeholder="e.g. Muhammad Rehan"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">Email Address</label>
                <input
                  type="email"
                  required
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  placeholder="rehan@sadaform.pk"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">Initial Password</label>
                <input
                  type="text"
                  required
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">RBAC Role</label>
                <select
                  value={regRole}
                  onChange={(e) => setRegRole(e.target.value as UserRole)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                >
                  <option value="APPLICANT">APPLICANT</option>
                  <option value="OFFICER">OFFICER</option>
                  <option value="ADMIN">ADMIN</option>
                </select>
              </div>

              <button
                type="submit"
                disabled={saving}
                className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800"
              >
                Create User Account
              </button>
            </form>

            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-8">
              <h2 className="mb-4 text-sm font-bold text-slate-900">
                Registered Users &amp; Live RBAC Permissions
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="p-2.5">Full Name</th>
                      <th className="p-2.5">Email</th>
                      <th className="p-2.5">Assigned Role (Live Switch)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {usersList.map((u) => (
                      <tr key={u.id} className="border-b border-slate-100">
                        <td className="p-2.5 font-semibold text-slate-900">{u.full_name}</td>
                        <td className="p-2.5 font-mono text-slate-600">{u.email}</td>
                        <td className="p-2.5">
                          <select
                            value={u.role}
                            onChange={(e) => handleRoleChange(u.id, e.target.value as UserRole)}
                            className="rounded-md border border-slate-300 bg-white px-2.5 py-1 font-mono text-xs font-semibold text-slate-800"
                          >
                            <option value="APPLICANT">APPLICANT</option>
                            <option value="OFFICER">OFFICER</option>
                            <option value="ADMIN">ADMIN</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: FILTERABLE AUDIT LOGS */}
        {activeTab === "AUDIT" && (
          <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="relative w-full max-w-sm">
                <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={auditFilter}
                  onChange={(e) => setAuditFilter(e.target.value)}
                  placeholder="Filter by action (e.g. ESCALATED, PDF, ADMIN)..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1 font-mono text-xs text-slate-500">
                  <Database className="h-3.5 w-3.5" />
                  Showing {filteredLogs.length} of {logs.length} events
                </span>
                <button
                  type="button"
                  onClick={exportAuditJson}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export JSON
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="p-2.5">Timestamp (UTC)</th>
                    <th className="p-2.5">Governance Action</th>
                    <th className="p-2.5">Submission</th>
                    <th className="p-2.5">Metadata Payload</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLogs.map((log) => (
                    <tr key={log.id} className="border-b border-slate-100">
                      <td className="whitespace-nowrap p-2.5 font-mono text-[11px] text-slate-500">
                        {log.created_at}
                      </td>
                      <td className="p-2.5">
                        <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-800">
                          {log.action}
                        </span>
                      </td>
                      <td className="p-2.5 font-mono text-[11px] text-slate-600">
                        {log.submission_id ? `#${log.submission_id.slice(0, 8)}` : "—"}
                      </td>
                      <td className="p-2.5 font-mono text-[11px] text-slate-600">
                        {JSON.stringify(log.metadata_json)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
