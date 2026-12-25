// The few things that differ between the website and the Android app.
import { Capacitor } from "@capacitor/core";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";

export const isApp = Capacitor.isNativePlatform();

export function open(href: string) {
  if (/^https?:/.test(href) && !isApp) window.open(href, "_blank", "noopener,noreferrer");
  else location.href = href; // tel and mailto; in the app Android opens web links in the browser
}

const base64 = (b: Blob) => new Promise<string>((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).split(",")[1]);
  r.onerror = () => no(r.error);
  r.readAsDataURL(b);
});

const cancelled = (e: unknown) => /cancel|abort/i.test(`${(e as Error)?.name} ${(e as Error)?.message}`);

// On the web files download. In the app they go to Android's share sheet, where
// a contact can be opened with Contacts and an image saved or sent.
export async function saveFiles(files: { name: string; blob: Blob }[]) {
  if (isApp) {
    const uris: string[] = [];
    for (const f of files) uris.push((await Filesystem.writeFile({ path: f.name, data: await base64(f.blob), directory: Directory.Cache })).uri);
    await Share.share({ files: uris }).catch((e) => { if (!cancelled(e)) throw e; });
    return;
  }
  for (const f of files) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(f.blob);
    a.download = f.name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
}

// true if the system share sheet was used, false if the link was copied
export async function shareUrl(title: string, url: string): Promise<boolean> {
  try {
    if (isApp) { await Share.share({ title, url }); return true; }
    if (navigator.share && matchMedia("(pointer: coarse)").matches) { await navigator.share({ title, url }); return true; }
  } catch (e) {
    if (cancelled(e)) return true;
  }
  await navigator.clipboard.writeText(url);
  return false;
}
