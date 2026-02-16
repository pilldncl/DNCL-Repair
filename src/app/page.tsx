"use client";

import { useMemo, useState } from "react";
import { GoogleLoginButton } from "@/components/auth/GoogleLoginButton";
import { RepairTab } from "@/components/repair/RepairTab";
import { ReportTable } from "@/components/report/ReportTable";
import { ScanInForm, ScanUser } from "@/components/scan/ScanInForm";
import { useAuthUser } from "@/services/authService";
import { DeviceStatus } from "@/types/device";

type MainTab = "scanReport" | "repair";

export default function Home() {
  const bypassAuth = process.env.NEXT_PUBLIC_DEV_BYPASS_AUTH === "true";
  const { user, loading, error: authError, signOutUser } = useAuthUser(
    !bypassAuth,
  );
  const [statusFilter, setStatusFilter] = useState<DeviceStatus | "all">("all");
  const [refreshKey, setRefreshKey] = useState(0);
  const [activeTab, setActiveTab] = useState<MainTab>("repair");
  const activeUser: ScanUser | null = bypassAuth
    ? {
        uid: "dev-user",
        displayName: "Development User",
        email: "dev@local",
      }
    : user;

  const pageTitle = useMemo(() => {
    if (statusFilter === "all") {
      return "All devices";
    }
    return `${statusFilter.replace(/_/g, " ")} devices`;
  }, [statusFilter]);

  if (loading) {
    return (
      <main className="mx-auto flex min-h-screen max-w-5xl items-center justify-center px-6">
        <p>Checking login session...</p>
      </main>
    );
  }

  if (!activeUser) {
    return (
      <main className="mx-auto flex min-h-screen max-w-5xl flex-col items-center justify-center gap-5 px-6 text-center">
        <h1 className="text-2xl font-semibold">DNCL RepairTrack</h1>
        <p className="max-w-lg text-sm text-slate-600">
          Sign in with Google to scan IMEI numbers and review the intake report.
        </p>
        <GoogleLoginButton />
        {authError ? (
          <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {authError}
          </p>
        ) : null}
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-6xl flex-col gap-6 px-4 py-8 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-4 rounded border border-slate-200 bg-white p-4 shadow-sm">
        <div>
          <h1 className="text-xl font-semibold">DNCL RepairTrack</h1>
          <p className="text-sm text-slate-600">
            {bypassAuth
              ? "Development mode (auth bypass enabled)"
              : `Signed in as ${activeUser.displayName ?? activeUser.email ?? "Google user"}`}
          </p>
        </div>
        {!bypassAuth ? (
          <button
            type="button"
            onClick={signOutUser}
            className="rounded border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-100"
          >
            Sign out
          </button>
        ) : null}
      </header>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setActiveTab("repair")}
          className={`min-h-11 rounded px-4 py-2 text-sm font-medium ${
            activeTab === "repair"
              ? "bg-slate-900 text-white"
              : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
          }`}
        >
          Repair Workbench
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("scanReport")}
          className={`min-h-11 rounded px-4 py-2 text-sm font-medium ${
            activeTab === "scanReport"
              ? "bg-slate-900 text-white"
              : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
          }`}
        >
          Scan / Report
        </button>
      </div>

      {activeTab === "repair" ? (
        <RepairTab
          refreshKey={refreshKey}
          defaultTechnicianName={
            activeUser.displayName ?? activeUser.email ?? "Technician"
          }
          onRefresh={() => {
            setRefreshKey((prev) => prev + 1);
          }}
        />
      ) : (
        <>
          <section className="rounded border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="mb-3 text-lg font-semibold">Scan In</h2>
            <ScanInForm
              user={activeUser}
              onScanSuccess={() => {
                setRefreshKey((prev) => prev + 1);
              }}
            />
          </section>

          <section className="rounded border border-slate-200 bg-white p-4 shadow-sm">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">Report</h2>
              <div className="flex items-center gap-2 text-sm">
                <label htmlFor="statusFilter" className="text-slate-600">
                  Status
                </label>
                <select
                  id="statusFilter"
                  value={statusFilter}
                  onChange={(event) =>
                    setStatusFilter(event.target.value as DeviceStatus | "all")
                  }
                  className="rounded border border-slate-300 px-2 py-1"
                >
                  <option value="all">All</option>
                  <option value="scanned">Scanned</option>
                  <option value="waiting_to_assign">Waiting to assign</option>
                  <option value="in_progress">In progress</option>
                  <option value="paused">Paused</option>
                  <option value="done">Done</option>
                </select>
              </div>
            </div>
            <p className="mb-3 text-sm text-slate-600">{pageTitle}</p>
            <ReportTable
              refreshKey={refreshKey}
              statusFilter={statusFilter}
              onStatusUpdated={() => {
                setRefreshKey((prev) => prev + 1);
              }}
            />
          </section>
        </>
      )}
    </main>
  );
}
