import type { Task } from "@/db/schema";
import type { InferDataTableQuery } from "@/lib/data-table-config";

import { matchesFilter } from "@/lib/data-table-filters";

import type { tasksTableConfig } from "./validations";

export function getTaskCounts(
  tasks: Task[],
  columnId: "status" | "priority",
  {
    filters,
    joinOperator,
  }: Pick<
    InferDataTableQuery<typeof tasksTableConfig>,
    "filters" | "joinOperator"
  >,
) {
  const otherFilters = filters.filter((filter) => filter.id !== columnId);
  const counts: Record<string, number> = {};

  for (const task of tasks) {
    const value = task[columnId];
    const matches = (filter: (typeof otherFilters)[number]) =>
      matchesFilter(task[filter.id], filter);
    const isCounted =
      joinOperator === "or" && otherFilters.length > 0
        ? otherFilters.some(matches)
        : otherFilters.every(matches);
    if (isCounted) counts[value] = (counts[value] ?? 0) + 1;
  }

  return counts;
}
