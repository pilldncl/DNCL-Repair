"use client";

import { FormEvent, useState } from "react";
import {
  createDeviceRecord,
  isValidImei,
  normalizeImei,
} from "@/services/deviceService";

export interface ScanUser {
  uid: string;
  displayName: string | null;
  email?: string | null;
}

interface ScanInFormProps {
  user: ScanUser;
  onScanSuccess: () => void;
}

export function ScanInForm({ user, onScanSuccess }: ScanInFormProps) {
  const [imei, setImei] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setSuccess(null);

    const normalized = normalizeImei(imei);
    if (!isValidImei(normalized)) {
      setError("IMEI must be exactly 15 digits.");
      setBusy(false);
      return;
    }

    try {
      await createDeviceRecord({
        imei: normalized,
        createdByUid: user.uid,
        createdByName: user.displayName ?? user.email ?? "Unknown user",
        status: "scanned",
        deviceType: null,
        model: null,
        notes: null,
      });

      setImei("");
      setSuccess(`IMEI ${normalized} scanned successfully.`);
      onScanSuccess();
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Unable to save scanned IMEI.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      <label htmlFor="imeiInput" className="text-sm font-medium text-slate-700">
        IMEI (15 digits)
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <input
          id="imeiInput"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          maxLength={20}
          value={imei}
          onChange={(event) => setImei(event.target.value)}
          placeholder="Scan or type IMEI"
          className="min-w-[260px] flex-1 rounded border border-slate-300 px-3 py-2 text-sm"
        />
        <button
          type="submit"
          disabled={busy}
          className="rounded bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-400"
        >
          {busy ? "Saving..." : "Scan In"}
        </button>
      </div>
      <p className="text-xs text-slate-500">
        Placeholder fields for device type/model/notes are already prepared for
        future updates.
      </p>
      {error ? (
        <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      ) : null}
      {success ? (
        <p className="rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
          {success}
        </p>
      ) : null}
    </form>
  );
}
