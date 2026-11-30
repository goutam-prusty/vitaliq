'use client';

import * as React from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { AlertTriangle, Loader2 } from 'lucide-react';
import {
  evaluateBloodPressureWarnings,
  bloodPressureResponseSchema,
  type BloodPressureArm,
  type BloodPressurePosition,
  type BloodPressureCreateRequest,
  type BloodPressureUpdateRequest,
} from '@vitaliq/contracts';
import { generateUuidV7 } from '@/lib/uuid';
import {
  computeTimePayload,
  extractLocalFromRecord,
  getNowInTimezone,
  getDefaultTimezone,
} from '@/lib/timezone';
import { apiClient, ProblemDetailsError } from '@/lib/api-client';
import type { BloodPressureResponse, DeviceResponse } from './bp-types';

export interface BpFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode?: 'create' | 'edit';
  initialReading?: BloodPressureResponse | null;
  repeatSession?: {
    sessionId: string;
    nextIndex: number;
    arm?: BloodPressureArm;
    position?: BloodPressurePosition;
    deviceId?: string | null;
  } | null;
  devices?: DeviceResponse[];
  userTimezone?: string;
  onSuccess: (reading: BloodPressureResponse) => void;
}

interface BpFormContentProps {
  mode: 'create' | 'edit';
  initialReading?: BloodPressureResponse | null;
  repeatSession?: {
    sessionId: string;
    nextIndex: number;
    arm?: BloodPressureArm;
    position?: BloodPressurePosition;
    deviceId?: string | null;
  } | null;
  devices: DeviceResponse[];
  activeTz: string;
  onClose: () => void;
  onSuccess: (reading: BloodPressureResponse) => void;
}

function BpFormContent({
  mode,
  initialReading,
  repeatSession,
  devices,
  activeTz,
  onClose,
  onSuccess,
}: BpFormContentProps) {
  // Client-generated UUID initialized once on mount
  const [clientRecordId] = React.useState<string>(() => generateUuidV7());

  const initialExtracted = React.useMemo(() => {
    if (mode === 'edit' && initialReading) {
      return extractLocalFromRecord(initialReading.measured_at, initialReading.tz_offset_minutes);
    }
    return getNowInTimezone(activeTz);
  }, [mode, initialReading, activeTz]);

  const [systolic, setSystolic] = React.useState<string>(() =>
    mode === 'edit' && initialReading ? String(initialReading.systolic_mmhg) : '120',
  );
  const [diastolic, setDiastolic] = React.useState<string>(() =>
    mode === 'edit' && initialReading ? String(initialReading.diastolic_mmhg) : '80',
  );
  const [pulse, setPulse] = React.useState<string>(() => {
    if (mode === 'edit' && initialReading) {
      return initialReading.pulse_bpm !== null ? String(initialReading.pulse_bpm) : '';
    }
    return '72';
  });

  const [localDate, setLocalDate] = React.useState<string>(initialExtracted.localDate);
  const [localTime, setLocalTime] = React.useState<string>(initialExtracted.localTime);

  const [arm, setArm] = React.useState<BloodPressureArm>(() => {
    if (mode === 'edit' && initialReading) return initialReading.arm || 'unknown';
    if (repeatSession?.arm) return repeatSession.arm;
    return 'unknown';
  });

  const [position, setPosition] = React.useState<BloodPressurePosition>(() => {
    if (mode === 'edit' && initialReading) return initialReading.body_position || 'unknown';
    if (repeatSession?.position) return repeatSession.position;
    return 'unknown';
  });

  const [deviceId, setDeviceId] = React.useState<string>(() => {
    if (mode === 'edit' && initialReading) {
      return typeof initialReading.device?.id === 'string' ? initialReading.device.id : '';
    }
    if (repeatSession?.deviceId) return repeatSession.deviceId;
    return '';
  });

  const [notes, setNotes] = React.useState<string>(() =>
    mode === 'edit' && initialReading ? initialReading.notes || '' : '',
  );

  const [isSession, setIsSession] = React.useState<boolean>(() => {
    if (repeatSession) return true;
    if (mode === 'edit' && initialReading?.session_id) return true;
    return false;
  });

  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});
  const [apiError, setApiError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  // Compute live soft warnings
  const parsedSys = parseInt(systolic, 10);
  const parsedDia = parseInt(diastolic, 10);
  const parsedPulse = pulse.trim() ? parseInt(pulse, 10) : null;

  const softWarnings = React.useMemo(() => {
    if (isNaN(parsedSys) || isNaN(parsedDia)) return [];
    return evaluateBloodPressureWarnings({
      systolic_mmhg: parsedSys,
      diastolic_mmhg: parsedDia,
      pulse_bpm: parsedPulse,
    });
  }, [parsedSys, parsedDia, parsedPulse]);

  const validateForm = (): boolean => {
    const errors: Record<string, string> = {};

    if (isNaN(parsedSys)) {
      errors.systolic = 'Systolic pressure is required.';
    } else if (parsedSys < 40 || parsedSys > 350) {
      errors.systolic = 'Systolic must be between 40 and 350 mmHg.';
    }

    if (isNaN(parsedDia)) {
      errors.diastolic = 'Diastolic pressure is required.';
    } else if (parsedDia < 20 || parsedDia > 250) {
      errors.diastolic = 'Diastolic must be between 20 and 250 mmHg.';
    }

    if (!isNaN(parsedSys) && !isNaN(parsedDia) && parsedSys <= parsedDia) {
      errors.systolic = 'Systolic must be greater than diastolic.';
    }

    if (pulse.trim() && parsedPulse !== null) {
      if (isNaN(parsedPulse) || parsedPulse < 20 || parsedPulse > 300) {
        errors.pulse = 'Pulse must be between 20 and 300 bpm.';
      }
    }

    if (!localDate) {
      errors.localDate = 'Measurement date is required.';
    }
    if (!localTime) {
      errors.localTime = 'Measurement time is required.';
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    setApiError(null);
    if (!validateForm()) return;

    setIsSubmitting(true);

    try {
      const timePayload = computeTimePayload(localDate, localTime, activeTz);

      if (mode === 'edit' && initialReading) {
        const updateBody: BloodPressureUpdateRequest = {
          base_version: initialReading.version,
          systolic_mmhg: parsedSys,
          diastolic_mmhg: parsedDia,
          pulse_bpm: parsedPulse,
          measured_at: timePayload.measured_at,
          tz_offset_minutes: timePayload.tz_offset_minutes,
          tz_id: timePayload.tz_id,
          local_date: timePayload.local_date,
          arm,
          body_position: position,
          device_id: deviceId || null,
          notes: notes.trim() ? notes.trim() : null,
        };

        const updated = await apiClient.patch<BloodPressureUpdateRequest, BloodPressureResponse>(
          `/api/v1/blood-pressure-readings/${initialReading.id}`,
          updateBody,
          bloodPressureResponseSchema,
        );

        onSuccess(updated);
        onClose();
      } else {
        // Create mode
        const createBody: BloodPressureCreateRequest = {
          systolic_mmhg: parsedSys,
          diastolic_mmhg: parsedDia,
          pulse_bpm: parsedPulse,
          measured_at: timePayload.measured_at,
          tz_offset_minutes: timePayload.tz_offset_minutes,
          tz_id: timePayload.tz_id,
          local_date: timePayload.local_date,
          arm,
          body_position: position,
          device_id: deviceId || null,
          session_id: repeatSession ? repeatSession.sessionId : isSession ? generateUuidV7() : null,
          session_index: repeatSession ? repeatSession.nextIndex : isSession ? 1 : null,
          notes: notes.trim() ? notes.trim() : null,
        };

        const created = await apiClient.put<BloodPressureCreateRequest, BloodPressureResponse>(
          `/api/v1/blood-pressure-readings/${clientRecordId}`,
          createBody,
          bloodPressureResponseSchema,
        );

        onSuccess(created);
        onClose();
      }
    } catch (err: unknown) {
      if (err instanceof ProblemDetailsError) {
        if (err.status === 409) {
          setApiError(
            'This reading was modified in another session (conflict). Please refresh to view the latest data.',
          );
        } else {
          setApiError(
            err.problem.detail || err.problem.title || 'Failed to save blood pressure reading.',
          );
        }
      } else if (err instanceof Error) {
        setApiError(err.message || 'An unexpected error occurred while saving.');
      } else {
        setApiError('Failed to save reading. Please check your network connection.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      {apiError && (
        <div
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300"
        >
          {apiError}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4 py-2" noValidate>
        {/* Systolic & Diastolic */}
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="bp-systolic">Systolic (mmHg) *</Label>
            <Input
              id="bp-systolic"
              data-testid="bp-input-systolic"
              type="number"
              min={40}
              max={350}
              required
              value={systolic}
              onChange={(e) => setSystolic(e.target.value)}
              aria-invalid={Boolean(fieldErrors.systolic)}
              aria-describedby={fieldErrors.systolic ? 'bp-systolic-error' : undefined}
              className={fieldErrors.systolic ? 'border-red-500 focus-visible:ring-red-500' : ''}
            />
            {fieldErrors.systolic && (
              <p
                id="bp-systolic-error"
                role="alert"
                className="text-xs text-red-600 dark:text-red-400"
              >
                {fieldErrors.systolic}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="bp-diastolic">Diastolic (mmHg) *</Label>
            <Input
              id="bp-diastolic"
              data-testid="bp-input-diastolic"
              type="number"
              min={20}
              max={250}
              required
              value={diastolic}
              onChange={(e) => setDiastolic(e.target.value)}
              aria-invalid={Boolean(fieldErrors.diastolic)}
              aria-describedby={fieldErrors.diastolic ? 'bp-diastolic-error' : undefined}
              className={fieldErrors.diastolic ? 'border-red-500 focus-visible:ring-red-500' : ''}
            />
            {fieldErrors.diastolic && (
              <p
                id="bp-diastolic-error"
                role="alert"
                className="text-xs text-red-600 dark:text-red-400"
              >
                {fieldErrors.diastolic}
              </p>
            )}
          </div>
        </div>

        {/* Pulse */}
        <div className="space-y-1.5">
          <Label htmlFor="bp-pulse">Pulse (bpm) (optional)</Label>
          <Input
            id="bp-pulse"
            data-testid="bp-input-pulse"
            type="number"
            min={20}
            max={300}
            placeholder="e.g. 72"
            value={pulse}
            onChange={(e) => setPulse(e.target.value)}
            aria-invalid={Boolean(fieldErrors.pulse)}
            aria-describedby={fieldErrors.pulse ? 'bp-pulse-error' : undefined}
          />
          {fieldErrors.pulse && (
            <p id="bp-pulse-error" role="alert" className="text-xs text-red-600 dark:text-red-400">
              {fieldErrors.pulse}
            </p>
          )}
        </div>

        {/* Inline Soft Warnings Display */}
        {softWarnings.length > 0 && (
          <div
            role="status"
            data-testid="bp-soft-warning"
            className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-300"
          >
            <div className="flex items-center gap-1.5 font-semibold text-amber-900 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
              <span>Plausibility Notice (Non-blocking):</span>
            </div>
            <ul className="mt-1 list-disc pl-5 space-y-0.5">
              {softWarnings.map((msg, i) => (
                <li key={i}>{msg}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Date & Time */}
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="bp-date">Date *</Label>
            <Input
              id="bp-date"
              data-testid="bp-input-date"
              type="date"
              required
              value={localDate}
              onChange={(e) => setLocalDate(e.target.value)}
              aria-invalid={Boolean(fieldErrors.localDate)}
            />
            {fieldErrors.localDate && (
              <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                {fieldErrors.localDate}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="bp-time">Time *</Label>
            <Input
              id="bp-time"
              data-testid="bp-input-time"
              type="time"
              required
              value={localTime}
              onChange={(e) => setLocalTime(e.target.value)}
              aria-invalid={Boolean(fieldErrors.localTime)}
            />
            {fieldErrors.localTime && (
              <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                {fieldErrors.localTime}
              </p>
            )}
          </div>
        </div>

        {/* Arm and Body Position */}
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="bp-arm">Arm</Label>
            <Select
              id="bp-arm"
              data-testid="bp-select-arm"
              value={arm}
              onChange={(e) => setArm(e.target.value as BloodPressureArm)}
            >
              <option value="unknown">Unknown / Unspecified</option>
              <option value="left">Left Arm</option>
              <option value="right">Right Arm</option>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="bp-position">Position</Label>
            <Select
              id="bp-position"
              data-testid="bp-select-position"
              value={position}
              onChange={(e) => setPosition(e.target.value as BloodPressurePosition)}
            >
              <option value="unknown">Unknown / Unspecified</option>
              <option value="sitting">Sitting</option>
              <option value="standing">Standing</option>
              <option value="lying">Lying down</option>
            </Select>
          </div>
        </div>

        {/* Device Selection */}
        <div className="space-y-1.5">
          <Label htmlFor="bp-device">Measurement Device</Label>
          <Select
            id="bp-device"
            data-testid="bp-select-device"
            value={deviceId}
            onChange={(e) => setDeviceId(e.target.value)}
          >
            <option value="">Manual Entry (No hardware device selected)</option>
            {devices.map((d) => (
              <option key={d.id} value={d.id}>
                {d.manufacturer} {d.model} {d.serial_hint ? `(${d.serial_hint})` : ''}
              </option>
            ))}
          </Select>
        </div>

        {/* Measurement Session Checkbox */}
        {mode === 'create' && !repeatSession && (
          <div className="flex items-center gap-2 pt-1">
            <input
              id="bp-session-check"
              data-testid="bp-checkbox-session"
              type="checkbox"
              checked={isSession}
              onChange={(e) => setIsSession(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
            />
            <Label
              htmlFor="bp-session-check"
              className="text-xs text-slate-700 dark:text-slate-300 font-normal cursor-pointer"
            >
              Record as part of a measurement session (allows repeat readings and computed session
              average)
            </Label>
          </div>
        )}

        {/* Notes */}
        <div className="space-y-1.5">
          <Label htmlFor="bp-notes">Notes (optional)</Label>
          <Textarea
            id="bp-notes"
            data-testid="bp-input-notes"
            placeholder="e.g. Measured after 5 minutes seated rest"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
          />
        </div>

        <DialogFooter className="pt-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            data-testid="bp-submit-button"
            disabled={isSubmitting}
            className="gap-2"
          >
            {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            <span>{mode === 'edit' ? 'Update Reading' : 'Save Reading'}</span>
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}

export function BpFormDialog({
  open,
  onOpenChange,
  mode = 'create',
  initialReading,
  repeatSession,
  devices = [],
  userTimezone,
  onSuccess,
}: BpFormDialogProps) {
  const activeTz = userTimezone || getDefaultTimezone();

  const titleText =
    mode === 'edit'
      ? 'Edit Blood Pressure Reading'
      : repeatSession
        ? `Repeat Reading (Session Measurement #${repeatSession.nextIndex})`
        : 'Log Blood Pressure Reading';

  const formKey = `${mode}-${initialReading?.id ?? 'new'}-${repeatSession?.sessionId ?? 'none'}-${repeatSession?.nextIndex ?? 0}`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-lg max-h-[90vh] overflow-y-auto"
        aria-describedby="bp-dialog-desc"
      >
        <DialogHeader>
          <DialogTitle>{titleText}</DialogTitle>
          <DialogDescription id="bp-dialog-desc">
            Record systolic and diastolic measurements. Missing values render as gaps. Soft warnings
            are informational and will not prevent saving.
          </DialogDescription>
        </DialogHeader>

        {open && (
          <BpFormContent
            key={formKey}
            mode={mode}
            initialReading={initialReading}
            repeatSession={repeatSession}
            devices={devices}
            activeTz={activeTz}
            onClose={() => onOpenChange(false)}
            onSuccess={onSuccess}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
