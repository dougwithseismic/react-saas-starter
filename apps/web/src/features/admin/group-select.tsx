import type { AffiliateGroup } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { groupsOptions } from "../affiliates/queries";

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

// A <select> of the groups that take new members: archived ones are left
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
  const options = groups.filter(
    (group) =>
      (!group.archivedAt || group.id === value) &&
      !(hideDefault && group.isDefault),
  );
  return (
    <label>
      {label}
      <select
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      >
        {emptyLabel !== undefined && <option value="">{emptyLabel}</option>}
        {options.map((group) => (
          <option key={group.id} value={group.id}>
            {group.name}
            {group.isDefault && !hideDefault ? " (default)" : ""} —{" "}
            {group.effective.commissionPercent}%
          </option>
        ))}
      </select>
    </label>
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
