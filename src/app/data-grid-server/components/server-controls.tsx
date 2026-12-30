"use client";

import * as React from "react";

import { Label } from "@/registry/bases/radix/ui/label";
import { Switch } from "@/registry/bases/radix/ui/switch";

import { fakeServer } from "../lib/fake-server";

export function ServerControls() {
  const { delay, isNextLoadFailing } = React.useSyncExternalStore(
    fakeServer.subscribe,
    fakeServer.getState,
    fakeServer.getInitialState,
  );
  const id = React.useId();

  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
      <div className="flex items-center gap-2">
        <Label htmlFor={`${id}-delay`}>Server delay</Label>
        <input
          id={`${id}-delay`}
          type="range"
          value={delay}
          max={5000}
          step={250}
          className="accent-primary"
          onChange={(event) =>
            fakeServer.setState({ delay: event.target.valueAsNumber })
          }
        />
        <span className="w-16 text-muted-foreground tabular-nums">
          {delay.toLocaleString("en-US")} ms
        </span>
      </div>
      <div className="flex items-center gap-2">
        <Switch
          id={`${id}-fail`}
          checked={isNextLoadFailing}
          onCheckedChange={(checked) =>
            fakeServer.setState({ isNextLoadFailing: checked })
          }
        />
        <Label htmlFor={`${id}-fail`}>Fail the next load</Label>
      </div>
    </div>
  );
}
