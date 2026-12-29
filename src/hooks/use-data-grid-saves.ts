"use client";

import type { RowData, Table, TableOptions } from "@tanstack/react-table";

import { useIsoLayoutEffect } from "@base-ui/utils/useIsoLayoutEffect";
import { useValueAsRef } from "@base-ui/utils/useValueAsRef";
import * as React from "react";
import { toast } from "sonner";

import type {
  DataGridFeatures,
  SaveChanges,
  SaveFailure,
} from "@/lib/data-grid-features";
import type { DataGridSaves } from "@/lib/data-grid-saves";

import { announce, type DataGridMessages } from "@/lib/data-grid-announcer";

export function useDataGridSaves<TData extends RowData>(
  tableRef: React.RefObject<Table<DataGridFeatures, TData> | null>,
  data: readonly TData[],
  saveChanges: TableOptions<DataGridFeatures, TData>["saveChanges"],
  messagesRef: React.RefObject<Required<DataGridMessages>>,
) {
  const [saves, setSaves] = React.useState<DataGridSaves | null>(null);
  const saveChangesRef = useValueAsRef(saveChanges);
  const isEnabled = !!saveChanges;
  const toastIdRef = React.useRef<string | number>(undefined);

  useIsoLayoutEffect(() => {
    if (!isEnabled) return;
    tableRef.current?.connectSaves({
      data,
      getSaveChanges: () => saveChangesRef.current as SaveChanges | undefined,
      onLoad: (loadedSaves) => {
        setSaves(loadedSaves);
        if (toastIdRef.current === undefined) return;
        toast.dismiss(toastIdRef.current);
        toastIdRef.current = undefined;
      },
      onFail: (failure) => toastSaveFailure(failure, toastIdRef),
      onRefuse: (cellErrors) =>
        announce(messagesRef.current.cellsRefused(cellErrors)),
    });
  }, [tableRef, data, isEnabled, saveChangesRef, messagesRef]);

  return React.useMemo(() => saves?.getData(data) ?? data, [saves, data]);
}

function toastSaveFailure(
  { count, error, retry, dismiss }: SaveFailure,
  toastIdRef: React.RefObject<string | number | undefined>,
) {
  const id = toast.error(
    `Couldn't save ${count.toLocaleString()} ${count === 1 ? "change" : "changes"}`,
    {
      id: toastIdRef.current,
      description: error instanceof Error ? error.message : undefined,
      duration: Number.POSITIVE_INFINITY,
      action: {
        label: "Retry",
        onClick: () => {
          toastIdRef.current = undefined;
          if (retry() === 0) {
            toast.info(
              "Nothing to retry because the cells have changed or aren't loaded",
            );
          }
        },
      },
      onDismiss: () => {
        if (toastIdRef.current !== id) return;
        toastIdRef.current = undefined;
        dismiss();
      },
    },
  );
  toastIdRef.current = id;
}
