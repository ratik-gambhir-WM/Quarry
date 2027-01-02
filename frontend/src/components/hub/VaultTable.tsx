import type { ColumnDef } from "@tanstack/react-table";
import { useTable } from "@tanstack/react-table";
import type { VaultTableRow } from "../../data/vaultTable";
import {
  DataGrid,
  DataGridContainer,
  dataGridFeatures,
  type DataGridFeatures,
} from "../reui/data-grid/data-grid";
import { DataGridColumnHeader } from "../reui/data-grid/data-grid-column-header";
import { DataGridScrollArea } from "../reui/data-grid/data-grid-scroll-area";
import { DataGridTable } from "../reui/data-grid/data-grid-table";
import {
  quarryDataGridTableClassNames,
} from "../reui/data-grid/quarry-data-grid";
import { Icon } from "../ui/Icon";

const vaultTableClassNames = {
  ...quarryDataGridTableClassNames,
  base: `${quarryDataGridTableClassNames.base} bg-transparent [&_tbody_td]:px-4 [&_tbody_td]:py-3`,
  header: "bg-transparent",
  headerRow: "border-outline-variant/70 bg-transparent",
  bodyRow: "",
} as const;

const vaultTableColumns: ColumnDef<DataGridFeatures, VaultTableRow>[] = [
  {
    accessorKey: "name",
    header: ({ column }) => (
      <DataGridColumnHeader
        className="text-[11px] font-medium text-muted"
        column={column}
        title="Name"
      />
    ),
    cell: ({ row }) => (
      <div className="flex min-w-0 items-start gap-3" title={row.original.name}>
        <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg border border-outline-variant/60 bg-surface-container-low text-muted"><Icon className="size-4" name={row.original.typeIcon} /></span>
        <div className="min-w-0">
          <p className="line-clamp-2 text-[13px] font-medium leading-5 text-on-surface">
            {row.original.name}
          </p>
          <p className="mt-1 truncate text-[12px] leading-5 text-muted">
            {row.original.description}
          </p>
        </div>
      </div>
    ),
    enableSorting: false,
    minSize: 300,
    size: 400,
    meta: { headerTitle: "Name" },
  },
  {
    accessorKey: "type",
    header: ({ column }) => (
      <DataGridColumnHeader
        className="text-[11px] font-medium text-muted"
        column={column}
        title="Type"
      />
    ),
    cell: ({ row }) => (
      <span className="-ml-2 inline-flex rounded-md bg-surface-container-low px-2 py-0.5 text-[11px] leading-5 text-muted">{row.original.type}</span>
    ),
    enableSorting: false,
    minSize: 80,
    size: 90,
    meta: { headerTitle: "Type" },
  },
  {
    accessorKey: "project",
    header: ({ column }) => (
      <DataGridColumnHeader
        className="text-[11px] font-medium text-muted"
        column={column}
        title="Project"
      />
    ),
    cell: ({ row }) => (
      <span
        className="block truncate text-[12px] text-on-surface-variant"
        title={row.original.project}
      >
        {row.original.project}
      </span>
    ),
    enableSorting: false,
    minSize: 130,
    size: 150,
    meta: { headerTitle: "Project" },
  },
  {
    accessorKey: "practiceArea",
    header: ({ column }) => (
      <DataGridColumnHeader
        className="text-[11px] font-medium text-muted"
        column={column}
        title="Practice area"
      />
    ),
    cell: ({ row }) => (
      <span
        className="block truncate text-[12px] text-on-surface-variant"
        title={row.original.practiceArea ?? undefined}
      >
        {row.original.practiceArea ?? "—"}
      </span>
    ),
    enableSorting: false,
    minSize: 110,
    size: 130,
    meta: { headerTitle: "Practice area" },
  },
  {
    accessorKey: "creator",
    header: ({ column }) => (
      <DataGridColumnHeader
        className="text-[11px] font-medium text-muted"
        column={column}
        title="Created by"
      />
    ),
    cell: ({ row }) => (
      <span
        className="block truncate text-[12px] text-on-surface-variant"
        title={row.original.creator ?? undefined}
      >
        {row.original.creator ?? "—"}
      </span>
    ),
    enableSorting: false,
    minSize: 100,
    size: 110,
    meta: { headerTitle: "Created by" },
  },
];

export function VaultTable({ rows }: { rows: VaultTableRow[] }) {
  const table = useTable({
    columns: vaultTableColumns,
    data: rows,
    features: dataGridFeatures,
    getRowId: (row) => row.id,
  });

  return (
    <DataGrid
      emptyMessage="No items match your filters. Clear filters to see all sample items."
      recordCount={rows.length}
      table={table}
      tableClassNames={vaultTableClassNames}
      tableLayout={{
        cellBorder: false,
        headerBackground: false,
        headerBorder: true,
        rowBorder: true,
        width: "fixed",
      }}
    >
      <DataGridContainer>
        <DataGridScrollArea orientation="horizontal">
          <DataGridTable />
        </DataGridScrollArea>
      </DataGridContainer>
    </DataGrid>
  );
}
