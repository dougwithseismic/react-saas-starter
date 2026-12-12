import { Activity, AlertTriangle, TrendingUp, Users } from "lucide-react";
import { workshop } from "../workshop";
import { KpiCard, KpiGrid } from "./kpi";

function KpiStripDemo({ columns = 4 }: { columns?: 2 | 3 | 4 }) {
  return (
    <KpiGrid columns={columns}>
      <KpiCard
        label="Average health"
        value="84/100"
        hint="12 healthy"
        icon={<Activity />}
      />
      <KpiCard
        label="At-risk & critical"
        value={2}
        hint="1 critical · 1 at risk"
        tone="warning"
        icon={<AlertTriangle />}
      />
      <KpiCard
        label="Expansion ready"
        value={4}
        hint="healthy near limit"
        tone="success"
        icon={<TrendingUp />}
      />
      <KpiCard
        label="Active workspaces"
        value={14}
        hint="last 30 days"
        icon={<Users />}
      />
    </KpiGrid>
  );
}

export default {
  KpiGrid: workshop(KpiStripDemo, {
    parts: ["KpiCard"],
    states: {
      default: { columns: 4 },
      threeUp: { columns: 3 },
      twoUp: { columns: 2 },
    },
  }),
};
