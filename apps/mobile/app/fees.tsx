import { ScrollView, View, ActivityIndicator, RefreshControl, TouchableOpacity, Modal, TextInput, Alert, KeyboardAvoidingView, Platform } from "react-native";
import { Text } from "react-native-paper";
import { SafeAreaView } from "react-native-safe-area-context";
import { MaterialCommunityIcons, Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useState } from "react";
import { router, useFocusEffect } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { getStudentFees, istToday, startFeePayment, checkFeePayment, type FeeAccount, type PendingFeePayment } from "@/src/api/auth";
import { useTheme, ACCENT, GOOD, BAD } from "@/src/theme";
import { useAuth } from "@/src/context/AuthContext";

type Student = { id: string; name: string };
type Parent = { students: Student[] };
type Icon = keyof typeof MaterialCommunityIcons.glyphMap;

// Indian grouping (₹1,25,000), whole rupees unless there are paise.
function rupees(n: number) {
  const neg = n < 0;
  const abs = Math.abs(n);
  const [whole, paise] = abs.toFixed(2).split(".");
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  const grouped = rest ? `${rest},${last3}` : last3;
  return `${neg ? "−" : ""}₹${grouped}${paise !== "00" ? "." + paise : ""}`;
}

function fmtDay(d: string) {
  // Built from the parts so the device time zone can't move it a day.
  const [y, m, day] = d.split("-").map(Number);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${day} ${months[m - 1]} ${y}`;
}

function EmptyState({ icon, title, body }: { icon: Icon; title: string; body: string }) {
  const t = useTheme();
  return (
    <View style={{ alignItems: "center", paddingVertical: 48, paddingHorizontal: 24 }}>
      <View style={{ width: 64, height: 64, borderRadius: 20, backgroundColor: t.accentSoft, alignItems: "center", justifyContent: "center", marginBottom: 14 }}>
        <MaterialCommunityIcons name={icon} size={30} color={ACCENT} />
      </View>
      <Text style={{ fontSize: 16, fontWeight: "700", color: t.text, textAlign: "center" }}>{title}</Text>
      <Text style={{ fontSize: 13, color: t.text3, marginTop: 6, textAlign: "center", lineHeight: 19 }}>{body}</Text>
    </View>
  );
}

function AccountCard({ a, today, showProgram, pending, onPay }: {
  a: FeeAccount; today: string; showProgram: boolean; pending: PendingFeePayment[]; onPay?: (a: FeeAccount) => void;
}) {
  const t = useTheme();
  const settled = a.balance <= 0;
  const overdue = !settled && !!a.nextDueDate && a.nextDueDate < today;
  const paidPct = a.totalFee > 0 ? Math.min(100, Math.max(0, (a.paid / a.totalFee) * 100)) : 0;
  const tone = a.refunded ? t.text3 : settled ? GOOD : overdue ? BAD : ACCENT;

  return (
    <View style={{ backgroundColor: t.card, borderRadius: 18, borderWidth: 1, borderColor: overdue ? `${BAD}55` : t.cardBorder, marginBottom: 14, overflow: "hidden" }}>
      <View style={{ height: 3, backgroundColor: tone }} />
      <View style={{ padding: 16 }}>
        {showProgram || a.rollNumber ? (
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 10 }}>
            <Text style={{ fontSize: 13, fontWeight: "700", color: t.text, flexShrink: 1 }} numberOfLines={1}>{a.program}</Text>
            {a.rollNumber ? <Text style={{ fontSize: 11, color: t.text3 }}>Roll {a.rollNumber}</Text> : null}
          </View>
        ) : null}

        <Text style={{ fontSize: 10, fontWeight: "700", color: t.text3, letterSpacing: 0.8, textTransform: "uppercase" }}>
          {settled ? "Fees" : "Balance due"}
        </Text>
        <Text style={{ fontSize: 32, fontWeight: "800", color: a.refunded ? t.text2 : settled ? GOOD : t.text, letterSpacing: -1, marginTop: 2, fontVariant: ["tabular-nums"] }}>
          {a.refunded ? "Refunded" : settled ? "Fully paid" : rupees(a.balance)}
        </Text>

        {!settled && a.nextDueDate ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", marginTop: 8, backgroundColor: overdue ? t.badSoft : t.accentSoft, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 }}>
            <MaterialCommunityIcons name={overdue ? "alert-circle-outline" : "calendar-clock"} size={14} color={overdue ? BAD : ACCENT} />
            <Text style={{ fontSize: 12, fontWeight: "700", color: overdue ? BAD : ACCENT }}>
              {overdue ? `Overdue since ${fmtDay(a.nextDueDate)}` : a.nextDueDate === today ? "Due today" : `Next due ${fmtDay(a.nextDueDate)}`}
            </Text>
          </View>
        ) : null}

        <View style={{ height: 8, backgroundColor: t.neutralSoft, borderRadius: 6, overflow: "hidden", marginTop: 16 }}>
          <View style={{ width: `${paidPct}%`, height: 8, borderRadius: 6, backgroundColor: settled ? GOOD : ACCENT }} />
        </View>
        <View style={{ flexDirection: "row", marginTop: 12 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 11, color: t.text3, fontWeight: "600" }}>Total fee</Text>
            <Text style={{ fontSize: 15, fontWeight: "700", color: t.text, marginTop: 2, fontVariant: ["tabular-nums"] }}>{rupees(a.totalFee)}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 11, color: t.text3, fontWeight: "600" }}>Paid so far</Text>
            <Text style={{ fontSize: 15, fontWeight: "700", color: GOOD, marginTop: 2, fontVariant: ["tabular-nums"] }}>{rupees(a.paid)}</Text>
          </View>
        </View>

        {a.instalments && a.instalments.length > 1 ? (
          <View style={{ marginTop: 14 }}>
            <Text style={{ fontSize: 11, fontWeight: "700", color: t.text3, letterSpacing: 0.8, marginBottom: 4 }}>INSTALMENTS</Text>
            {a.instalments.map(x => {
              const late = !x.paid && !!x.dueDate && x.dueDate < today;
              return (
                <View key={x.n} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 7 }}>
                  <MaterialCommunityIcons
                    name={x.paid ? "check-circle" : late ? "alert-circle-outline" : "circle-outline"}
                    size={18}
                    color={x.paid ? GOOD : late ? BAD : t.text3}
                  />
                  <Text style={{ flex: 1, fontSize: 13, color: t.text, fontWeight: "600" }}>
                    Part {x.n}{x.dueDate ? ` · ${fmtDay(x.dueDate)}` : ""}
                  </Text>
                  <Text style={{ fontSize: 13, fontWeight: "700", color: x.paid ? GOOD : late ? BAD : t.text, fontVariant: ["tabular-nums"] }}>
                    {x.paid ? "Paid" : rupees(x.amount)}
                  </Text>
                </View>
              );
            })}
          </View>
        ) : null}

        {!settled && onPay ? (
          <TouchableOpacity
            onPress={() => onPay(a)}
            accessibilityRole="button"
            style={{ marginTop: 16, backgroundColor: ACCENT, borderRadius: 14, paddingVertical: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 }}
          >
            <MaterialCommunityIcons name="credit-card-outline" size={18} color="#fff" />
            <Text style={{ color: "#fff", fontSize: 15, fontWeight: "800" }}>Pay fees</Text>
          </TouchableOpacity>
        ) : null}

        <View style={{ height: 1, backgroundColor: t.divider, marginVertical: 14 }} />
        <Text style={{ fontSize: 11, fontWeight: "700", color: t.text3, letterSpacing: 0.8, marginBottom: 4 }}>PAYMENTS</Text>
        {pending.map(p => (
          <View key={p.id} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10 }}>
            <View style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: t.accentSoft, alignItems: "center", justifyContent: "center" }}>
              <MaterialCommunityIcons name="progress-clock" size={17} color={ACCENT} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontSize: 13, fontWeight: "600", color: t.text }}>Paid in app</Text>
              <Text style={{ fontSize: 11, color: t.text3, marginTop: 1 }} numberOfLines={1}>Being confirmed by the centre</Text>
            </View>
            <Text style={{ fontSize: 14, fontWeight: "700", color: ACCENT, fontVariant: ["tabular-nums"] }}>{rupees(p.amount)}</Text>
          </View>
        ))}
        {a.payments.length === 0 && pending.length === 0 ? (
          <Text style={{ fontSize: 13, color: t.text3, paddingVertical: 8 }}>No payments recorded yet.</Text>
        ) : (
          a.payments.map((p, i) => {
            const refund = p.amount < 0;
            return (
              <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, borderTopWidth: i ? 1 : 0, borderTopColor: t.divider }}>
                <View style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: refund ? t.warnSoft : t.goodSoft, alignItems: "center", justifyContent: "center" }}>
                  <MaterialCommunityIcons name={refund ? "cash-refund" : "cash-check"} size={17} color={refund ? "#B45309" : GOOD} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ fontSize: 13, fontWeight: "600", color: t.text }}>
                    {refund ? "Refund" : p.type || "Payment"}
                  </Text>
                  <Text style={{ fontSize: 11, color: t.text3, marginTop: 1 }} numberOfLines={1}>
                    {[p.date ? fmtDay(p.date) : null, p.mode].filter(Boolean).join(" · ") || "—"}
                  </Text>
                </View>
                <Text style={{ fontSize: 14, fontWeight: "700", color: refund ? "#B45309" : t.text, fontVariant: ["tabular-nums"] }}>
                  {rupees(p.amount)}
                </Text>
              </View>
            );
          })
        )}
      </View>
    </View>
  );
}

function PaySheet({ account, onClose, onPay }: {
  account: FeeAccount | null; onClose: () => void; onPay: (amount: number) => Promise<void>;
}) {
  const t = useTheme();
  const [mode, setMode] = useState<"full" | "other">("full");
  const [other, setOther] = useState("");
  const [busy, setBusy] = useState(false);
  if (!account) return null;
  const amount = mode === "full" ? account.balance : Number(other.replace(/[^\d]/g, ""));
  const valid = Number.isInteger(amount) && amount >= 1 && amount <= account.balance;

  const option = (key: "full" | "other", title: string, sub: string) => (
    <TouchableOpacity
      onPress={() => setMode(key)}
      style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 14, borderWidth: 1.5, borderColor: mode === key ? ACCENT : t.cardBorder, backgroundColor: mode === key ? t.accentSoft : t.card, marginBottom: 10 }}
    >
      <MaterialCommunityIcons name={mode === key ? "radiobox-marked" : "radiobox-blank"} size={20} color={mode === key ? ACCENT : t.text3} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 14, fontWeight: "700", color: t.text }}>{title}</Text>
        <Text style={{ fontSize: 12, color: t.text3, marginTop: 2 }}>{sub}</Text>
      </View>
    </TouchableOpacity>
  );

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.45)" }}>
        <View style={{ backgroundColor: t.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 34 }}>
          <View style={{ alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: t.cardBorder, marginBottom: 16 }} />
          <Text style={{ fontSize: 20, fontWeight: "800", color: t.text }}>Pay fees</Text>
          <Text style={{ fontSize: 13, color: t.text3, marginTop: 4, marginBottom: 16 }}>
            {account.program ? `${account.program} · ` : ""}Balance {rupees(account.balance)}
          </Text>
          {option("full", `Full balance · ${rupees(account.balance)}`, "Clear all remaining fees")}
          {option("other", "Another amount", "For example, this instalment")}
          {mode === "other" ? (
            <TextInput
              value={other}
              onChangeText={setOther}
              keyboardType="number-pad"
              placeholder="Amount in ₹"
              placeholderTextColor={t.text3}
              autoFocus
              style={{ borderWidth: 1.5, borderColor: t.cardBorder, borderRadius: 12, padding: 14, fontSize: 18, fontWeight: "700", color: t.text, backgroundColor: t.card, marginBottom: 10 }}
            />
          ) : null}
          <TouchableOpacity
            disabled={!valid || busy}
            onPress={async () => { setBusy(true); try { await onPay(amount); } finally { setBusy(false); } }}
            style={{ marginTop: 6, backgroundColor: valid ? ACCENT : t.neutralSoft, borderRadius: 14, paddingVertical: 15, alignItems: "center" }}
          >
            {busy ? <ActivityIndicator color="#fff" /> : (
              <Text style={{ color: valid ? "#fff" : t.text3, fontSize: 16, fontWeight: "800" }}>
                {valid ? `Pay ${rupees(amount)}` : amount > account.balance ? "More than the balance" : "Enter an amount"}
              </Text>
            )}
          </TouchableOpacity>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, marginTop: 12 }}>
            <MaterialCommunityIcons name="shield-check-outline" size={14} color={t.text3} />
            <Text style={{ fontSize: 11, color: t.text3 }}>Secure payment by Razorpay · UPI, cards, net banking</Text>
          </View>
          <TouchableOpacity onPress={onClose} style={{ alignItems: "center", paddingTop: 14 }}>
            <Text style={{ color: t.text2, fontSize: 14, fontWeight: "600" }}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

export default function FeesScreen() {
  const t = useTheme();
  const { activeStudentId } = useAuth();
  const [accounts, setAccounts] = useState<FeeAccount[]>([]);
  const [available, setAvailable] = useState(true);
  const [studentName, setStudentName] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [pending, setPending] = useState<PendingFeePayment[]>([]);
  const [canPay, setCanPay] = useState(false);
  const [studentId, setStudentId] = useState<string | null>(null);
  const [payFor, setPayFor] = useState<FeeAccount | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [raw, token] = await Promise.all([AsyncStorage.getItem("parent"), AsyncStorage.getItem("auth_token")]);
      if (!raw || !token) return;
      const p: Parent = JSON.parse(raw);
      const student = (activeStudentId ? p.students?.find(s => s.id === activeStudentId) : null) ?? p.students?.[0];
      if (!student) return;
      setStudentName(student.name);
      setStudentId(student.id);
      const res = await getStudentFees(student.id, token);
      setAvailable(res.available);
      setAccounts(res.accounts);
      setPending(res.pending);
      setCanPay(res.canPay);
    } catch {
      setAvailable(false);
    } finally { setLoading(false); setRefreshing(false); }
  }, [activeStudentId]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const today = istToday();

  // Opens Razorpay in the browser; when the parent comes back, asks the server
  // whether it was paid (a few tries, as the bank can take a moment).
  async function pay(amount: number) {
    if (!payFor || !studentId) return;
    const token = await AsyncStorage.getItem("auth_token");
    if (!token) return;
    try {
      const started = await startFeePayment(studentId, payFor.id, amount, token);
      setPayFor(null);
      await WebBrowser.openBrowserAsync(started.url);
      let status = await checkFeePayment(started.paymentId, token);
      for (let i = 0; i < 4 && status === "CREATED"; i++) {
        await wait(2500);
        status = await checkFeePayment(started.paymentId, token);
      }
      if (status === "PAID") {
        Alert.alert("Payment received", `${rupees(started.amount)} received. The centre will confirm it shortly.`);
      } else if (status === "CREATED") {
        Alert.alert("Payment not finished", "If money was taken from your account, it will show here within a few minutes.");
      }
      load(true);
    } catch (e) {
      Alert.alert("Payment", e instanceof Error ? e.message : "Could not start the payment.");
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={["top"]}>
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40, flexGrow: 1 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(true); }} tintColor={ACCENT} colors={[ACCENT]} />}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 16 }}>
          <TouchableOpacity
            onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)"))}
            accessibilityLabel="Back"
            style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: t.card, borderWidth: 1, borderColor: t.cardBorder, alignItems: "center", justifyContent: "center" }}
          >
            <Ionicons name="arrow-back" size={18} color={t.text2} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 26, fontWeight: "800", color: t.text, letterSpacing: -0.5 }}>Fees</Text>
            {studentName ? <Text style={{ fontSize: 13, color: t.text3, marginTop: 2 }}>{studentName}</Text> : null}
          </View>
        </View>

        {loading ? (
          <View style={{ flex: 1, justifyContent: "center", alignItems: "center", paddingVertical: 60 }}>
            <ActivityIndicator size="large" color={ACCENT} />
            <Text style={{ color: t.text3, marginTop: 14, fontSize: 14 }}>Loading fees…</Text>
          </View>
        ) : !available ? (
          <EmptyState
            icon="cloud-off-outline"
            title="Fees unavailable right now"
            body="We couldn't reach the fee records. Pull down to try again, or ask the centre office."
          />
        ) : accounts.length === 0 ? (
          <EmptyState
            icon="file-search-outline"
            title="No fee record found"
            body="We couldn't find an admission for this child. Please contact the centre office."
          />
        ) : (
          <>
            {accounts.map(a => (
              <AccountCard
                key={a.id}
                a={a}
                today={today}
                showProgram={accounts.length > 1 || !!a.program}
                pending={pending.filter(p => p.admissionId === a.id)}
                onPay={canPay ? setPayFor : undefined}
              />
            ))}
            <Text style={{ fontSize: 12, color: t.text3, textAlign: "center", lineHeight: 18, marginTop: 4 }}>
              Figures come from the centre&apos;s fee records. If something looks wrong, please contact the centre office.
            </Text>
          </>
        )}
      </ScrollView>
      <PaySheet key={payFor?.id ?? "none"} account={payFor} onClose={() => setPayFor(null)} onPay={pay} />
    </SafeAreaView>
  );
}
