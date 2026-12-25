// Centre-crops a picture to a 200 px square, small enough to live in a link.
export async function shrinkPhoto(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => { throw new Error("That file can't be read as a picture. Try a JPEG or PNG."); });
    const s = Math.min(img.naturalWidth, img.naturalHeight), el = document.createElement("canvas");
    el.width = el.height = 200;
    const c = el.getContext("2d")!;
    c.imageSmoothingQuality = "high";
    c.fillStyle = "#fff";
    c.fillRect(0, 0, 200, 200);
    // portraits have the face above the middle
    c.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) * 0.3, s, s, 0, 0, 200, 200);
    return el.toDataURL("image/jpeg", 0.72);
  } finally {
    URL.revokeObjectURL(url);
  }
}
