import { dataExportBuilding, dataExportStateSchema } from "@repo/contracts";
import {
  queryOptions,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { api, post } from "../../lib/api";

// Asked again this often while an export is being built.
const buildingPoll = 2_000;

/** Your own data's export, or an organisation's (its owners'). */
export const dataExportPath = (organizationId?: string) =>
  organizationId
    ? `/api/organizations/${organizationId}/data-export`
    : "/api/account/data-export";

/** The newest export and how many more may be asked for today. */
export const dataExportOptions = (path: string) =>
  queryOptions({
    queryKey: ["data-export", path],
    queryFn: ({ signal }) => api(path, dataExportStateSchema, signal),
    refetchInterval: (query) =>
      dataExportBuilding(query.state.data?.export ?? null)
        ? buildingPoll
        : false,
  });

/** Asks for a new export; the answer is the state, building. */
export function useRequestDataExport(path: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => post(path, dataExportStateSchema),
    onSuccess: (state) =>
      client.setQueryData(dataExportOptions(path).queryKey, state),
    // Refused (one is already building, or that's today's): show what is.
    onError: () =>
      client.invalidateQueries({ queryKey: dataExportOptions(path).queryKey }),
  });
}
