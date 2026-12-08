import QRCode from "qrcode";

// Student ID card as a print-ready PNG (CR80 card, portrait, 300 dpi:
// 638 x 1012 px). Drawn in the browser on a canvas, from what KAP Connect has
// for the student (most of it copied from the ERP admission). The QR is the
// same one the gate scanner reads for punch in / punch out.

export type IdCardStudent = {
  id: string;
  name: string;
  enrollmentNo: string;
  batch: string;
  center?: string | null;
  qrCode: string;
  course?: string | null;
  dob?: string | null;
  fatherName?: string | null;
  parent?: { phone?: string | null; name?: string | null } | null;
};

const W = 638;
const H = 1012;
// Colours and layout follow the centre's printed card (Aditya's sample, 7 Dec).
const BLUE = "#357ABF";
const DEEP = "#0764A7";
const PALE = "#E2F0FB";
const NAME_INK = "#2F6DB5";
const FONT = `system-ui, -apple-system, "Segoe UI", Poppins, sans-serif`;

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, size: number, weight = 600): number {
  let s = size;
  do {
    ctx.font = `${weight} ${s}px ${FONT}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    s -= 1;
  } while (s > 14);
  return s;
}

function initials(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2).map(w => w[0] ?? "").join("").toUpperCase();
}

function phoneIcon(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  // Simple handset glyph, drawn so it never depends on an emoji font.
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 24, size / 24);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill(new Path2D("M6.6 10.8c1.4 2.8 3.8 5.1 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1C10.6 21 3 13.4 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1L6.6 10.8z"));
  ctx.restore();
}

/** `photo` is an image URL (ERP admission photo) or none: then initials go in the circle. */
export async function drawIdCard(s: IdCardStudent, photo?: string | null): Promise<string> {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";

  ctx.fillStyle = BLUE;
  ctx.fillRect(0, 0, W, H);

  // Logo pill
  ctx.fillStyle = "#FFFFFF";
  ctx.beginPath();
  ctx.roundRect(178, 39, 282, 90, 45);
  ctx.fill();
  const logo = await loadImage("/unacademy-logo.png");
  if (logo) {
    const w = 226;
    const h = (logo.height / logo.width) * w;
    ctx.drawImage(logo, (W - w) / 2, 84 - h / 2, w, h);
  }

  // Round photo
  const cx = W / 2, cy = 289, r = 129;
  ctx.fillStyle = "#FFFFFF";
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  const img = photo ? await loadImage(photo) : null;
  if (img) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r - 4, 0, Math.PI * 2);
    ctx.clip();
    const scale = Math.max((2 * r) / img.width, (2 * r) / img.height);
    const w = img.width * scale, h = img.height * scale;
    ctx.drawImage(img, cx - w / 2, cy - h / 2, w, h);
    ctx.restore();
  } else {
    ctx.fillStyle = PALE;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = NAME_INK;
    ctx.font = `700 84px ${FONT}`;
    ctx.fillText(initials(s.name), cx, cy + 4);
  }

  // Name | roll bar
  const by = 458, bh = 56, split = 348;
  ctx.fillStyle = DEEP;
  ctx.beginPath();
  ctx.roundRect(42, by, W - 84, bh, 12);
  ctx.fill();
  ctx.fillStyle = PALE;
  ctx.beginPath();
  ctx.roundRect(42, by, split - 42, bh, [12, 0, 0, 12]);
  ctx.fill();
  ctx.fillStyle = NAME_INK;
  fitText(ctx, s.name, split - 42 - 28, 27, 600);
  ctx.fillText(s.name, (42 + split) / 2, by + bh / 2 + 1);
  ctx.fillStyle = "#FFFFFF";
  fitText(ctx, s.enrollmentNo, W - 42 - split - 24, 28, 600);
  ctx.fillText(s.enrollmentNo, (split + W - 42) / 2, by + bh / 2 + 1);

  // Batch and phone
  const ly = 546;
  ctx.fillStyle = "#FFFFFF";
  ctx.textAlign = "left";
  fitText(ctx, s.batch || s.course || "", 240, 26, 500);
  ctx.fillText(s.batch || s.course || "", 112, ly);
  const phone = s.parent?.phone || "";
  if (phone) {
    ctx.font = `500 27px ${FONT}`;
    const tw = ctx.measureText(phone).width;
    const x = W - 76 - tw;
    phoneIcon(ctx, x - 34, ly - 13, 26);
    ctx.fillText(phone, x, ly);
  }

  // QR on white
  const qx = 108, qy = 568, qs = W - 2 * qx;
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(qx, qy, qs, qs);
  const qr = await QRCode.toDataURL(s.qrCode || `${s.id}:${s.enrollmentNo}`, { width: 600, margin: 0, errorCorrectionLevel: "M", color: { dark: "#2D2F45", light: "#ffffff" } });
  const qrImg = await loadImage(qr);
  if (qrImg) ctx.drawImage(qrImg, qx + 26, qy + 26, qs - 52, qs - 52);

  return canvas.toDataURL("image/png");
}

export function idCardFileName(s: { enrollmentNo: string; name: string }): string {
  return `ID_${s.enrollmentNo}_${s.name.replace(/\s+/g, "_")}.png`;
}
