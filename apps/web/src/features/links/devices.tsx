/*
 * A link's device targets (PRD 148, part B): iPhones and iPads, Android
 * phones and computers can each go somewhere of their own, say the App
 * Store, Google Play and the web page. An empty one goes where the link
 * goes; another phone (neither iPhone nor Android) always does.
 */
import {
  type LinkDevice,
  type LinkTargetPins,
  linkDeviceLabels,
  linkDevices,
} from "@repo/contracts";
import { Field } from "@repo/ui";
import { useId } from "react";
import { DestinationPicker } from "./destination";
import { pinAfter, VariantSelect } from "./variant";

export type DeviceDraft = Record<LinkDevice, string>;

export const deviceDraftOf = (
  targets: Partial<Record<LinkDevice, string>>,
): DeviceDraft =>
  Object.fromEntries(
    linkDevices.map((device) => [device, targets[device] ?? ""]),
  ) as DeviceDraft;

/** Device pins with one device's changed, or dropped. */
const withPin = (
  pins: LinkTargetPins,
  device: LinkDevice,
  pin: LinkTargetPins[LinkDevice] | null,
): LinkTargetPins => {
  const next = { ...pins };
  if (pin) next[device] = pin;
  else delete next[device];
  return next;
};

export function DeviceTargets({
  targets,
  pins,
  onChange,
  readOnly,
  error,
}: {
  targets: DeviceDraft;
  /** Each device destination's variant (PRD 149). */
  pins: LinkTargetPins;
  onChange: (targets: DeviceDraft, pins: LinkTargetPins) => void;
  readOnly?: boolean;
  error?: (device: LinkDevice) => string | null;
}) {
  const id = useId();
  return (
    <div className="grid gap-3">
      {linkDevices.map((device) => (
        <div key={device} className="grid gap-2">
          <Field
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
              onChange={(value) =>
                onChange(
                  { ...targets, [device]: value },
                  // A new page drops the device's variant.
                  withPin(
                    pins,
                    device,
                    pinAfter(pins[device] ?? null, targets[device], value),
                  ),
                )
              }
            />
          </Field>
          {targets[device] && (
            <VariantSelect
              id={`${id}-${device}-pin`}
              label={`Variant for ${linkDeviceLabels[device]}`}
              destination={targets[device]}
              pin={pins[device] ?? null}
              disabled={readOnly}
              onChange={(pin) => onChange(targets, withPin(pins, device, pin))}
            />
          )}
        </div>
      ))}
    </div>
  );
}
