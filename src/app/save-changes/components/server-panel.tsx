"use client";

import { cn } from "cn";
import * as React from "react";

import { Button } from "@/registry/bases/radix/ui/button";
import { Label } from "@/registry/bases/radix/ui/label";
import { Slider } from "@/registry/bases/radix/ui/slider";
import { Switch } from "@/registry/bases/radix/ui/switch";

import {
  fakeServer,
  MAX_PRICE,
  type SaveLogEntry,
  type ServerSettings,
} from "../lib/fake-server";

const STATUS_CLASS_NAMES: Record<SaveLogEntry["status"], string> = {
  saving: "text-muted-foreground",
  saved: "text-emerald-600 dark:text-emerald-400",
  refused: "text-amber-600 dark:text-amber-400",
  failed: "text-destructive",
};

const SWITCHES = [
  { key: "isNextSaveFailing", label: "Fail the next save" },
  { key: "isRefusingPrices", label: `Refuse prices over $${MAX_PRICE}` },
  { key: "isRefetchingLate", label: "Refetches return old data" },
] satisfies { key: keyof ServerSettings; label: string }[];

interface ServerPanelProps {
  height: number;
}

export function ServerPanel({ height }: ServerPanelProps) {
  const { settings, log } = React.useSyncExternalStore(
    fakeServer.subscribe,
    fakeServer.getState,
    fakeServer.getInitialState,
  );
  const id = React.useId();

  return (
    <aside
      data-grid-popover=""
      aria-label="Fake server"
      style={{ height }}
      className="flex flex-col gap-4 rounded-md border p-4 text-sm"
    >
      <SettingSlider
        label="Delay"
        text={`${settings.delay.toLocaleString("en-US")} ms`}
        value={settings.delay}
        max={5000}
        step={250}
        onValueChange={(delay) => fakeServer.setSettings({ delay })}
      />
      <SettingSlider
        label="Random failures"
        text={`${settings.failRate}%`}
        value={settings.failRate}
        max={100}
        step={5}
        onValueChange={(failRate) => fakeServer.setSettings({ failRate })}
      />
      {SWITCHES.map(({ key, label }) => (
        <div key={key} className="flex items-center justify-between gap-2">
          <Label htmlFor={`${id}-${key}`}>{label}</Label>
          <Switch
            id={`${id}-${key}`}
            checked={settings[key]}
            onCheckedChange={(checked) =>
              fakeServer.setSettings({ [key]: checked })
            }
          />
        </div>
      ))}
      <div className="flex items-center justify-between border-t pt-3">
        <h2 className="font-medium">Sent to the server</h2>
        <Button variant="ghost" size="sm" onClick={fakeServer.clearLog}>
          Clear
        </Button>
      </div>
      <ol
        aria-label="Saves, newest first"
        className="-mx-4 min-h-0 flex-1 overflow-y-auto px-4"
      >
        {log.map((entry) => (
          <li key={entry.id} className="border-b py-2 last:border-0">
            <div className="flex justify-between gap-2">
              <span>
                <span className="text-muted-foreground tabular-nums">
                  {entry.id}.
                </span>{" "}
                {entry.reason}
              </span>
              <span className={cn(STATUS_CLASS_NAMES[entry.status])}>
                {entry.message ?? entry.status}
              </span>
            </div>
            <div className="text-xs text-muted-foreground">
              {entry.summary}
              {entry.detail && (
                <div className="whitespace-pre-line">{entry.detail}</div>
              )}
            </div>
          </li>
        ))}
      </ol>
    </aside>
  );
}

interface SettingSliderProps {
  label: string;
  text: string;
  value: number;
  max: number;
  step: number;
  onValueChange: (value: number) => void;
}

function SettingSlider({
  label,
  text,
  value,
  max,
  step,
  onValueChange,
}: SettingSliderProps) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex justify-between">
        <span>{label}</span>
        <span className="text-muted-foreground tabular-nums">{text}</span>
      </div>
      <Slider
        aria-label={label}
        value={[value]}
        max={max}
        step={step}
        onValueChange={([next = 0]) => onValueChange(next)}
      />
    </div>
  );
}
