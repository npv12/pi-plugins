/** Handing things to the system: links to the browser, images to the image viewer. */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export async function openOutside(
  pi: ExtensionAPI,
  targets: readonly string[]
): Promise<void> {
  const command = process.platform === "darwin" ? "open" : "xdg-open";
  for (const target of targets) {
    const { code, stderr } = await pi.exec(command, [target], {
      timeout: 10_000,
    });
    if (code !== 0) {
      throw new Error(stderr.trim() || `Could not open ${target}`);
    }
  }
}

/** Shows what the model saw. The original file may have changed since, and some tools never had one. */
export async function openImages(
  pi: ExtensionAPI,
  images: ReadonlyArray<{ data: string; mimeType: string }>
): Promise<void> {
  const folder = await mkdtemp(join(tmpdir(), "pi-image-"));
  const paths = await Promise.all(
    images.map(async ({ data, mimeType }, index) => {
      const type = /^image\/(\w+)/.exec(mimeType)?.[1] ?? "png";
      const path = join(folder, `image-${index + 1}.${type}`);
      await writeFile(path, Buffer.from(data, "base64"));
      return path;
    })
  );
  await openOutside(pi, paths);
}
