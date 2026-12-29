"use client";

import { cn } from "cn";
import * as React from "react";

import { Label } from "@/registry/bases/radix/ui/label";
import { Slider } from "@/registry/bases/radix/ui/slider";
import { Switch } from "@/registry/bases/radix/ui/switch";

import { fakeServer, MAX_PRICE, type SaveLogEntry } from "../lib/fake-server";

const STATUS_CLASS_NAMES: Record<SaveLogEntry["status"], string> = {
  saving: "text-muted-foreground",
  saved: "text-emerald-700 dark:text-emerald-400",
  refused: "text-amber-700 dark:text-amber-400",
  failed: "text-destructive",
};

interface ServerPanelProps {
  height: number;
  isSaving: boolean;
}

export function ServerPanel({ height, isSaving }: ServerPanelProps) {
  const { delay, isNextSaveFailing, log } = React.useSyncExternalStore(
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
      <div className="flex justify-between">
        <span>Delay</span>
        <span className="text-muted-foreground tabular-nums">
          {delay.toLocaleString("en-US")} ms
        </span>
      </div>
      <Slider
        aria-label="Delay"
        value={[delay]}
        max={5000}
        step={250}
        onValueChange={([nextDelay = 0]) =>
          fakeServer.setState({ delay: nextDelay })
        }
      />
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id}>Fail the next save</Label>
        <Switch
          id={id}
          checked={isNextSaveFailing}
          onCheckedChange={(checked) =>
            fakeServer.setState({ isNextSaveFailing: checked })
          }
        />
      </div>
      <p className="text-muted-foreground">
        The server refuses prices over ${MAX_PRICE}.
      </p>
      <div className="flex items-center justify-between border-t pt-4">
        <h2 className="font-medium">Saves</h2>
        <span className="text-muted-foreground">
          {isSaving ? "Saving…" : "All changes saved"}
        </span>
      </div>
      <ol
        aria-label="Saves, newest first"
        className="-mx-4 min-h-0 flex-1 overflow-y-auto px-4"
      >
        {log.map((entry) => (
          <li
            key={entry.id}
            className="flex justify-between gap-2 border-b py-2 last:border-0"
          >
            <span>{entry.summary}</span>
            <span className={cn(STATUS_CLASS_NAMES[entry.status])}>
              {entry.status}
            </span>
          </li>
        ))}
      </ol>
    </aside>
  );
}
