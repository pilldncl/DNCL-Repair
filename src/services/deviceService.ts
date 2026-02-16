import {
  Timestamp,
  addDoc,
  collection,
  doc,
  endAt,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  startAt,
  updateDoc,
  where,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { DeviceInput, DeviceRecord, DeviceStatus } from "@/types/device";

const DEVICES_COLLECTION = "devices";
const WORKBENCH_VISIBLE_STATUSES: DeviceStatus[] = [
  "waiting_to_assign",
  "in_progress",
  "paused",
];

export function normalizeImei(rawImei: string): string {
  return rawImei.replace(/\D/g, "");
}

export function isValidImei(rawImei: string): boolean {
  const imei = normalizeImei(rawImei);
  return imei.length === 15;
}

function mapTimestamp(value: unknown): Date | null {
  if (value instanceof Timestamp) {
    return value.toDate();
  }
  return null;
}

function mapDeviceRecord(id: string, raw: Record<string, unknown>): DeviceRecord {
  return {
    id,
    imei: String(raw.imei ?? ""),
    scannedAt: mapTimestamp(raw.scannedAt),
    status: (raw.status as DeviceStatus) ?? "scanned",
    createdByUid: String(raw.createdByUid ?? ""),
    createdByName: String(raw.createdByName ?? ""),
    deviceType: raw.deviceType ? String(raw.deviceType) : null,
    model: raw.model ? String(raw.model) : null,
    notes: raw.notes ? String(raw.notes) : null,
    assignedTechnicianName: raw.assignedTechnicianName
      ? String(raw.assignedTechnicianName)
      : null,
    repairState:
      raw.repairState === "running" ||
      raw.repairState === "paused" ||
      raw.repairState === "done"
        ? raw.repairState
        : "idle",
    repairStartedAt: mapTimestamp(raw.repairStartedAt),
    repairCompletedAt: mapTimestamp(raw.repairCompletedAt),
    timerLastStartedAt: mapTimestamp(raw.timerLastStartedAt),
    elapsedSeconds:
      typeof raw.elapsedSeconds === "number" && Number.isFinite(raw.elapsedSeconds)
        ? raw.elapsedSeconds
        : 0,
  };
}

export async function imeiExists(rawImei: string): Promise<boolean> {
  const imei = normalizeImei(rawImei);
  const records = query(
    collection(db, DEVICES_COLLECTION),
    where("imei", "==", imei),
  );

  try {
    const snapshot = await getDocs(records);
    return !snapshot.empty;
  } catch (error) {
    throw new Error(
      error instanceof Error
        ? error.message
        : "Unable to validate IMEI duplication.",
    );
  }
}

export async function createDeviceRecord(input: DeviceInput): Promise<void> {
  const normalizedImei = normalizeImei(input.imei);
  if (!isValidImei(normalizedImei)) {
    throw new Error("IMEI must be 15 digits.");
  }

  try {
    if (await imeiExists(normalizedImei)) {
      throw new Error("This IMEI is already scanned.");
    }

    await addDoc(collection(db, DEVICES_COLLECTION), {
      imei: normalizedImei,
      scannedAt: serverTimestamp(),
      status: input.status,
      createdByUid: input.createdByUid,
      createdByName: input.createdByName,
      deviceType: input.deviceType ?? null,
      model: input.model ?? null,
      notes: input.notes ?? null,
      assignedTechnicianName: input.assignedTechnicianName ?? null,
      repairState: input.repairState ?? "idle",
      repairStartedAt: input.repairStartedAt ?? null,
      repairCompletedAt: input.repairCompletedAt ?? null,
      timerLastStartedAt: input.timerLastStartedAt ?? null,
      elapsedSeconds: input.elapsedSeconds ?? 0,
    });
  } catch (error) {
    throw new Error(
      error instanceof Error
        ? error.message
        : "Unable to save scanned IMEI.",
    );
  }
}

export async function listDevices(
  statusFilter: DeviceStatus | "all",
): Promise<DeviceRecord[]> {
  const baseQuery = collection(db, DEVICES_COLLECTION);
  const recordsQuery = query(baseQuery, orderBy("scannedAt", "desc"));

  try {
    const snapshot = await getDocs(recordsQuery);
    const records = snapshot.docs.map((deviceDoc) =>
      mapDeviceRecord(deviceDoc.id, deviceDoc.data()),
    );
    if (statusFilter === "all") {
      return records;
    }
    return records.filter((record) => record.status === statusFilter);
  } catch (error) {
    throw new Error(
      error instanceof Error
        ? error.message
        : "Unable to load report rows.",
    );
  }
}

export async function listRepairWorkbenchDevices(
  technicianName: string,
): Promise<DeviceRecord[]> {
  const baseQuery = collection(db, DEVICES_COLLECTION);
  const normalizedName = technicianName.trim();

  try {
    const waitingQuery = query(
      baseQuery,
      where("status", "==", "waiting_to_assign"),
      orderBy("scannedAt", "desc"),
      limit(40),
    );

    const waitingSnapshot = await getDocs(waitingQuery);
    const waitingRows = waitingSnapshot.docs.map((item) =>
      mapDeviceRecord(item.id, item.data()),
    );

    if (!normalizedName) {
      return waitingRows;
    }

    const inProgressQuery = query(
      baseQuery,
      where("assignedTechnicianName", "==", normalizedName),
      orderBy("scannedAt", "desc"),
      limit(80),
    );

    const assignedSnapshot = await getDocs(inProgressQuery);
    const assignedRows = assignedSnapshot.docs
      .map((item) => mapDeviceRecord(item.id, item.data()))
      .filter((row) => WORKBENCH_VISIBLE_STATUSES.includes(row.status));

    const deduped = new Map<string, DeviceRecord>();
    for (const row of [...assignedRows, ...waitingRows]) {
      deduped.set(row.id, row);
    }

    return Array.from(deduped.values()).sort((a, b) => {
      const left = a.scannedAt?.getTime() ?? 0;
      const right = b.scannedAt?.getTime() ?? 0;
      return right - left;
    });
  } catch (error) {
    throw new Error(
      error instanceof Error
        ? error.message
        : "Unable to load repair workbench rows.",
    );
  }
}

export async function updateDeviceStatus(
  deviceId: string,
  status: DeviceStatus,
): Promise<void> {
  const ref = doc(db, DEVICES_COLLECTION, deviceId);
  try {
    await updateDoc(ref, { status });
  } catch (error) {
    throw new Error(
      error instanceof Error
        ? error.message
        : "Unable to update status.",
    );
  }
}

function calculateElapsedSeconds(record: DeviceRecord): number {
  if (record.repairState !== "running" || !record.timerLastStartedAt) {
    return record.elapsedSeconds;
  }
  const nowMs = Date.now();
  const startedMs = record.timerLastStartedAt.getTime();
  const delta = Math.max(0, Math.floor((nowMs - startedMs) / 1000));
  return record.elapsedSeconds + delta;
}

export async function sendDeviceToRepairQueue(
  deviceId: string,
  technicianName: string | null,
): Promise<void> {
  const ref = doc(db, DEVICES_COLLECTION, deviceId);
  try {
    await updateDoc(ref, {
      status: "waiting_to_assign",
      assignedTechnicianName: technicianName?.trim() || null,
    });
  } catch (error) {
    throw new Error(
      error instanceof Error
        ? error.message
        : "Unable to send device to repair queue.",
    );
  }
}

export async function startRepairSession(
  record: DeviceRecord,
  technicianName: string,
): Promise<void> {
  const ref = doc(db, DEVICES_COLLECTION, record.id);
  const now = Timestamp.now();
  try {
    await updateDoc(ref, {
      status: "in_progress",
      repairState: "running",
      assignedTechnicianName:
        technicianName.trim() || record.assignedTechnicianName || "Unassigned",
      repairStartedAt: record.repairStartedAt
        ? Timestamp.fromDate(record.repairStartedAt)
        : now,
      timerLastStartedAt: now,
      repairCompletedAt: null,
    });
  } catch (error) {
    throw new Error(
      error instanceof Error ? error.message : "Unable to start repair timer.",
    );
  }
}

export async function pauseRepairSession(record: DeviceRecord): Promise<void> {
  const ref = doc(db, DEVICES_COLLECTION, record.id);
  const elapsedSeconds = calculateElapsedSeconds(record);
  try {
    await updateDoc(ref, {
      status: "paused",
      repairState: "paused",
      elapsedSeconds,
      timerLastStartedAt: null,
    });
  } catch (error) {
    throw new Error(
      error instanceof Error ? error.message : "Unable to pause repair timer.",
    );
  }
}

export async function resumeRepairSession(record: DeviceRecord): Promise<void> {
  const ref = doc(db, DEVICES_COLLECTION, record.id);
  const now = Timestamp.now();
  try {
    await updateDoc(ref, {
      status: "in_progress",
      repairState: "running",
      timerLastStartedAt: now,
    });
  } catch (error) {
    throw new Error(
      error instanceof Error ? error.message : "Unable to resume repair timer.",
    );
  }
}

export async function completeRepairSession(record: DeviceRecord): Promise<void> {
  const ref = doc(db, DEVICES_COLLECTION, record.id);
  const elapsedSeconds = calculateElapsedSeconds(record);
  const now = Timestamp.now();
  try {
    await updateDoc(ref, {
      status: "done",
      repairState: "done",
      repairCompletedAt: now,
      elapsedSeconds,
      timerLastStartedAt: null,
    });
  } catch (error) {
    throw new Error(
      error instanceof Error ? error.message : "Unable to complete repair.",
    );
  }
}

export async function updateDeviceNotes(
  deviceId: string,
  notes: string,
): Promise<void> {
  const ref = doc(db, DEVICES_COLLECTION, deviceId);
  try {
    await updateDoc(ref, { notes: notes.trim() || null });
  } catch (error) {
    throw new Error(
      error instanceof Error
        ? error.message
        : "Unable to update notes.",
    );
  }
}

function getRangeStart(period: "day" | "week"): Date {
  const now = new Date();
  if (period === "day") {
    return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  }

  const weekday = now.getDay();
  const mondayOffset = weekday === 0 ? -6 : 1 - weekday;
  const monday = new Date(now);
  monday.setDate(now.getDate() + mondayOffset);
  monday.setHours(0, 0, 0, 0);
  return monday;
}

function getRangeEnd(): Date {
  const now = new Date();
  now.setHours(23, 59, 59, 999);
  return now;
}

export interface RepairSummaryMetrics {
  completedToday: number;
  completedWeek: number;
  completedAll: number;
}

export async function getRepairSummaryMetrics(
  technicianName: string,
): Promise<RepairSummaryMetrics> {
  const normalizedName = technicianName.trim();
  if (!normalizedName) {
    return { completedToday: 0, completedWeek: 0, completedAll: 0 };
  }

  const base = collection(db, DEVICES_COLLECTION);
  const dayStart = Timestamp.fromDate(getRangeStart("day"));
  const weekStart = Timestamp.fromDate(getRangeStart("week"));
  const end = Timestamp.fromDate(getRangeEnd());

  const doneByUser = query(
    base,
    where("assignedTechnicianName", "==", normalizedName),
    where("status", "==", "done"),
  );

  const doneToday = query(
    doneByUser,
    orderBy("repairCompletedAt", "desc"),
    startAt(end),
    endAt(dayStart),
  );

  const doneWeek = query(
    doneByUser,
    orderBy("repairCompletedAt", "desc"),
    startAt(end),
    endAt(weekStart),
  );

  try {
    const [todayCount, weekCount, allCount] = await Promise.all([
      getCountFromServer(doneToday),
      getCountFromServer(doneWeek),
      getCountFromServer(doneByUser),
    ]);

    return {
      completedToday: todayCount.data().count,
      completedWeek: weekCount.data().count,
      completedAll: allCount.data().count,
    };
  } catch (error) {
    throw new Error(
      error instanceof Error
        ? error.message
        : "Unable to load repair summary metrics.",
    );
  }
}

export async function listTopDailyCompletedDevices(
  technicianName: string,
): Promise<DeviceRecord[]> {
  const normalizedName = technicianName.trim();
  if (!normalizedName) {
    return [];
  }

  const base = collection(db, DEVICES_COLLECTION);
  const dayStart = Timestamp.fromDate(getRangeStart("day"));
  const end = Timestamp.fromDate(getRangeEnd());

  const topQuery = query(
    base,
    where("assignedTechnicianName", "==", normalizedName),
    where("status", "==", "done"),
    orderBy("repairCompletedAt", "desc"),
    startAt(end),
    endAt(dayStart),
    limit(10),
  );

  try {
    const snapshot = await getDocs(topQuery);
    return snapshot.docs.map((item) => mapDeviceRecord(item.id, item.data()));
  } catch (error) {
    throw new Error(
      error instanceof Error ? error.message : "Unable to load top completed jobs.",
    );
  }
}

export async function getDeviceByImei(rawImei: string): Promise<DeviceRecord[]> {
  const imei = normalizeImei(rawImei);
  if (!imei) {
    return listDevices("all");
  }

  const records = query(
    collection(db, DEVICES_COLLECTION),
    where("imei", "==", imei),
  );
  try {
    const snapshot = await getDocs(records);
    return snapshot.docs.map((deviceDoc) =>
      mapDeviceRecord(deviceDoc.id, deviceDoc.data()),
    );
  } catch (error) {
    throw new Error(
      error instanceof Error ? error.message : "Unable to search IMEI.",
    );
  }
}

export async function findLatestDeviceByImei(
  rawImei: string,
): Promise<DeviceRecord | null> {
  const records = await getDeviceByImei(rawImei);
  if (records.length === 0) {
    return null;
  }

  const sorted = [...records].sort((left, right) => {
    const leftMs = left.scannedAt?.getTime() ?? 0;
    const rightMs = right.scannedAt?.getTime() ?? 0;
    return rightMs - leftMs;
  });

  return sorted[0] ?? null;
}

export interface DirectRepairStartResult {
  deviceId: string;
  imei: string;
  created: boolean;
}

export async function startRepairByImei(
  rawImei: string,
  technicianName: string,
): Promise<DirectRepairStartResult> {
  const imei = normalizeImei(rawImei);
  if (!isValidImei(imei)) {
    throw new Error("IMEI must be exactly 15 digits.");
  }

  const techName = technicianName.trim() || "Technician";
  const now = Timestamp.now();

  try {
    const existing = await findLatestDeviceByImei(imei);
    if (existing) {
      const ref = doc(db, DEVICES_COLLECTION, existing.id);
      await updateDoc(ref, {
        status: "in_progress",
        repairState: "running",
        assignedTechnicianName: techName,
        repairStartedAt: existing.repairStartedAt
          ? Timestamp.fromDate(existing.repairStartedAt)
          : now,
        timerLastStartedAt: now,
        repairCompletedAt: null,
      });
      return { deviceId: existing.id, imei, created: false };
    }

    const createdRef = await addDoc(collection(db, DEVICES_COLLECTION), {
      imei,
      scannedAt: serverTimestamp(),
      status: "in_progress",
      createdByUid: "repair-direct",
      createdByName: techName,
      deviceType: null,
      model: null,
      notes: null,
      assignedTechnicianName: techName,
      repairState: "running",
      repairStartedAt: now,
      repairCompletedAt: null,
      timerLastStartedAt: now,
      elapsedSeconds: 0,
    });

    return { deviceId: createdRef.id, imei, created: true };
  } catch (error) {
    throw new Error(
      error instanceof Error ? error.message : "Unable to start repair from IMEI scan.",
    );
  }
}

export async function getDeviceById(deviceId: string): Promise<DeviceRecord | null> {
  const ref = doc(db, DEVICES_COLLECTION, deviceId);
  try {
    const snapshot = await getDoc(ref);
    if (!snapshot.exists()) {
      return null;
    }
    return mapDeviceRecord(snapshot.id, snapshot.data());
  } catch (error) {
    throw new Error(
      error instanceof Error ? error.message : "Unable to load device row.",
    );
  }
}
