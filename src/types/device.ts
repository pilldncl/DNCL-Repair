export type DeviceStatus =
  | "scanned"
  | "waiting_to_assign"
  | "in_progress"
  | "paused"
  | "done";

export type RepairState = "idle" | "running" | "paused" | "done";

export interface DeviceRecord {
  id: string;
  imei: string;
  scannedAt: Date | null;
  status: DeviceStatus;
  createdByUid: string;
  createdByName: string;
  deviceType: string | null;
  model: string | null;
  notes: string | null;
  assignedTechnicianName: string | null;
  repairState: RepairState;
  repairStartedAt: Date | null;
  repairCompletedAt: Date | null;
  timerLastStartedAt: Date | null;
  elapsedSeconds: number;
}

export interface DeviceInput {
  imei: string;
  createdByUid: string;
  createdByName: string;
  status: DeviceStatus;
  deviceType?: string | null;
  model?: string | null;
  notes?: string | null;
  assignedTechnicianName?: string | null;
  repairState?: RepairState;
  repairStartedAt?: Date | null;
  repairCompletedAt?: Date | null;
  timerLastStartedAt?: Date | null;
  elapsedSeconds?: number;
}
