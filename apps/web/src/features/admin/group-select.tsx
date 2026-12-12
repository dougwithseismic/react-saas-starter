import type { AffiliateGroup } from "@repo/contracts";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useId } from "react";
import { groupsOptions } from "../affiliates/queries";

const emptyGroup = "__empty__";

type GroupSelectProps = {
  value: string;
  onChange: (groupId: string) => void;
  label?: string;
  // With it, an empty first option, such as "All groups".
  emptyLabel?: string;
  // Leaves the default group out, when the empty option stands for it.
  hideDefault?: boolean;
  disabled?: boolean;
};

// A group picker for groups that take new members: archived ones are left
// out unless one is already chosen.
export function GroupSelect({
  groups,
  value,
  onChange,
  label = "Group",
  emptyLabel,
  hideDefault = false,
  disabled = false,
}: GroupSelectProps & { groups: AffiliateGroup[] }) {
  const id = useId();
  const options = groups.filter(
    (group) =>
      (!group.archivedAt || group.id === value) &&
      !(hideDefault && group.isDefault),
  );
  const selected =
    value === "" && emptyLabel !== undefined ? emptyGroup : value;
  return (
    <div className="grid gap-1">
      <label htmlFor={id}>{label}</label>
      <Select
        value={selected || undefined}
        disabled={disabled}
        onValueChange={(next) => onChange(next === emptyGroup ? "" : next)}
      >
        <SelectTrigger id={id} className="w-full min-w-44">
          <SelectValue placeholder={emptyLabel ?? label} />
        </SelectTrigger>
        <SelectContent>
          {emptyLabel !== undefined && (
            <SelectItem value={emptyGroup}>{emptyLabel}</SelectItem>
          )}
          {options.map((group) => (
            <SelectItem key={group.id} value={group.id}>
              {group.name}
              {group.isDefault && !hideDefault ? " (default)" : ""} —{" "}
              {group.effective.commissionPercent}%
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

// The same, loading the groups itself.
export function LoadedGroupSelect(props: GroupSelectProps) {
  const groups = useQuery(groupsOptions);
  return (
    <GroupSelect
      {...props}
      groups={groups.data ?? []}
      disabled={props.disabled || groups.isPending}
    />
  );
}
