/* The media library's upload button in the workshop (PRD 108, part C1). */
import { workshop } from "@repo/ui/workshop";
import { Upload } from "lucide-react";
import { FileButton } from "./tiles";

const keep = () => {};
const upload = (
  <>
    <Upload />
    Upload
  </>
);

const images = {
  variant: "secondary",
  accept: "image/*",
  inputLabel: "Images to upload",
  onFiles: keep,
  children: upload,
} as const;

export default {
  FileButton: workshop(FileButton, {
    states: {
      default: images,
      primary: {
        accept: "image/*",
        multiple: true,
        inputLabel: "Files to upload",
        onFiles: keep,
        children: upload,
      },
      disabled: { ...images, disabled: true },
    },
  }),
};
