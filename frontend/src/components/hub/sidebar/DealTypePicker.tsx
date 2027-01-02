import {
  codeLabel,
  transactionTypeOptions,
  type TransactionType,
} from "../../../data/dealModel";

export function CodeSelect<T extends string>({
  label,
  displayLabel,
  options,
  value,
  onChange,
}: {
  label: string;
  displayLabel?: string;
  options: readonly T[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <label className="grid content-start gap-2 text-sm font-medium">
      {displayLabel ?? label}
      <select
        aria-label={displayLabel ? label : undefined}
        className="native-select h-8 w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-2.5 text-sm shadow-sm"
        value={value}
        onChange={(event) => {
          const selected = options.find(
            (option) => option === event.currentTarget.value,
          );
          if (selected) onChange(selected);
        }}
      >
        {options.map((option) => (
          <option key={option} value={option}>
            {codeLabel(option)}
          </option>
        ))}
      </select>
    </label>
  );
}

export function TransactionTypePicker({
  value,
  onChange,
}: {
  value: TransactionType;
  onChange: (value: TransactionType) => void;
}) {
  return (
    <CodeSelect
      label="Transaction type"
      options={transactionTypeOptions}
      value={value}
      onChange={onChange}
    />
  );
}
