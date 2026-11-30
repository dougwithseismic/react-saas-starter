import {
  organizationLogoLimits,
  organizationLogoSchema,
  organizationLogoTypes,
} from "@repo/contracts";
import { Avatar, Button } from "@repo/ui";
import { ImageUp } from "lucide-react";
import { useRef } from "react";
import { remove, upload } from "../../lib/api";
import { useOrganisation, useOrganisationAction } from "./context";

const logoPath = (id: string) =>
  `/api/organizations/${encodeURIComponent(id)}/logo`;

/**
 * The picked image, no larger than the server needs: drawn onto a canvas
 * at most 512 px on its longest side (the first frame of an animation).
 * The original goes when the browser can't read it and it's small enough.
 */
export async function shrinkLogo(file: File): Promise<Blob> {
  const { sendSize } = organizationLogoLimits;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, sendSize / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas
      .getContext("2d")
      ?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const encode = (type: string) =>
      new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.9));
    // WebP keeps transparency and stays small; PNG where it isn't made.
    const webp = await encode("image/webp");
    const blob = webp?.type === "image/webp" ? webp : await encode("image/png");
    if (blob) return blob;
  } catch {
    // Read by the server instead.
  }
  return file;
}

/** The organisation's logo, or its initials, with upload and remove. */
export function LogoField() {
  const { organisation, canManage } = useOrganisation();
  const input = useRef<HTMLInputElement>(null);
  const save = useOrganisationAction(
    async (file: File) =>
      upload(
        logoPath(organisation.id),
        organizationLogoSchema,
        await shrinkLogo(file),
      ),
    { success: "Logo saved" },
  );
  const clear = useOrganisationAction(
    () => remove(logoPath(organisation.id), organizationLogoSchema),
    { success: "Logo removed. Initials show instead." },
  );
  const busy = save.isPending || clear.isPending;
  if (!canManage)
    return (
      <Avatar
        name={organisation.name}
        src={organisation.logo}
        shape="square"
        size="xl"
      />
    );
  return (
    <div className="flex flex-wrap items-center gap-4">
      <Avatar
        name={organisation.name}
        src={organisation.logo}
        shape="square"
        size="xl"
      />
      <div className="grid gap-1.5">
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={!canManage || clear.isPending}
            loading={save.isPending}
            onClick={() => input.current?.click()}
          >
            <ImageUp /> {organisation.logo ? "Replace logo" : "Upload logo"}
          </Button>
          {organisation.logo && (
            <Button
              size="sm"
              variant="ghost"
              disabled={!canManage || save.isPending}
              loading={clear.isPending}
              onClick={() => clear.mutate()}
            >
              Remove
            </Button>
          )}
        </div>
        <p className="text-(--fr-text-muted)">
          A square PNG, JPEG or WebP works best. Without one, the initials show.
        </p>
      </div>
      <input
        ref={input}
        type="file"
        accept={organizationLogoTypes.join(",")}
        className="sr-only"
        tabIndex={-1}
        aria-label="Logo image"
        disabled={!canManage || busy}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) save.mutate(file);
        }}
      />
    </div>
  );
}
