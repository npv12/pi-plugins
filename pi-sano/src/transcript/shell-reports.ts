/** The message pi-shells adds when a command in the background ends. */
import type { Shell } from "../../../pi-shells/src/api.ts";
import { plural } from "../core/format.ts";
import type { ReportSource } from "./groups.ts";

export const shellReports: ReportSource = {
  customType: "shell-ended",
  read(details) {
    const { id, command, status, output, startedAt, completedAt } =
      details as Shell;
    return [
      {
        // The call that started it has the plain id.
        id: `${id}:ended`,
        name: "finished",
        target: command,
        text: output,
        failed: status !== "completed",
        ms: (completedAt ?? startedAt) - startedAt,
        did: (count) => `${plural(count, "shell")} finished`,
      },
    ];
  },
};
