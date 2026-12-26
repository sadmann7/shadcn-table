"use client";

import * as React from "react";

import type { Task } from "@/db/schema";
import type { InferDataTableFacets } from "@/lib/data-table-config";
import type { DataTableRowAction } from "@/lib/data-table-types";
import type { Direction, FilterMode } from "@/lib/flag";

import { DataTable } from "@/registry/bases/radix/components/data-table/data-table";
import { DataTableAdvancedToolbar } from "@/registry/bases/radix/components/data-table/data-table-advanced-toolbar";
import { DataTableCommandFilterMenu } from "@/registry/bases/radix/components/data-table/data-table-command-filter-menu";
import { DataTableFilterMenu } from "@/registry/bases/radix/components/data-table/data-table-filter-menu";
import { DataTableSortMenu } from "@/registry/bases/radix/components/data-table/data-table-sort-menu";
import { DataTableToolbar } from "@/registry/bases/radix/components/data-table/data-table-toolbar";
import { useDataTable } from "@/registry/bases/radix/hooks/use-data-table";
import { useDataTableUrlState } from "@/registry/bases/radix/hooks/use-data-table-url-state";
import { DirectionProvider } from "@/registry/bases/radix/ui/direction";

import { getTaskCounts } from "../lib/task-counts";
import { tasksTableConfig } from "../lib/validations";
import { DeleteTasksDialog } from "./delete-tasks-dialog";
import { TaskActionContext } from "./task-actions";
import { TasksTableActionBar } from "./tasks-table-action-bar";
import { tasksTableColumns } from "./tasks-table-columns";
import { UpdateTaskSheet } from "./update-task-sheet";

type TasksTableProps = {
  facets?: InferDataTableFacets<typeof tasksTableConfig>;
  dir: Direction;
  filterMode: FilterMode;
} & (
  | {
      mode: "server";
      data: Task[] | undefined;
      rowCount?: number;
      error?: string;
    }
  | { mode: "client"; data: Task[] }
);

export function TasksTable({
  facets,
  dir,
  filterMode,
  ...props
}: TasksTableProps) {
  const queryState = useDataTableUrlState(tasksTableConfig, {
    shallow: props.mode === "client",
  });
  const { filters, joinOperator } = queryState.query;

  const tableFacets = React.useMemo(() => {
    if (props.mode === "server") return facets;

    const query = { filters, joinOperator };
    return {
      ...facets,
      status: getTaskCounts(props.data, "status", query),
      priority: getTaskCounts(props.data, "priority", query),
    };
  }, [props.mode, props.data, facets, filters, joinOperator]);

  const { table } = useDataTable({
    ...props,
    queryState,
    columns: tasksTableColumns,
    facets: tableFacets,
    isFetching: queryState.isPending,
    initialState: { columnPinning: { start: ["select"], end: ["actions"] } },
    getRowId: (row) => row.id,
    enableRowRangeSelection: true,
  });

  const [rowAction, setRowAction] =
    React.useState<DataTableRowAction<Task> | null>(null);

  return (
    <DirectionProvider dir={dir}>
      <TaskActionContext value={setRowAction}>
        <DataTable
          aria-label="Tasks"
          table={table}
          actionBar={<TasksTableActionBar table={table} />}
          stickyHeader
          className="max-h-[calc(100svh-9rem)]"
        >
          {filterMode === "plain" ? (
            <DataTableToolbar table={table}>
              <DataTableSortMenu table={table} align="end" />
            </DataTableToolbar>
          ) : (
            <DataTableAdvancedToolbar table={table}>
              <DataTableSortMenu table={table} align="start" />
              {filterMode === "advanced" ? (
                <DataTableFilterMenu table={table} align="start" />
              ) : (
                <DataTableCommandFilterMenu table={table} align="start" />
              )}
            </DataTableAdvancedToolbar>
          )}
        </DataTable>
      </TaskActionContext>
      <UpdateTaskSheet
        open={rowAction?.variant === "update"}
        onOpenChange={() => setRowAction(null)}
        task={rowAction?.row.original ?? null}
      />
      <DeleteTasksDialog
        open={rowAction?.variant === "delete"}
        onOpenChange={() => setRowAction(null)}
        tasks={rowAction ? [rowAction.row.original] : []}
        onSuccess={() => rowAction?.row.toggleSelected(false)}
      />
    </DirectionProvider>
  );
}
