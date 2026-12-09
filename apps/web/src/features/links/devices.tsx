/*
 * A link's device targets (PRD 148, part B): iPhones and iPads, Android
 * phones and computers can each go somewhere of their own, say the App
 * Store, Google Play and the web page. An empty one goes where the link
 * goes; another phone (neither iPhone nor Android) always does.
 */
import {
  type LinkDevice,
  linkDeviceLabels,
  linkDevices,
} from "@repo/contracts";
import { Field } from "@repo/ui";
import { useId } from "react";
import { DestinationPicker } from "./destination";

export type DeviceDraft = Record<LinkDevice, string>;

export const deviceDraftOf = (
  targets: Partial<Record<LinkDevice, string>>,
): DeviceDraft =>
  Object.fromEntries(
    linkDevices.map((device) => [device, targets[device] ?? ""]),
  ) as DeviceDraft;

export function DeviceTargets({
  targets,
  onChange,
  readOnly,
  error,
}: {
  targets: DeviceDraft;
  onChange: (targets: DeviceDraft) => void;
  readOnly?: boolean;
  error?: (device: LinkDevice) => string | null;
}) {
  const id = useId();
  return (
    <div className="grid gap-3">
      {linkDevices.map((device) => (
        <Field
          key={device}
          label={linkDeviceLabels[device]}
          htmlFor={`${id}-${device}`}
          optional
          error={error?.(device)}
        >
          <DestinationPicker
            id={`${id}-${device}`}
            value={targets[device]}
            allowEmpty="Where the link goes"
            invalid={!!error?.(device)}
            disabled={readOnly}
            onChange={(value) => onChange({ ...targets, [device]: value })}
          />
        </Field>
      ))}
    </div>
  );
}
