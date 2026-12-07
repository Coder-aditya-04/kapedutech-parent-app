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
// Colours taken from the centre's printed ID card.
const BG = "#357ABF";
const NAME_BG = "#DEEEFF";
const ROLL_BG = "#1E6DB0";
const NAME_INK = "#2E6DB4";
const QR_INK = "#2B2D42";
const PHONE_ICON = "M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z";
const FONT = `system-ui, -apple-system, "Segoe UI", sans-serif`;

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    const img = new Image();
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

/** Same layout as the printed card: logo pill, round photo, name | roll bar, batch and phone, big QR. */
export async function drawIdCard(s: IdCardStudent): Promise<string> {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.textBaseline = "middle";

  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, W, H);

  // Logo pill
  ctx.fillStyle = "#FFFFFF";
  ctx.beginPath();
  ctx.roundRect(178, 40, 282, 88, 44);
  ctx.fill();
  const logo = await loadImage("/unacademy_logo.png");
  if (logo) {
    const w = 236;
    const h = (logo.height / logo.width) * w;
    ctx.drawImage(logo, (W - w) / 2, 84 - h / 2, w, h);
  }

  // Round photo (left white to paste the photo on when printing)
  ctx.fillStyle = "#FFFFFF";
  ctx.beginPath();
  ctx.arc(W / 2, 284, 128, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#C7D7EA";
  ctx.textAlign = "center";
  ctx.font = `600 20px ${FONT}`;
  ctx.fillText("PHOTO", W / 2, 284);

  // Name | roll number bar
  const bx = 42, by = 452, bw = W - 84, bh = 56, split = bx + Math.round(bw * 0.56);
  ctx.fillStyle = ROLL_BG;
  ctx.beginPath();
  ctx.roundRect(bx, by, bw, bh, 10);
  ctx.fill();
  ctx.fillStyle = NAME_BG;
  ctx.beginPath();
  ctx.roundRect(bx, by, split - bx, bh, [10, 0, 0, 10]);
  ctx.fill();
  ctx.fillStyle = NAME_INK;
  fitText(ctx, s.name, split - bx - 24, 26);
  ctx.fillText(s.name, (bx + split) / 2, by + bh / 2 + 1);
  ctx.fillStyle = "#FFFFFF";
  fitText(ctx, s.enrollmentNo, bx + bw - split - 20, 27, 600);
  ctx.fillText(s.enrollmentNo, (split + bx + bw) / 2, by + bh / 2 + 1);

  // Batch and parent phone
  const phone = (s.parent?.phone || "").replace(/^\+?91(?=\d{10}$)/, "");
  ctx.fillStyle = "#FFFFFF";
  if (s.batch) {
    fitText(ctx, s.batch, 250, 26, 500);
    ctx.fillText(s.batch, 196, 540);
  }
  if (phone) {
    ctx.font = `500 26px ${FONT}`;
    const tw = ctx.measureText(phone).width;
    const cx = 460;
    ctx.fillText(phone, cx + 16, 540);
    // Handset icon (Material "call" glyph, 24x24 path scaled to 26px)
    ctx.save();
    ctx.translate(cx + 16 - tw / 2 - 36, 540 - 13);
    ctx.scale(26 / 24, 26 / 24);
    ctx.fill(new Path2D(PHONE_ICON));
    ctx.restore();
  }

  // QR on a white square
  const qs = 408, qx = (W - qs) / 2, qy = 566;
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(qx, qy, qs, qs);
  const qr = await QRCode.toDataURL(s.qrCode || `${s.id}:${s.enrollmentNo}`, { width: 720, margin: 0, color: { dark: QR_INK, light: "#ffffff" } });
  const qrImg = await loadImage(qr);
  if (qrImg) ctx.drawImage(qrImg, qx + 26, qy + 26, qs - 52, qs - 52);

  return canvas.toDataURL("image/png");
}

export function idCardFileName(s: { enrollmentNo: string; name: string }): string {
  return `ID_${s.enrollmentNo}_${s.name.replace(/\s+/g, "_")}.png`;
}
