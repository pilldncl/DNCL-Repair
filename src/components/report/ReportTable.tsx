"use client";

import { useEffect, useMemo, useState } from "react";
import {
  getDeviceByImei,
  listDevices,
  normalizeImei,
  sendDeviceToRepairQueue,
} from "@/services/deviceService";
import { DeviceRecord, DeviceStatus } from "@/types/device";

interface ReportTableProps {
  refreshKey: number;
  statusFilter: DeviceStatus | "all";
  onStatusUpdated: () => void;
}

function formatDate(value: Date | null): string {
  if (!value) {
    return "-";
  }
  return value.toLocaleString();
}

export function ReportTable({
  refreshKey,
  statusFilter,
  onStatusUpdated,
}: ReportTableProps) {
  const [rows, setRows] = useState<DeviceRecord[]>([]);
  const [searchImei, setSearchImei] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sendingRowId, setSendingRowId] = useState<string | null>(null);
  const [technicianName, setTechnicianName] = useState("");

  useEffect(() => {
    const loadRows = async () => {
      setLoading(true);
      setError(null);
      try {
        const records = await listDevices(statusFilter);
        setRows(records);
      } catch (loadError) {
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Unable to load report rows.",
        );
      } finally {
        setLoading(false);
      }
    };

    void loadRows();
  }, [refreshKey, statusFilter]);

  const filteredRows = useMemo(() => {
    const normalized = normalizeImei(searchImei);
    if (!normalized) {
      return rows;
    }
    return rows.filter((row) => row.imei.includes(normalized));
  }, [rows, searchImei]);

  const handleSearch = async () => {
    const normalized = normalizeImei(searchImei);
    if (!normalized) {
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const records = await getDeviceByImei(normalized);
      const statusMatched =
        statusFilter === "all"
          ? records
          : records.filter((item) => item.status === statusFilter);
      setRows(statusMatched);
    } catch (searchError) {
      setError(
        searchError instanceof Error
          ? searchError.message
          : "Unable to run IMEI search.",
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSendToRepair = async (deviceId: string) => {
    setSendingRowId(deviceId);
    setError(null);
    try {
      await sendDeviceToRepairQueue(deviceId, technicianName);
      onStatusUpdated();
    } catch (sendError) {
      setError(
        sendError instanceof Error
          ? sendError.message
          : "Unable to send row to repair queue.",
      );
    } finally {
      setSendingRowId(null);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={searchImei}
          onChange={(event) => setSearchImei(event.target.value)}
          placeholder="Search IMEI"
          className="min-w-[260px] rounded border border-slate-300 px-3 py-2 text-sm"
        />
        <button
          type="button"
          onClick={handleSearch}
          className="rounded border border-slate-300 px-3 py-2 text-sm hover:bg-slate-100"
        >
          Search
        </button>
        <input
          type="text"
          value={technicianName}
          onChange={(event) => setTechnicianName(event.target.value)}
          placeholder="Technician name (optional)"
          className="min-w-[220px] rounded border border-slate-300 px-3 py-2 text-sm"
        />
      </div>

      {error ? (
        <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      ) : null}

      <div className="overflow-x-auto rounded border border-slate-200">
        <table className="w-full min-w-[860px] border-collapse text-sm">
          <thead className="bg-slate-50">
            <tr>
              <th className="border-b border-slate-200 px-3 py-2 text-left">
                IMEI
              </th>
              <th className="border-b border-slate-200 px-3 py-2 text-left">
                Scanned At
              </th>
              <th className="border-b border-slate-200 px-3 py-2 text-left">
                Status
              </th>
              <th className="border-b border-slate-200 px-3 py-2 text-left">
                Device Type
              </th>
              <th className="border-b border-slate-200 px-3 py-2 text-left">
                Model
              </th>
              <th className="border-b border-slate-200 px-3 py-2 text-left">
                Created By
              </th>
              <th className="border-b border-slate-200 px-3 py-2 text-left">
                Queue
              </th>
            </tr>
          </thead>
          <tbody>
            {!loading && filteredRows.length === 0 ? (
              <tr>
                <td
                  className="px-3 py-6 text-center text-slate-500"
                  colSpan={7}
                >
                  No records found.
                </td>
              </tr>
            ) : null}
            {filteredRows.map((row) => (
              <tr key={row.id}>
                <td className="border-b border-slate-200 px-3 py-2">{row.imei}</td>
                <td className="border-b border-slate-200 px-3 py-2">
                  {formatDate(row.scannedAt)}
                </td>
                <td className="border-b border-slate-200 px-3 py-2">
                  <span className="rounded bg-slate-100 px-2 py-1 text-xs">
                    {row.status.replace(/_/g, " ")}
                  </span>
                </td>
                <td className="border-b border-slate-200 px-3 py-2">
                  {row.deviceType ?? "-"}
                </td>
                <td className="border-b border-slate-200 px-3 py-2">
                  {row.model ?? "-"}
                </td>
                <td className="border-b border-slate-200 px-3 py-2">
                  {row.createdByName}
                </td>
                <td className="border-b border-slate-200 px-3 py-2">
                  <button
                    type="button"
                    disabled={sendingRowId === row.id}
                    onClick={() => void handleSendToRepair(row.id)}
                    className="rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-100 disabled:opacity-60"
                  >
                    {sendingRowId === row.id ? "Sending..." : "Send"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
