import React, { useEffect, useState } from "react";
import { ActivityIndicator, Image, Modal, StyleSheet, Text, View } from "react-native";
import { Pressable } from "./SoftPressable";
import QRCode from "react-native-qrcode-svg";
import { COLORS } from "../theme/colors";
import type { Customer, Delivery, PaymentMode, Tenant } from "../types/app";
import { CustomerAvatar } from "./CustomerAvatar";

interface Props {
  visible: boolean;
  tenant: Tenant;
  customer: Customer | null;
  delivery: Delivery | null;
  paidToday: boolean;
  onClose: () => void;
  onConfirmPaid: (params: {
    customerId: string;
    deliveryId?: string;
    mode: PaymentMode;
    amount: number;
  }) => Promise<void>;
}

export function PaymentQrModal({
  visible,
  tenant,
  customer,
  delivery,
  paidToday,
  onClose,
  onConfirmPaid,
}: Props) {
  const [mode, setMode] = useState<"daily" | "monthly">("daily");
  const [method, setMethod] = useState<"qr" | "cash">("qr");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (customer) {
      setMode(customer.billingType === "monthly" ? "monthly" : "daily");
      setMethod("qr");
    }
  }, [customer?.id, visible]);

  if (!customer) return null;

  const dailyQty = delivery?.deliveredQty ?? customer.defaultQty;
  const dailyAmt = dailyQty * tenant.pricePerGallon;
  const monthlyAmt = Math.max(customer.monthlyGallonsDue, dailyQty) * tenant.pricePerGallon;
  const amount = mode === "daily" ? dailyAmt : monthlyAmt;

  const upiUri = `upi://pay?pa=${encodeURIComponent(tenant.upiId)}&pn=${encodeURIComponent(
    tenant.name
  )}&am=${amount}&cu=INR&tn=${encodeURIComponent(`${customer.name} ${mode}`)}`;

  async function handleMarkPaid() {
    if (!customer) return;
    setSubmitting(true);
    try {
      const paymentMode: PaymentMode =
        method === "cash"
          ? mode === "daily"
            ? "daily_cash"
            : "monthly_cash"
          : mode === "daily"
            ? "daily_qr"
            : "monthly_qr";
      await onConfirmPaid({
        customerId: customer.id,
        deliveryId: delivery?.id,
        mode: paymentMode,
        amount,
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          {/* Header with Customer Photo & Address */}
          <View style={styles.header}>
            <CustomerAvatar photoUrl={customer.photoUrl} size={46} height={46} borderRadius={12} />
            <View style={styles.headerText}>
              <Text style={styles.name} numberOfLines={1}>
                {customer.name}
              </Text>
              <Text style={styles.addr} numberOfLines={1}>
                📍 {customer.address}
              </Text>
            </View>
            <Pressable onPress={onClose} style={styles.closeIcon}>
              <Text style={styles.closeIconText}>✕</Text>
            </Pressable>
          </View>

          <View style={styles.body}>
            {/* Basic Details Strip */}
            <View style={styles.detailsRow}>
              <View style={styles.detailCell}>
                <Text style={styles.detailLabel}>Gallons</Text>
                <Text style={styles.detailValue}>{dailyQty} Gal</Text>
              </View>
              <View style={[styles.detailCell, styles.detailBorder]}>
                <Text style={styles.detailLabel}>Plan</Text>
                <Text style={styles.detailValue}>
                  {customer.billingType === "monthly" ? "Monthly" : "Daily"}
                </Text>
              </View>
              <View style={styles.detailCell}>
                <Text style={styles.detailLabel}>Phone</Text>
                <Text style={styles.detailValue} numberOfLines={1}>
                  {customer.phone}
                </Text>
              </View>
            </View>

            {/* Daily vs Monthly Toggle */}
            <View style={styles.toggleWrap}>
              <Pressable
                onPress={() => setMode("daily")}
                style={[styles.toggleBtn, mode === "daily" && styles.toggleActiveOcean]}
              >
                <Text style={[styles.toggleText, mode === "daily" && styles.toggleTextActive]}>
                  💧 Daily Pay
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setMode("monthly")}
                style={[styles.toggleBtn, mode === "monthly" && styles.toggleActiveNavy]}
              >
                <Text style={[styles.toggleText, mode === "monthly" && styles.toggleTextActive]}>
                  📅 Monthly Bill
                </Text>
              </Pressable>
            </View>

            {/* Payment Method Toggle: QR vs Cash */}
            <View style={styles.toggleWrap}>
              <Pressable
                onPress={() => setMethod("qr")}
                style={[styles.toggleBtn, method === "qr" && styles.toggleActiveOcean]}
              >
                <Text style={[styles.toggleText, method === "qr" && styles.toggleTextActive]}>
                  📲 Pay by QR
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setMethod("cash")}
                style={[styles.toggleBtn, method === "cash" && styles.toggleActiveEmerald]}
              >
                <Text style={[styles.toggleText, method === "cash" && styles.toggleTextActive]}>
                  💵 Cash Accepted
                </Text>
              </Pressable>
            </View>

            {paidToday && (
              <View style={styles.paidBanner}>
                <Text style={styles.paidBannerText}>
                  ✅ PAID! Updated on Dashboard & Driver App
                </Text>
              </View>
            )}

            {/* High Contrast QR or Cash Box */}
            {method === "qr" ? (
              <View style={styles.qrBox}>
                <Text style={styles.amount}>₹{amount}</Text>
                <Text style={styles.subAmount}>
                  {mode === "daily"
                    ? `Today: ${dailyQty} Gal × ₹${tenant.pricePerGallon}`
                    : `Monthly: ${Math.max(customer.monthlyGallonsDue, dailyQty)} Gal × ₹${tenant.pricePerGallon}`}
                </Text>
                <View style={styles.qrFrame}>
                  {tenant.qrImageUrl ? (
                    <Image
                      source={{ uri: tenant.qrImageUrl }}
                      style={styles.uploadedQr}
                      resizeMode="contain"
                    />
                  ) : (
                    <QRCode value={upiUri} size={156} color="#0F172A" backgroundColor="#FFFFFF" />
                  )}
                </View>
                <Text style={styles.upiText}>UPI: {tenant.upiId}</Text>
              </View>
            ) : (
              <View style={[styles.qrBox, styles.cashBox]}>
                <Text style={styles.cashEmoji}>💵</Text>
                <Text style={styles.amount}>₹{amount}</Text>
                <Text style={styles.subAmount}>
                  {mode === "daily"
                    ? `Cash for Today (${dailyQty} Gal × ₹${tenant.pricePerGallon})`
                    : `Cash for Monthly Bill (${Math.max(customer.monthlyGallonsDue, dailyQty)} Gal)`}
                </Text>
                <Text style={styles.cashHint}>
                  Collect ₹{amount} cash directly from {customer.name}
                </Text>
              </View>
            )}

            <View style={styles.footerBtns}>
              <Pressable
                onPress={handleMarkPaid}
                disabled={submitting || paidToday}
                style={[styles.confirmBtn, (submitting || paidToday) && { opacity: 0.65 }]}
              >
                {submitting ? (
                  <View style={styles.btnLoaderRow}>
                    <ActivityIndicator size="small" color={COLORS.white} />
                    <Text style={styles.confirmBtnText}>Saving Payment...</Text>
                  </View>
                ) : (
                  <Text style={styles.confirmBtnText}>
                    {paidToday
                      ? "✅ Paid (Synced)"
                      : method === "cash"
                        ? `💵 Cash Received · ₹${amount}`
                        : `✓ Payment Received · ₹${amount}`}
                  </Text>
                )}
              </Pressable>
              <Pressable onPress={onClose} style={styles.cancelBtn}>
                <Text style={styles.cancelBtnText}>Close</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.72)",
    justifyContent: "center",
    padding: 18,
  },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 26,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  header: {
    backgroundColor: COLORS.navyDark,
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  headerText: { flex: 1 },
  name: { color: COLORS.white, fontSize: 16, fontWeight: "800" },
  addr: { color: "#BAE6FD", fontSize: 12, marginTop: 2 },
  closeIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(255,255,255,0.18)",
    alignItems: "center",
    justifyContent: "center",
  },
  closeIconText: { color: COLORS.white, fontWeight: "800", fontSize: 14 },
  body: { padding: 14, gap: 10 },
  detailsRow: {
    flexDirection: "row",
    backgroundColor: COLORS.bg,
    borderRadius: 14,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  detailCell: { flex: 1, alignItems: "center", paddingHorizontal: 4 },
  detailBorder: { borderLeftWidth: 1, borderRightWidth: 1, borderColor: COLORS.border },
  detailLabel: { fontSize: 11, color: COLORS.muted },
  detailValue: { fontSize: 12, fontWeight: "800", color: COLORS.text, marginTop: 2 },
  toggleWrap: {
    flexDirection: "row",
    backgroundColor: COLORS.bg,
    borderRadius: 14,
    padding: 4,
    gap: 4,
  },
  toggleBtn: { flex: 1, paddingVertical: 8, borderRadius: 10, alignItems: "center" },
  toggleActiveOcean: { backgroundColor: COLORS.ocean },
  toggleActiveNavy: { backgroundColor: COLORS.navy },
  toggleActiveEmerald: { backgroundColor: COLORS.emerald },
  toggleText: { fontSize: 12, fontWeight: "700", color: COLORS.muted },
  toggleTextActive: { color: COLORS.white },
  paidBanner: {
    backgroundColor: COLORS.emerald,
    padding: 8,
    borderRadius: 12,
    alignItems: "center",
  },
  paidBannerText: { color: COLORS.white, fontSize: 12, fontWeight: "800" },
  qrBox: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 12,
    alignItems: "center",
    gap: 4,
  },
  amount: { fontSize: 28, fontWeight: "900", color: COLORS.navyDark },
  subAmount: { fontSize: 12, color: COLORS.muted, fontWeight: "600" },
  qrFrame: { padding: 8, backgroundColor: COLORS.white },
  uploadedQr: { width: 164, height: 164, borderRadius: 10 },
  cashBox: { borderColor: COLORS.emerald, backgroundColor: COLORS.emeraldSoft, paddingVertical: 18 },
  cashEmoji: { fontSize: 34 },
  cashHint: { fontSize: 12, fontWeight: "700", color: COLORS.emerald, marginTop: 4, textAlign: "center" },
  upiText: { fontSize: 11, color: COLORS.muted, fontFamily: "monospace" },
  footerBtns: { flexDirection: "row", gap: 8 },
  confirmBtn: {
    flex: 1,
    backgroundColor: COLORS.emerald,
    paddingVertical: 13,
    borderRadius: 14,
    alignItems: "center",
  },
  confirmBtnText: { color: COLORS.white, fontSize: 13, fontWeight: "800" },
  btnLoaderRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  cancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderRadius: 14,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    justifyContent: "center",
  },
  cancelBtnText: { fontSize: 12, fontWeight: "700", color: COLORS.text },
});
