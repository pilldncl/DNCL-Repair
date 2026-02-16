"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  completeRepairSession,
  getRepairSummaryMetrics,
  listRepairWorkbenchDevices,
  listTopDailyCompletedDevices,
  normalizeImei,
  pauseRepairSession,
  startRepairByImei,
  startRepairSession,
  updateDeviceNotes,
} from "@/services/deviceService";
import { DeviceRecord } from "@/types/device";

interface RepairTabProps {
  refreshKey: number;
  defaultTechnicianName: string;
  onRefresh: () => void;
}

function formatDuration(seconds: number): string {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  return [hrs, mins, secs].map((value) => String(value).padStart(2, "0")).join(":");
}

function formatDate(value: Date | null): string {
  if (!value) {
    return "-";
  }
  return value.toLocaleString();
}

function getDisplayElapsedSeconds(device: DeviceRecord): number {
  if (device.repairState !== "running" || !device.timerLastStartedAt) {
    return device.elapsedSeconds;
  }
  const currentDelta = Math.max(
    0,
    Math.floor((Date.now() - device.timerLastStartedAt.getTime()) / 1000),
  );
  return device.elapsedSeconds + currentDelta;
}

type SaveState = "idle" | "dirty" | "saving" | "saved" | "error";

interface SummaryState {
  completedToday: number;
  completedWeek: number;
  completedAll: number;
}

export function RepairTab({
  refreshKey,
  defaultTechnicianName,
  onRefresh,
}: RepairTabProps) {
  const [rows, setRows] = useState<DeviceRecord[]>([]);
  const [technicianName, setTechnicianName] = useState(defaultTechnicianName);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionSaving, setActionSaving] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({});
  const [saveStateById, setSaveStateById] = useState<Record<string, SaveState>>({});
  const [summary, setSummary] = useState<SummaryState>({
    completedToday: 0,
    completedWeek: 0,
    completedAll: 0,
  });
  const [topDoneToday, setTopDoneToday] = useState<DeviceRecord[]>([]);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [quickImei, setQuickImei] = useState("");
  const [quickLoading, setQuickLoading] = useState(false);
  const [quickError, setQuickError] = useState<string | null>(null);
  const [quickSuccess, setQuickSuccess] = useState<string | null>(null);
  const [pendingFocusId, setPendingFocusId] = useState<string | null>(null);
  const [, setTick] = useState(0);
  const debounceTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const notesRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});

  useEffect(() => {
    const interval = setInterval(() => {
      setTick((value) => value + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    const loadRows = async () => {
      setLoading(true);
      setError(null);
      try {
        const repairRows = await listRepairWorkbenchDevices(technicianName);
        setRows(repairRows);
        setNotesDraft(
          repairRows.reduce<Record<string, string>>((acc, row) => {
            acc[row.id] = row.notes ?? "";
            return acc;
          }, {}),
        );
        setSaveStateById(
          repairRows.reduce<Record<string, SaveState>>((acc, row) => {
            acc[row.id] = "idle";
            return acc;
          }, {}),
        );
      } catch (loadError) {
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Unable to load repair rows.",
        );
      } finally {
        setLoading(false);
      }
    };
    void loadRows();
  }, [refreshKey, technicianName]);

  useEffect(() => {
    const loadSummary = async () => {
      setSummaryLoading(true);
      try {
        const [metrics, top10] = await Promise.all([
          getRepairSummaryMetrics(technicianName),
          listTopDailyCompletedDevices(technicianName),
        ]);
        setSummary(metrics);
        setTopDoneToday(top10);
      } catch (summaryError) {
        setError(
          summaryError instanceof Error
            ? summaryError.message
            : "Unable to load summary panel.",
        );
      } finally {
        setSummaryLoading(false);
      }
    };

    void loadSummary();
  }, [refreshKey, technicianName]);

  useEffect(() => {
    const timerStore = debounceTimers.current;
    return () => {
      for (const timer of Object.values(timerStore)) {
        clearTimeout(timer);
      }
    };
  }, []);

  useEffect(() => {
    if (!pendingFocusId) {
      return;
    }
    const target = notesRefs.current[pendingFocusId];
    if (target) {
      target.focus();
      target.select();
      setPendingFocusId(null);
    }
  }, [rows, pendingFocusId]);

  const runningRows = useMemo(
    () => rows.filter((row) => row.status === "in_progress"),
    [rows],
  );
  const pausedRows = useMemo(
    () => rows.filter((row) => row.status === "paused"),
    [rows],
  );
  const waitingRows = useMemo(
    () => rows.filter((row) => row.status === "waiting_to_assign"),
    [rows],
  );

  const runAction = async (deviceId: string, action: () => Promise<void>) => {
    setActionSaving(deviceId);
    setError(null);
    try {
      await action();
      onRefresh();
    } catch (actionError) {
      setError(
        actionError instanceof Error
          ? actionError.message
          : "Unable to update repair workflow.",
      );
    } finally {
      setActionSaving(null);
    }
  };

  const saveNotes = async (rowId: string, value: string) => {
    setSaveStateById((prev) => ({ ...prev, [rowId]: "saving" }));
    try {
      await updateDeviceNotes(rowId, value);
      setSaveStateById((prev) => ({ ...prev, [rowId]: "saved" }));
      setTimeout(() => {
        setSaveStateById((prev) => ({ ...prev, [rowId]: "idle" }));
      }, 1200);
    } catch {
      setSaveStateById((prev) => ({ ...prev, [rowId]: "error" }));
    }
  };

  const queueNotesAutosave = (rowId: string, value: string) => {
    if (debounceTimers.current[rowId]) {
      clearTimeout(debounceTimers.current[rowId]);
    }
    setSaveStateById((prev) => ({ ...prev, [rowId]: "dirty" }));
    debounceTimers.current[rowId] = setTimeout(() => {
      void saveNotes(rowId, value);
    }, 800);
  };

  const renderSaveState = (rowId: string) => {
    const state = saveStateById[rowId] ?? "idle";
    if (state === "saving") {
      return <p className="text-xs text-slate-500">Saving...</p>;
    }
    if (state === "saved") {
      return <p className="text-xs text-emerald-700">Saved</p>;
    }
    if (state === "error") {
      return <p className="text-xs text-red-700">Retrying failed, check connection.</p>;
    }
    if (state === "dirty") {
      return <p className="text-xs text-amber-700">Pending autosave...</p>;
    }
    return null;
  };

  const handleQuickScanAndStart = async (event?: FormEvent<HTMLFormElement>) => {
    if (event) {
      event.preventDefault();
    }

    const normalized = normalizeImei(quickImei);
    if (!normalized) {
      setQuickError("Enter a scanned IMEI to start repair.");
      setQuickSuccess(null);
      return;
    }

    setQuickLoading(true);
    setQuickError(null);
    setQuickSuccess(null);
    try {
      const result = await startRepairByImei(normalized, technicianName);
      setQuickSuccess(
        result.created
          ? `Started repair for IMEI ${result.imei}. New record created.`
          : `Started repair for IMEI ${result.imei}.`,
      );
      setQuickImei("");
      setPendingFocusId(result.deviceId);
      onRefresh();
    } catch (lookupError) {
      setQuickError(
        lookupError instanceof Error
          ? lookupError.message
          : "Unable to scan and start repair.",
      );
    } finally {
      setQuickLoading(false);
    }
  };

  const renderJobCard = (row: DeviceRecord) => {
    const isBusy = actionSaving === row.id;
    const elapsed = getDisplayElapsedSeconds(row);

    return (
      <article
        key={row.id}
        className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm"
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-lg font-semibold">{row.imei}</h3>
            <p className="text-sm text-slate-600">
              {row.assignedTechnicianName ?? "Unassigned"} • {row.status.replace(/_/g, " ")}
            </p>
          </div>
          <div className="rounded bg-slate-900 px-3 py-2 font-mono text-lg text-white">
            {formatDuration(elapsed)}
          </div>
        </div>

        <div className="mb-3 flex flex-wrap gap-2">
          {(row.status === "waiting_to_assign" || row.status === "paused") && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() =>
                void runAction(row.id, async () => {
                  await startRepairSession(row, technicianName);
                })
              }
              className="min-h-11 rounded bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {row.status === "paused" ? "Resume" : "Start"}
            </button>
          )}
          {row.status === "in_progress" && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() =>
                void runAction(row.id, async () => {
                  await pauseRepairSession(row);
                })
              }
              className="min-h-11 rounded bg-amber-500 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-600 disabled:opacity-60"
            >
              Pause
            </button>
          )}
          {(row.status === "in_progress" || row.status === "paused") && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() =>
                void runAction(row.id, async () => {
                  await completeRepairSession(row);
                })
              }
              className="min-h-11 rounded bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-60"
            >
              Done
            </button>
          )}
        </div>

        <div className="space-y-2">
          <label
            htmlFor={`notes-${row.id}`}
            className="text-sm font-medium text-slate-700"
          >
            Work notes (autosave)
          </label>
          <textarea
            id={`notes-${row.id}`}
            ref={(element) => {
              notesRefs.current[row.id] = element;
            }}
            value={notesDraft[row.id] ?? ""}
            onChange={(event) => {
              const value = event.target.value;
              setNotesDraft((prev) => ({ ...prev, [row.id]: value }));
              queueNotesAutosave(row.id, value);
            }}
            rows={3}
            className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
            placeholder="Write what was checked, fixed, or pending..."
          />
          {renderSaveState(row.id)}
        </div>
      </article>
    );
  };

  return (
    <section className="space-y-5">
      <div className="rounded border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">Repair Workbench</h2>
          <div className="flex items-center gap-2 text-sm">
            <label htmlFor="techName" className="text-slate-600">
              Technician
            </label>
            <input
              id="techName"
              type="text"
              value={technicianName}
              onChange={(event) => setTechnicianName(event.target.value)}
              className="min-h-11 rounded border border-slate-300 px-3 py-2"
              placeholder="Technician name"
            />
          </div>
        </div>

        <div className="rounded border border-slate-200 bg-slate-50 p-3">
          <p className="mb-2 text-sm font-semibold text-slate-700">
            Quick start by IMEI
          </p>
          <form
            onSubmit={(event) => void handleQuickScanAndStart(event)}
            className="flex flex-wrap items-center gap-2"
          >
            <input
              type="text"
              value={quickImei}
              onChange={(event) => setQuickImei(event.target.value)}
              placeholder="Scan or type IMEI and press Enter"
              className="min-h-11 min-w-[240px] flex-1 rounded border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={quickLoading}
              className="min-h-11 rounded bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-60"
            >
              {quickLoading ? "Starting..." : "Scan and Start"}
            </button>
            <button
              type="button"
              onClick={() => {
                setQuickImei("");
                setQuickError(null);
                setQuickSuccess(null);
              }}
              className="min-h-11 rounded border border-slate-300 px-4 py-2 text-sm hover:bg-slate-100"
            >
              Clear
            </button>
          </form>
          {quickError ? (
            <p className="mt-2 text-sm text-red-700">{quickError}</p>
          ) : null}
          {quickSuccess ? (
            <p className="mt-2 text-sm text-emerald-700">{quickSuccess}</p>
          ) : null}
        </div>

        <div className="grid gap-3 md:grid-cols-3">
          <div className="rounded border border-slate-200 bg-slate-50 p-4">
            <p className="text-sm text-slate-600">Done Today</p>
            <p className="text-3xl font-semibold">
              {summaryLoading ? "..." : summary.completedToday}
            </p>
          </div>
          <div className="rounded border border-slate-200 bg-slate-50 p-4">
            <p className="text-sm text-slate-600">Done This Week</p>
            <p className="text-3xl font-semibold">
              {summaryLoading ? "..." : summary.completedWeek}
            </p>
          </div>
          <div className="rounded border border-slate-200 bg-slate-50 p-4">
            <p className="text-sm text-slate-600">Done All Time</p>
            <p className="text-3xl font-semibold">
              {summaryLoading ? "..." : summary.completedAll}
            </p>
          </div>
        </div>
      </div>

      {error ? (
        <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-3 xl:col-span-2">
          <h3 className="text-lg font-semibold">Active jobs</h3>
          {loading ? <p className="text-sm text-slate-500">Loading jobs...</p> : null}
          {!loading && runningRows.length === 0 ? (
            <p className="rounded border border-slate-200 bg-white p-4 text-sm text-slate-500">
              No active jobs yet.
            </p>
          ) : null}
          {runningRows.map((row) => renderJobCard(row))}
        </div>

        <div className="space-y-3">
          <h3 className="text-lg font-semibold">Queue</h3>
          {!loading && pausedRows.length === 0 && waitingRows.length === 0 ? (
            <p className="rounded border border-slate-200 bg-white p-4 text-sm text-slate-500">
              No queued jobs.
            </p>
          ) : null}
          {[...pausedRows, ...waitingRows].map((row) => renderJobCard(row))}
        </div>
      </div>

      <div className="rounded border border-slate-200 bg-white p-4 shadow-sm">
        <h3 className="mb-3 text-lg font-semibold">Top 10 done today</h3>
        {summaryLoading ? <p className="text-sm text-slate-500">Loading...</p> : null}
        {!summaryLoading && topDoneToday.length === 0 ? (
          <p className="text-sm text-slate-500">No completed jobs today.</p>
        ) : null}
        <div className="space-y-2">
          {topDoneToday.map((row) => (
            <div
              key={row.id}
              className="flex flex-wrap items-center justify-between rounded border border-slate-200 px-3 py-2 text-sm"
            >
              <span className="font-medium">{row.imei}</span>
              <span className="text-slate-600">{formatDate(row.repairCompletedAt)}</span>
              <span className="font-mono text-slate-700">
                {formatDuration(row.elapsedSeconds)}
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
