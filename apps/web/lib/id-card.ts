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
const GREEN = "#08BD80";
const INK = "#0F172A";
const MUTED = "#64748B";

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, size: number, weight = 700): number {
  let s = size;
  do {
    ctx.font = `${weight} ${s}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    if (ctx.measureText(text).width <= maxWidth) break;
    s -= 2;
  } while (s > 18);
  return s;
}

function prettyDob(dob: string | null | undefined): string {
  if (!dob) return "";
  const m = dob.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : dob;
}

export async function drawIdCard(s: IdCardStudent): Promise<string> {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;

  // Background + header band
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, W, H);
  const grad = ctx.createLinearGradient(0, 0, W, 0);
  grad.addColorStop(0, "#059669");
  grad.addColorStop(1, GREEN);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, 210);

  const logo = await loadImage("/kap_logo_transparent.png");
  if (logo) {
    const h = 70;
    const w = (logo.width / logo.height) * h;
    ctx.save();
    ctx.filter = "brightness(0) invert(1)";
    ctx.drawImage(logo, (W - w) / 2, 34, w, h);
    ctx.restore();
  }
  ctx.fillStyle = "#FFFFFF";
  ctx.textAlign = "center";
  ctx.font = `600 26px system-ui, -apple-system, "Segoe UI", sans-serif`;
  ctx.fillText(`Unacademy Nashik · ${s.center || "College Road"}`, W / 2, 150);
  ctx.font = `500 20px system-ui, -apple-system, "Segoe UI", sans-serif`;
  ctx.fillText("STUDENT IDENTITY CARD", W / 2, 184);

  // Photo box (paste the photo here when printing)
  const px = (W - 200) / 2;
  ctx.fillStyle = "#F1F5F9";
  ctx.strokeStyle = "#CBD5E1";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(px, 240, 200, 240, 18);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#94A3B8";
  ctx.font = `500 20px system-ui, -apple-system, "Segoe UI", sans-serif`;
  ctx.fillText("PHOTO", W / 2, 366);

  // Name + roll
  ctx.fillStyle = INK;
  fitText(ctx, s.name, W - 60, 40);
  ctx.fillText(s.name, W / 2, 536);
  ctx.fillStyle = GREEN;
  ctx.font = `700 28px ui-monospace, "SF Mono", Menlo, monospace`;
  ctx.fillText(`Roll No. ${s.enrollmentNo}`, W / 2, 578);

  // Details
  const rows: [string, string][] = [
    ["Course", s.course || ""],
    ["Batch", s.batch || ""],
    ["Date of birth", prettyDob(s.dob)],
    ["Parent", [s.fatherName || s.parent?.name || "", s.parent?.phone || ""].filter(Boolean).join(" · ")],
  ].filter(([, v]) => v) as [string, string][];

  ctx.textAlign = "left";
  let y = 630;
  for (const [k, v] of rows) {
    ctx.fillStyle = MUTED;
    ctx.font = `500 20px system-ui, -apple-system, "Segoe UI", sans-serif`;
    ctx.fillText(k, 44, y);
    ctx.fillStyle = INK;
    fitText(ctx, v, W - 44 - 210, 22, 600);
    ctx.fillText(v, 210, y);
    y += 36;
  }

  // QR
  const qr = await QRCode.toDataURL(s.qrCode || `${s.id}:${s.enrollmentNo}`, { width: 220, margin: 1, color: { dark: "#1E1B4B", light: "#ffffff" } });
  const qrImg = await loadImage(qr);
  if (qrImg) ctx.drawImage(qrImg, (W - 200) / 2, 780, 200, 200);

  // Footer strip
  ctx.fillStyle = GREEN;
  ctx.fillRect(0, H - 18, W, 18);

  return canvas.toDataURL("image/png");
}

export function idCardFileName(s: { enrollmentNo: string; name: string }): string {
  return `ID_${s.enrollmentNo}_${s.name.replace(/\s+/g, "_")}.png`;
}
