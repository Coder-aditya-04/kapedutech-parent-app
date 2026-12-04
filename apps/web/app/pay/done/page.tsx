// Where Razorpay sends the parent after paying. The app checks the payment
// itself when the parent comes back, so this page only says what to do.
export default async function PayDone({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const q = await searchParams;
  const paid = q["razorpay_payment_link_status"] === "paid";
  return (
    <main style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24, fontFamily: "system-ui, sans-serif", background: "#F8FAFC" }}>
      <div style={{ maxWidth: 380, textAlign: "center", background: "#fff", borderRadius: 20, padding: "36px 28px", boxShadow: "0 8px 30px rgba(0,0,0,0.06)" }}>
        <div style={{ fontSize: 44 }}>{paid ? "✅" : "⏳"}</div>
        <h1 style={{ fontSize: 22, margin: "12px 0 8px", color: "#0F172A" }}>{paid ? "Payment received" : "Payment not finished"}</h1>
        <p style={{ color: "#475569", fontSize: 15, lineHeight: 1.5, margin: 0 }}>
          {paid
            ? "Thank you. Close this page to go back to the KAP Connect app. Accounts will confirm the payment shortly."
            : "Close this page to go back to the KAP Connect app. If money was taken, it will show there within a few minutes."}
        </p>
      </div>
    </main>
  );
}
