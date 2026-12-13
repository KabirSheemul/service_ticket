/**
 * Controlled: `value`, `onChange`, optional `ticketId`, `version`, `onVersionChange` for PATCH save.
 * Default export: local state only (mounted as `<IntakeExtras />` on ticket create).
 */
"use client";

import { useCallback, useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api, type ApiErrorBody } from "@/lib/api";

export type AccessoriesValue = {
  simTray: boolean;
  sim: boolean;
  sd: boolean;
  cover: boolean;
  charger: boolean;
};

export type IntakeExtrasValue = {
  accessories: AccessoriesValue;
  conditionNotes: string;
};

const CHECKLIST: { key: keyof AccessoriesValue; label: string }[] = [
  { key: "simTray", label: "SIM tray" },
  { key: "sim", label: "SIM card" },
  { key: "sd", label: "SD card" },
  { key: "cover", label: "Cover / case" },
  { key: "charger", label: "Charger" },
];

function emptyAccessories(): AccessoriesValue {
  return {
    simTray: false,
    sim: false,
    sd: false,
    cover: false,
    charger: false,
  };
}

type FieldsProps = {
  value: IntakeExtrasValue;
  onChange: (value: IntakeExtrasValue) => void;
  ticketId?: string;
  version?: number;
  onVersionChange?: (version: number) => void;
};

function IntakeExtrasFields({
  value,
  onChange,
  ticketId,
  version,
  onVersionChange,
}: FieldsProps) {
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const setAccessory = useCallback(
    (key: keyof AccessoriesValue, checked: boolean) => {
      onChange({
        ...value,
        accessories: { ...value.accessories, [key]: checked },
      });
    },
    [onChange, value],
  );

  const saveExtras = useCallback(async () => {
    if (!ticketId || version === undefined) return;
    setSaving(true);
    setSaveError(null);
    try {
      const updated = await api<{ version: number }>(`/api/tickets/${ticketId}`, {
        method: "PATCH",
        body: {
          version,
          accessoriesJson: value.accessories,
          conditionNotes: value.conditionNotes || null,
        },
      } as unknown as Parameters<typeof api>[1]);
      onVersionChange?.(updated.version);
    } catch (err) {
      const message =
        err && typeof err === "object" && "error" in err
          ? (err as ApiErrorBody).error.message
          : "Could not save intake extras";
      setSaveError(message);
    } finally {
      setSaving(false);
    }
  }, [ticketId, version, value, onVersionChange]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label>Accessories received</Label>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {CHECKLIST.map((item) => (
            <label
              key={item.key}
              className="flex min-w-[8.5rem] items-center gap-2 text-sm"
            >
              <Checkbox
                checked={value.accessories[item.key]}
                onCheckedChange={(checked) =>
                  setAccessory(item.key, checked === true)
                }
              />
              <span>{item.label}</span>
            </label>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="condition-notes">Condition notes</Label>
        <Textarea
          id="condition-notes"
          rows={3}
          value={value.conditionNotes}
          onChange={(event) =>
            onChange({ ...value, conditionNotes: event.target.value })
          }
          placeholder="Scratches, dents, water damage, missing parts…"
        />
      </div>

      {ticketId && version !== undefined ? (
        <div className="flex flex-col gap-2">
          {saveError ? (
            <p className="text-destructive text-sm" role="alert">
              {saveError}
            </p>
          ) : null}
          <Button type="button" disabled={saving} onClick={() => void saveExtras()}>
            {saving ? "Saving…" : "Save accessories & condition"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

type ControlledProps = {
  value: IntakeExtrasValue;
  onChange: (value: IntakeExtrasValue) => void;
  ticketId?: string;
  version?: number;
  onVersionChange?: (version: number) => void;
};

export function IntakeExtrasControlled(props: ControlledProps) {
  return <IntakeExtrasFields {...props} />;
}

export function IntakeExtras() {
  const [value, setValue] = useState<IntakeExtrasValue>({
    accessories: emptyAccessories(),
    conditionNotes: "",
  });

  return <IntakeExtrasFields value={value} onChange={setValue} />;
}