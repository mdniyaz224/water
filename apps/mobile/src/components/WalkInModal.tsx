import React, { useState } from "react";
import { ActivityIndicator, Image, Modal, StyleSheet, Text, TextInput, View } from "react-native";
import { Pressable } from "./SoftPressable";
import QRCode from "react-native-qrcode-svg";
import { COLORS } from "../theme/colors";
import type { Tenant } from "../types/app";
import { BottleVisuals } from "./BottleVisuals";

interface Props {
  visible: boolean;
  tenant: Tenant;
  onClose: () => void;
  onComplete: (params: {
    qty: number;
    hasJarDeposit: boolean;
    paymentMode: "walkin_cash" | "walkin_qr";
    spot?: string;
  }) => Promise<void>;
}

export function WalkInModal({ visible, tenant, onClose, onComplete }: Props) {
  const [qty, setQty] = useState(1);
  const [hasDeposit, setHasDeposit] = useState(false);
  const [spot, setSpot] = useState("");
  const [showQr, setShowQr] = useState(false);
  const [busy, setBusy] = useState(false);

  const total = qty * tenant.pricePerGallon + (hasDeposit ? tenant.jarDepositAmount : 0);
  const upiUri = `upi://pay?pa=${encodeURIComponent(tenant.upiId)}&pn=${encodeURIComponent(
    tenant.name
  )}&am=${total}&cu=INR&tn=WalkIn`;

  function resetAndClose() {
    setQty(1);
    setHasDeposit(false);
    setSpot("");
    setShowQr(false);
    onClose();
  }

  async function submitSale(mode: "walkin_cash" | "walkin_qr") {
    setBusy(true);
    try {
      await onComplete({
        qty,
        hasJarDeposit: hasDeposit,
        paymentMode: mode,
        spot: spot.trim() || undefined,
      });
      resetAndClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={resetAndClose}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.header}>
            <View>
              <Text style={styles.title}>🚶 Walk-In / Random Sale</Text>
              <Text style={styles.subtitle}>No subscription · Instant Cash or QR</Text>
            </View>
            <Pressable onPress={resetAndClose} style={styles.closeBtn}>
              <Text style={styles.closeText}>✕</Text>
            </Pressable>
          </View>

          {!showQr ? (
            <View style={styles.body}>
              <View style={styles.qtyBox}>
                <View style={styles.qtyHeader}>
                  <Text style={styles.label}>How many gallons?</Text>
                  <Text style={styles.priceTag}>₹{total}</Text>
                </View>

                <View style={styles.stepperRow}>
                  <BottleVisuals count={qty} />
                  <View style={styles.stepperBtns}>
                    <Pressable
                      onPress={() => setQty((q) => Math.max(1, q - 1))}
                      style={[styles.stepBtn, { backgroundColor: COLORS.crimsonSoft }]}
                    >
                      <Text style={[styles.stepText, { color: COLORS.crimson }]}>−</Text>
                    </Pressable>
                    <Text style={styles.qtyNum}>{qty}</Text>
                    <Pressable
                      onPress={() => setQty((q) => Math.min(20, q + 1))}
                      style={[styles.stepBtn, { backgroundColor: COLORS.emeraldSoft }]}
                    >
                      <Text style={[styles.stepText, { color: COLORS.emerald }]}>+</Text>
                    </Pressable>
                  </View>
                </View>

                <View style={styles.presetsRow}>
                  {[1, 2, 3].map((n) => (
                    <Pressable
                      key={n}
                      onPress={() => setQty(n)}
                      style={[styles.presetBtn, qty === n && styles.presetActive]}
                    >
                      <Text style={[styles.presetText, qty === n && { color: COLORS.white }]}>
                        {"💧".repeat(n)} {n} Gal
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              <View style={styles.depositRow}>
                <Pressable
                  onPress={() => setHasDeposit(false)}
                  style={[styles.depBtn, !hasDeposit && styles.depActiveGreen]}
                >
                  <Text style={styles.depTitle}>♻ Own Jar</Text>
                  <Text style={styles.depSub}>₹0 deposit</Text>
                </Pressable>
                <Pressable
                  onPress={() => setHasDeposit(true)}
                  style={[styles.depBtn, hasDeposit && styles.depActiveAmber]}
                >
                  <Text style={styles.depTitle}>🧴 New Jar</Text>
                  <Text style={styles.depSub}>+₹{tenant.jarDepositAmount} deposit</Text>
                </Pressable>
              </View>

              <TextInput
                value={spot}
                onChangeText={setSpot}
                placeholder="Optional: Spot / Name (leave empty if in hurry)"
                placeholderTextColor={COLORS.muted}
                style={styles.input}
              />

              <View style={styles.payBtns}>
                <Pressable
                  disabled={busy}
                  onPress={() => submitSale("walkin_cash")}
                  style={[styles.payBtn, { backgroundColor: COLORS.emerald }, busy && { opacity: 0.65 }]}
                >
                  {busy ? (
                    <ActivityIndicator size="small" color={COLORS.white} />
                  ) : (
                    <>
                      <Text style={styles.payBtnTitle}>💵 CASH PAID</Text>
                      <Text style={styles.payBtnAmt}>₹{total}</Text>
                    </>
                  )}
                </Pressable>
                <Pressable
                  disabled={busy}
                  onPress={() => setShowQr(true)}
                  style={[styles.payBtn, { backgroundColor: COLORS.royalBlue }, busy && { opacity: 0.65 }]}
                >
                  <Text style={styles.payBtnTitle}>📲 PAY BY QR</Text>
                  <Text style={styles.payBtnAmt}>₹{total}</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={styles.body}>
              <View style={styles.qrBox}>
                <Text style={styles.qrTitle}>🚶 Walk-In Instant QR</Text>
                <Text style={styles.qrAmount}>₹{total}</Text>
                {tenant.qrImageUrl ? (
                  <Image
                    source={{ uri: tenant.qrImageUrl }}
                    style={{ width: 164, height: 164, borderRadius: 10 }}
                    resizeMode="contain"
                  />
                ) : (
                  <QRCode value={upiUri} size={160} color="#0F172A" backgroundColor="#FFFFFF" />
                )}
                <Text style={styles.qrUpi}>UPI: {tenant.upiId}</Text>
              </View>
              <View style={styles.payBtns}>
                <Pressable
                  disabled={busy}
                  onPress={() => submitSale("walkin_qr")}
                  style={[styles.payBtn, { backgroundColor: COLORS.emerald, flex: 2 }, busy && { opacity: 0.65 }]}
                >
                  {busy ? (
                    <ActivityIndicator size="small" color={COLORS.white} />
                  ) : (
                    <Text style={styles.payBtnTitle}>✓ Payment Received</Text>
                  )}
                </Pressable>
                <Pressable
                  onPress={() => setShowQr(false)}
                  style={[styles.backBtn, { flex: 1 }]}
                >
                  <Text style={styles.backText}>← Back</Text>
                </Pressable>
              </View>
            </View>
          )}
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
  card: { backgroundColor: COLORS.card, borderRadius: 26, overflow: "hidden" },
  header: {
    backgroundColor: "#78350F",
    padding: 14,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  title: { color: COLORS.white, fontSize: 16, fontWeight: "800" },
  subtitle: { color: "#FDE68A", fontSize: 12, marginTop: 2 },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(255,255,255,0.2)",
    alignItems: "center",
    justifyContent: "center",
  },
  closeText: { color: COLORS.white, fontWeight: "800" },
  body: { padding: 14, gap: 12 },
  qtyBox: {
    backgroundColor: COLORS.bg,
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 10,
  },
  qtyHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  label: { fontSize: 13, fontWeight: "700", color: COLORS.text },
  priceTag: { fontSize: 16, fontWeight: "900", color: COLORS.ocean },
  stepperRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  stepperBtns: { flexDirection: "row", alignItems: "center", gap: 8 },
  stepBtn: { width: 38, height: 38, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  stepText: { fontSize: 20, fontWeight: "900" },
  qtyNum: { fontSize: 20, fontWeight: "900", minWidth: 26, textAlign: "center", color: COLORS.text },
  presetsRow: { flexDirection: "row", gap: 6 },
  presetBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    backgroundColor: COLORS.card,
    alignItems: "center",
  },
  presetActive: { backgroundColor: COLORS.ocean, borderColor: COLORS.ocean },
  presetText: { fontSize: 12, fontWeight: "800", color: COLORS.text },
  depositRow: { flexDirection: "row", gap: 8 },
  depBtn: {
    flex: 1,
    padding: 10,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    alignItems: "center",
  },
  depActiveGreen: { borderColor: COLORS.emerald, backgroundColor: COLORS.emeraldSoft },
  depActiveAmber: { borderColor: COLORS.amber, backgroundColor: COLORS.amberSoft },
  depTitle: { fontSize: 12, fontWeight: "800", color: COLORS.text },
  depSub: { fontSize: 11, color: COLORS.muted, marginTop: 2 },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: COLORS.text,
    backgroundColor: COLORS.bg,
  },
  payBtns: { flexDirection: "row", gap: 8 },
  payBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  payBtnTitle: { color: COLORS.white, fontSize: 12, fontWeight: "800" },
  payBtnAmt: { color: COLORS.white, fontSize: 15, fontWeight: "900", marginTop: 2 },
  qrBox: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 16,
    alignItems: "center",
    gap: 8,
  },
  qrTitle: { fontSize: 13, fontWeight: "800", color: COLORS.amber },
  qrAmount: { fontSize: 28, fontWeight: "900", color: COLORS.navyDark },
  qrUpi: { fontSize: 11, color: COLORS.muted, fontFamily: "monospace" },
  backBtn: {
    backgroundColor: COLORS.bg,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: "center",
    justifyContent: "center",
  },
  backText: { fontSize: 13, fontWeight: "700", color: COLORS.text },
});
