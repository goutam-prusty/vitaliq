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
import { Loader2, ArrowRightLeft } from 'lucide-react';
import {
  convertMmolToMgDl,
  GLUCOSE_CONVERSION_FACTOR,
  glucoseResponseSchema,
  type GlucoseUnit,
  type GlucoseContext,
  type GlucoseCreateRequest,
  type GlucoseUpdateRequest,
} from '@vitaliq/contracts';
import { generateUuidV7 } from '@/lib/uuid';
import {
  computeTimePayload,
  extractLocalFromRecord,
  getNowInTimezone,
  getDefaultTimezone,
} from '@/lib/timezone';
import { apiClient, ProblemDetailsError } from '@/lib/api-client';
import { GLUCOSE_CONTEXT_LABELS, type GlucoseResponse, type DeviceResponse } from './glucose-types';

export interface GlucoseFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode?: 'create' | 'edit';
  initialReading?: GlucoseResponse | null;
  defaultUnit?: GlucoseUnit;
  devices?: DeviceResponse[];
  userTimezone?: string;
  onSuccess: (reading: GlucoseResponse) => void;
}

interface GlucoseFormContentProps {
  mode: 'create' | 'edit';
  initialReading?: GlucoseResponse | null;
  defaultUnit: GlucoseUnit;
  devices: DeviceResponse[];
  activeTz: string;
  onClose: () => void;
  onSuccess: (reading: GlucoseResponse) => void;
}

function GlucoseFormContent({
  mode,
  initialReading,
  defaultUnit,
  devices,
  activeTz,
  onClose,
  onSuccess,
}: GlucoseFormContentProps) {
  // Client-generated UUID initialized once on mount
  const [clientRecordId] = React.useState<string>(() => generateUuidV7());

  const initialExtracted = React.useMemo(() => {
    if (mode === 'edit' && initialReading) {
      return extractLocalFromRecord(initialReading.measured_at, initialReading.tz_offset_minutes);
    }
    return getNowInTimezone(activeTz);
  }, [mode, initialReading, activeTz]);

  const [unit, setUnit] = React.useState<GlucoseUnit>(() => {
    if (mode === 'edit' && initialReading) return initialReading.original_unit;
    return defaultUnit;
  });

  const [valueStr, setValueStr] = React.useState<string>(() => {
    if (mode === 'edit' && initialReading) return String(initialReading.original_value);
    return defaultUnit === 'mmol_l' ? '5.3' : '95.0';
  });

  const [context, setContext] = React.useState<GlucoseContext>(() => {
    if (mode === 'edit' && initialReading) return initialReading.context;
    return 'fasting';
  });

  const [minutesAfterMeal, setMinutesAfterMeal] = React.useState<string>(() => {
    if (mode === 'edit' && initialReading && initialReading.minutes_after_meal !== null) {
      return String(initialReading.minutes_after_meal);
    }
    return '120';
  });

  const [localDate, setLocalDate] = React.useState<string>(initialExtracted.localDate);
  const [localTime, setLocalTime] = React.useState<string>(initialExtracted.localTime);

  const [deviceId, setDeviceId] = React.useState<string>(() => {
    if (mode === 'edit' && initialReading) {
      return typeof initialReading.device?.id === 'string' ? initialReading.device.id : '';
    }
    return '';
  });

  const [notes, setNotes] = React.useState<string>(() =>
    mode === 'edit' && initialReading ? initialReading.notes || '' : '',
  );

  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});
  const [apiError, setApiError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  // Compute live canonical preview
  const numVal = parseFloat(valueStr);
  const canonicalPreview = React.useMemo(() => {
    if (isNaN(numVal) || numVal <= 0) return null;
    if (unit === 'mmol_l') {
      return convertMmolToMgDl(numVal);
    }
    return Math.round(numVal * 100) / 100;
  }, [numVal, unit]);

  const validateForm = (): boolean => {
    const errors: Record<string, string> = {};

    if (isNaN(numVal) || numVal <= 0) {
      errors.value = 'A valid positive glucose value is required.';
    } else if (numVal > 9999.99) {
      errors.value = 'Value exceeds maximum permitted measurement (9999.99).';
    } else if (canonicalPreview !== null && (canonicalPreview < 10 || canonicalPreview > 1500)) {
      errors.value = 'Canonical glucose must be between 10 and 1500 mg/dL.';
    }

    if (context === 'after_meal') {
      const parsedMins = parseInt(minutesAfterMeal, 10);
      if (minutesAfterMeal.trim() && (isNaN(parsedMins) || parsedMins < 0 || parsedMins > 32767)) {
        errors.minutesAfterMeal = 'Minutes after meal must be between 0 and 32767.';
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
      const roundedOriginal = Math.round(numVal * 100) / 100;
      const canonicalVal = unit === 'mmol_l' ? convertMmolToMgDl(roundedOriginal) : roundedOriginal;

      const mins =
        context === 'after_meal' && minutesAfterMeal.trim() ? parseInt(minutesAfterMeal, 10) : null;

      if (mode === 'edit' && initialReading) {
        const updateBody: GlucoseUpdateRequest = {
          base_version: initialReading.version,
          original_value: roundedOriginal,
          original_unit: unit,
          value_mg_dl: canonicalVal,
          measured_at: timePayload.measured_at,
          tz_offset_minutes: timePayload.tz_offset_minutes,
          tz_id: timePayload.tz_id,
          local_date: timePayload.local_date,
          context,
          minutes_after_meal: mins,
          device_id: deviceId || null,
          notes: notes.trim() ? notes.trim() : null,
        };

        const updated = await apiClient.patch<GlucoseUpdateRequest, GlucoseResponse>(
          `/api/v1/glucose-readings/${initialReading.id}`,
          updateBody,
          glucoseResponseSchema,
        );

        onSuccess(updated);
        onClose();
      } else {
        // Create mode
        const createBody: GlucoseCreateRequest = {
          original_value: roundedOriginal,
          original_unit: unit,
          value_mg_dl: canonicalVal,
          measured_at: timePayload.measured_at,
          tz_offset_minutes: timePayload.tz_offset_minutes,
          tz_id: timePayload.tz_id,
          local_date: timePayload.local_date,
          context,
          minutes_after_meal: mins,
          device_id: deviceId || null,
          notes: notes.trim() ? notes.trim() : null,
        };

        const created = await apiClient.put<GlucoseCreateRequest, GlucoseResponse>(
          `/api/v1/glucose-readings/${clientRecordId}`,
          createBody,
          glucoseResponseSchema,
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
          setApiError(err.problem.detail || err.problem.title || 'Failed to save glucose reading.');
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
        {/* Value and Unit Toggle */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
          <div className="sm:col-span-2 space-y-1.5">
            <Label htmlFor="glucose-value">Glucose Value *</Label>
            <Input
              id="glucose-value"
              data-testid="glucose-input-value"
              type="number"
              step="0.01"
              min="0.1"
              max="9999.99"
              required
              value={valueStr}
              onChange={(e) => setValueStr(e.target.value)}
              aria-invalid={Boolean(fieldErrors.value)}
              aria-describedby={fieldErrors.value ? 'glucose-value-error' : undefined}
              className={fieldErrors.value ? 'border-red-500 focus-visible:ring-red-500' : ''}
            />
            {fieldErrors.value && (
              <p
                id="glucose-value-error"
                role="alert"
                className="text-xs text-red-600 dark:text-red-400"
              >
                {fieldErrors.value}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label>Unit *</Label>
            <div
              role="radiogroup"
              aria-label="Glucose Measurement Unit"
              className="flex h-9 rounded-md border border-slate-300 p-0.5 bg-slate-100 dark:border-slate-700 dark:bg-slate-800"
            >
              <button
                type="button"
                role="radio"
                aria-checked={unit === 'mg_dl'}
                data-testid="glucose-unit-mgdl"
                onClick={() => setUnit('mg_dl')}
                className={`flex-1 rounded text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-sky-500 ${
                  unit === 'mg_dl'
                    ? 'bg-white text-sky-700 shadow-xs dark:bg-slate-900 dark:text-sky-300'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                }`}
              >
                mg/dL
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={unit === 'mmol_l'}
                data-testid="glucose-unit-mmoll"
                onClick={() => setUnit('mmol_l')}
                className={`flex-1 rounded text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-sky-500 ${
                  unit === 'mmol_l'
                    ? 'bg-white text-sky-700 shadow-xs dark:bg-slate-900 dark:text-sky-300'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                }`}
              >
                mmol/L
              </button>
            </div>
          </div>
        </div>

        {/* Canonical Conversion Preview */}
        {canonicalPreview !== null && (
          <div className="flex items-center gap-2 rounded-lg bg-slate-50 border border-slate-200 p-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
            <ArrowRightLeft className="h-3.5 w-3.5 text-sky-600 shrink-0" aria-hidden="true" />
            <span>
              Canonical Stored Value:{' '}
              <strong className="font-mono text-slate-900 dark:text-slate-100">
                {canonicalPreview} mg/dL
              </strong>
              {unit === 'mmol_l' && (
                <span className="text-slate-400 ml-1">
                  (standard factor {GLUCOSE_CONVERSION_FACTOR})
                </span>
              )}
            </span>
          </div>
        )}

        {/* Context and Minutes After Meal */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="glucose-context">Measurement Context *</Label>
            <Select
              id="glucose-context"
              data-testid="glucose-select-context"
              value={context}
              onChange={(e) => setContext(e.target.value as GlucoseContext)}
            >
              {Object.entries(GLUCOSE_CONTEXT_LABELS).map(([cKey, cLabel]) => (
                <option key={cKey} value={cKey}>
                  {cLabel}
                </option>
              ))}
            </Select>
          </div>

          {context === 'after_meal' ? (
            <div className="space-y-1.5" data-testid="minutes-after-meal-field">
              <Label htmlFor="glucose-minutes">Minutes After Meal</Label>
              <Input
                id="glucose-minutes"
                data-testid="glucose-input-minutes"
                type="number"
                min="0"
                max="32767"
                placeholder="e.g. 120"
                value={minutesAfterMeal}
                onChange={(e) => setMinutesAfterMeal(e.target.value)}
                aria-invalid={Boolean(fieldErrors.minutesAfterMeal)}
              />
              {fieldErrors.minutesAfterMeal && (
                <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                  {fieldErrors.minutesAfterMeal}
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-1.5 opacity-40 pointer-events-none">
              <Label htmlFor="glucose-minutes-disabled">Minutes After Meal</Label>
              <Input
                id="glucose-minutes-disabled"
                type="text"
                disabled
                readOnly
                value=""
                placeholder="Applies only to after meal"
              />
            </div>
          )}
        </div>

        {/* Date & Time */}
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="glucose-date">Date *</Label>
            <Input
              id="glucose-date"
              data-testid="glucose-input-date"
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
            <Label htmlFor="glucose-time">Time *</Label>
            <Input
              id="glucose-time"
              data-testid="glucose-input-time"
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

        {/* Device */}
        <div className="space-y-1.5">
          <Label htmlFor="glucose-device">Glucometer / Device</Label>
          <Select
            id="glucose-device"
            data-testid="glucose-select-device"
            value={deviceId}
            onChange={(e) => setDeviceId(e.target.value)}
          >
            <option value="">Manual Entry (No device selected)</option>
            {devices.map((d) => (
              <option key={d.id} value={d.id}>
                {d.manufacturer} {d.model} {d.serial_hint ? `(${d.serial_hint})` : ''}
              </option>
            ))}
          </Select>
        </div>

        {/* Notes */}
        <div className="space-y-1.5">
          <Label htmlFor="glucose-notes">Notes (optional)</Label>
          <Textarea
            id="glucose-notes"
            data-testid="glucose-input-notes"
            placeholder="e.g. Fasting 10 hours overnight"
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
            data-testid="glucose-submit-button"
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

export function GlucoseFormDialog({
  open,
  onOpenChange,
  mode = 'create',
  initialReading,
  defaultUnit = 'mg_dl',
  devices = [],
  userTimezone,
  onSuccess,
}: GlucoseFormDialogProps) {
  const activeTz = userTimezone || getDefaultTimezone();

  const titleText = mode === 'edit' ? 'Edit Glucose Reading' : 'Log Blood Glucose Reading';
  const formKey = `${mode}-${initialReading?.id ?? 'new'}-${defaultUnit}`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-lg max-h-[90vh] overflow-y-auto"
        aria-describedby="glucose-dialog-desc"
      >
        <DialogHeader>
          <DialogTitle>{titleText}</DialogTitle>
          <DialogDescription id="glucose-dialog-desc">
            Enter the measured glucose concentration. Original entered values and units are
            permanently preserved alongside canonical mg/dL conversions.
          </DialogDescription>
        </DialogHeader>

        {open && (
          <GlucoseFormContent
            key={formKey}
            mode={mode}
            initialReading={initialReading}
            defaultUnit={defaultUnit}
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
