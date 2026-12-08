/*
 * Admin → Support → Settings → Team (PRD 143): who gets new conversations.
 * Nobody (they wait in Unassigned, as before) or Round robin (each new one
 * goes to the available admin who was given one least recently), and
 * which admins are available. Each change saves at once and goes back if
 * the server says no. The read-only demo sees it, disabled.
 */
import {
  type SupportAssignment,
  type SupportTeam,
  type SupportTeamInput,
  supportAssignmentLabels,
  supportAssignments,
  supportTeamLimits,
} from "@repo/contracts";
import { Avatar, RadioCards, SettingsCard, Switch, toast } from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Shuffle, UserRound } from "lucide-react";
import { Loading, QueryError } from "../../../components/query-state";
import { problemOf } from "../../../lib/api";
import { useMe } from "./inbox";
import { saveSupportTeam, supportTeamOptions, teamKey } from "./team-queries";

const assignmentHelp: Record<SupportAssignment, string> = {
  none: "New conversations wait in Unassigned until someone takes one or replies.",
  round_robin:
    "Each new conversation goes to the available admin who was given one least recently.",
};

/** The team as it'll be once `input` saves, for the switch to move at once. */
function apply(team: SupportTeam, input: SupportTeamInput): SupportTeam {
  const available = new Map(
    input.members?.map((member) => [member.id, member.available]),
  );
  return {
    assignment: input.assignment ?? team.assignment,
    members: team.members.map((member) => ({
      ...member,
      available: available.get(member.id) ?? member.available,
    })),
  };
}

function Team({ team, readOnly }: { team: SupportTeam; readOnly: boolean }) {
  const client = useQueryClient();
  const me = useMe();
  const save = useMutation({
    mutationFn: ({ input }: { input: SupportTeamInput; said: string }) =>
      saveSupportTeam(input),
    onMutate: async ({ input }) => {
      await client.cancelQueries({ queryKey: teamKey });
      const before = client.getQueryData<SupportTeam>(teamKey);
      if (before) client.setQueryData(teamKey, apply(before, input));
      return { before };
    },
    onSuccess: (saved, { said }) => {
      client.setQueryData(teamKey, saved);
      toast.success(said);
    },
    onError: (failure, _input, context) => {
      if (context?.before) client.setQueryData(teamKey, context.before);
      toast.error(`Not saved: ${problemOf(failure)}`);
    },
  });
  const nobodyAvailable =
    team.assignment === "round_robin" &&
    !team.members.some((member) => member.available);
  return (
    <SettingsCard
      title="Team"
      description={`Who gets new conversations. A customer who has waited ${supportTeamLimits.unansweredMinutes} minutes for a reply emails whoever has the conversation, or every admin when nobody has it.`}
      find="support.team"
      className="gap-4"
    >
      <RadioCards
        aria-label="Who gets new conversations"
        value={team.assignment}
        disabled={readOnly || save.isPending}
        onValueChange={(value) => {
          const assignment = value as SupportAssignment;
          if (assignment !== team.assignment)
            save.mutate({
              input: { assignment },
              said:
                assignment === "round_robin"
                  ? "New conversations go round the available admins"
                  : "New conversations wait in Unassigned",
            });
        }}
        options={supportAssignments.map((value) => ({
          value,
          label: supportAssignmentLabels[value],
          description: assignmentHelp[value],
          icon: value === "none" ? <UserRound /> : <Shuffle />,
        }))}
      />
      <div className="grid gap-2">
        <h3 className="font-[550] text-foreground">Available</h3>
        {nobodyAvailable && (
          <p role="status" className="text-[12px] text-warning">
            Nobody is available, so new conversations stay unassigned.
          </p>
        )}
        <ul className="grid gap-2">
          {team.members.map((member) => {
            const label =
              member.id === me ? `${member.name} (you)` : member.name;
            return (
              <li
                key={member.id}
                className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2.5"
              >
                <Avatar name={member.name} src={member.image} size="sm" />
                <span className="truncate text-foreground">{label}</span>
                <Switch
                  checked={member.available}
                  disabled={readOnly || save.isPending}
                  aria-label={`${label} is available`}
                  onCheckedChange={(available) =>
                    save.mutate({
                      input: { members: [{ id: member.id, available }] },
                      said: available
                        ? `${member.name} gets new conversations`
                        : `${member.name} is away`,
                    })
                  }
                />
              </li>
            );
          })}
        </ul>
      </div>
    </SettingsCard>
  );
}

export function TeamSettings({ readOnly }: { readOnly: boolean }) {
  const team = useQuery(supportTeamOptions);
  if (team.isError)
    return <QueryError error={team.error} retry={() => team.refetch()} />;
  if (team.isPending) return <Loading />;
  return <Team team={team.data} readOnly={readOnly} />;
}
