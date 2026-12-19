import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { api } from "../services/api";
import { COLORS } from "../theme/colors";
import type { SaasOverviewResponse } from "../types/app";

interface Props {
  token: string;
}

export function SaasAdminScreen({ token }: Props) {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [data, setData] = useState<SaasOverviewResponse | null>(null);
  const [showAdd, setShowAdd] = useState(false);

  const [name, setName] = useState("");
  const [city, setCity] = useState("");
  const [upiId, setUpiId] = useState("");
  const [price, setPrice] = useState("40");
  const [ownerName, setOwnerName] = useState("");
  const [ownerPhone, setOwnerPhone] = useState("");
  const [ownerPin, setOwnerPin] = useState("1234");

  const loadOverview = useCallback(async () => {
    try {
      const res = await api.getSaasOverview(token);
      setData(res);
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Failed to load SaaS admin");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  async function handleOnboard() {
    if (!name.trim() || !ownerPhone.trim()) {
      Alert.alert("Missing fields", "Enter agency name and owner phone.");
      return;
    }
    try {
      await api.onboardTenant(token, {
        name: name.trim(),
        city: city.trim() || "Surat",
        upiId: upiId.trim() || "water@upi",
        pricePerGallon: Math.max(10, parseInt(price || "40", 10)),
        plan: "growth",
        ownerName: ownerName.trim() || "Agency Owner",
        ownerPhone: ownerPhone.trim(),
        ownerPin: ownerPin.trim() || "1234",
      });
      setName("");
      setCity("");
      setUpiId("");
      setOwnerName("");
      setOwnerPhone("");
      setShowAdd(false);
      await loadOverview();
    } catch (err) {
      Alert.alert("Onboarding failed", err instanceof Error ? err.message : "Error");
    }
  }

  async function toggleStatus(tenantId: string, curStatus: string) {
    const next = curStatus === "suspended" ? "active" : "suspended";
    await api.updateTenantSub(token, tenantId, { subStatus: next });
    await loadOverview();
  }

  async function handleRenew(tenantId: string) {
    await api.renewTenant(token, tenantId, { days: 30, amount: 200 });
    await loadOverview();
    Alert.alert("Renewed", "Subscription extended by +30 days (₹200).");
  }

  if (loading || !data) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={COLORS.ocean} />
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            loadOverview();
          }}
        />
      }
    >
      <View style={styles.topRow}>
        <View>
          <Text style={styles.badge}>PLATFORM CONTROL PANEL</Text>
          <Text style={styles.title}>SaaS Admin (₹200/mo)</Text>
        </View>
        <Pressable onPress={() => setShowAdd((s) => !s)} style={styles.addBtn}>
          <Text style={styles.addBtnText}>{showAdd ? "Close ✕" : "+ New Agency"}</Text>
        </Pressable>
      </View>

      {showAdd && (
        <View style={styles.drawer}>
          <TextInput value={name} onChangeText={setName} placeholder="Agency Name" style={styles.input} />
          <TextInput value={city} onChangeText={setCity} placeholder="City" style={styles.input} />
          <TextInput value={upiId} onChangeText={setUpiId} placeholder="Agency UPI ID" style={styles.input} />
          <TextInput value={price} onChangeText={setPrice} placeholder="Price/Gallon (₹40)" keyboardType="number-pad" style={styles.input} />
          <TextInput value={ownerName} onChangeText={setOwnerName} placeholder="Owner Name" style={styles.input} />
          <TextInput value={ownerPhone} onChangeText={setOwnerPhone} placeholder="Owner Phone (Login)" keyboardType="phone-pad" style={styles.input} />
          <TextInput value={ownerPin} onChangeText={setOwnerPin} placeholder="Owner 4-Digit PIN" keyboardType="number-pad" style={styles.input} />
          <Pressable onPress={handleOnboard} style={styles.saveBtn}>
            <Text style={styles.saveBtnText}>✓ Launch Tenant (₹200/mo)</Text>
          </Pressable>
        </View>
      )}

      {/* 2x2 SaaS KPIs */}
      <View style={styles.kpiGrid}>
        <View style={[styles.kpiCard, styles.mrrCard]}>
          <Text style={[styles.kpiLabel, { color: "#BAE6FD" }]}>Monthly MRR</Text>
          <Text style={[styles.kpiValue, { color: COLORS.white }]}>₹{data.kpis.mrr}</Text>
          <Text style={[styles.kpiSub, { color: "#CBD5E1" }]}>{data.kpis.activeTenants} active @ ₹200</Text>
        </View>
        <View style={[styles.kpiCard, { borderTopColor: COLORS.ocean, borderTopWidth: 4 }]}>
          <Text style={styles.kpiLabel}>Agencies</Text>
          <Text style={styles.kpiValue}>{data.kpis.totalTenants}</Text>
          <Text style={styles.kpiSub}>{data.kpis.trialTenants} trial</Text>
        </View>
        <View style={[styles.kpiCard, { borderTopColor: COLORS.emerald, borderTopWidth: 4 }]}>
          <Text style={styles.kpiLabel}>Gallons Today</Text>
          <Text style={[styles.kpiValue, { color: COLORS.emerald }]}>{data.kpis.totalGallonsToday}</Text>
          <Text style={styles.kpiSub}>All agencies</Text>
        </View>
        <View style={[styles.kpiCard, { borderTopColor: COLORS.amber, borderTopWidth: 4 }]}>
          <Text style={styles.kpiLabel}>Driver Seats</Text>
          <Text style={styles.kpiValue}>{data.kpis.totalDriverSeats}</Text>
          <Text style={styles.kpiSub}>Active drivers</Text>
        </View>
      </View>

      <Text style={styles.sectionTitle}>Subscribed Agencies</Text>
      <View style={{ gap: 10 }}>
        {data.tenants.map((t) => (
          <View key={t.id} style={styles.tenantCard}>
            <View style={styles.tenantTop}>
              <View style={{ flex: 1 }}>
                <Text style={styles.tenantName}>{t.name}</Text>
                <Text style={styles.tenantMeta}>
                  📍 {t.city} · {t.code} · {t.upiId}
                </Text>
                <Text style={styles.tenantMeta}>
                  {t.driversCount} driver(s) · {t.customersCount} customers · ₹{t.pricePerGallon}/gal
                </Text>
                <Text style={styles.tenantMeta}>
                  Exp: {t.subExpiresAt.slice(0, 10)}
                </Text>
              </View>
              <Text
                style={[
                  styles.statusBadge,
                  t.subStatus === "active"
                    ? { color: COLORS.emerald, backgroundColor: COLORS.emeraldSoft }
                    : t.subStatus === "trial"
                      ? { color: COLORS.amber, backgroundColor: COLORS.amberSoft }
                      : { color: COLORS.crimson, backgroundColor: COLORS.crimsonSoft },
                ]}
              >
                {t.subStatus.toUpperCase()}
              </Text>
            </View>

            <View style={styles.tenantActions}>
              <Pressable
                onPress={() => handleRenew(t.id)}
                style={[styles.actionBtn, { backgroundColor: COLORS.ocean }]}
              >
                <Text style={styles.actionText}>+30d (₹200)</Text>
              </Pressable>
              <Pressable
                onPress={() => toggleStatus(t.id, t.subStatus)}
                style={[
                  styles.actionBtn,
                  {
                    backgroundColor:
                      t.subStatus === "suspended" ? COLORS.emerald : COLORS.crimson,
                  },
                ]}
              >
                <Text style={styles.actionText}>
                  {t.subStatus === "suspended" ? "Activate" : "Suspend"}
                </Text>
              </Pressable>
            </View>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: 14, gap: 12, paddingBottom: 28 },
  centered: { flex: 1, justifyContent: "center", alignItems: "center" },
  topRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  badge: { fontSize: 11, fontWeight: "800", color: COLORS.ocean },
  title: { fontSize: 18, fontWeight: "900", color: COLORS.text },
  addBtn: { backgroundColor: COLORS.ocean, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12 },
  addBtnText: { color: COLORS.white, fontSize: 12, fontWeight: "800" },
  drawer: {
    backgroundColor: COLORS.card,
    borderRadius: 18,
    padding: 12,
    gap: 8,
    borderWidth: 1,
    borderColor: COLORS.ocean,
  },
  input: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    color: COLORS.text,
  },
  saveBtn: { backgroundColor: COLORS.emerald, paddingVertical: 11, borderRadius: 12, alignItems: "center" },
  saveBtnText: { color: COLORS.white, fontSize: 13, fontWeight: "800" },
  kpiGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  kpiCard: {
    width: "48.5%",
    backgroundColor: COLORS.card,
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 2,
  },
  mrrCard: { backgroundColor: COLORS.navyDark, borderColor: COLORS.navyDark },
  kpiLabel: { fontSize: 12, color: COLORS.muted, fontWeight: "700" },
  kpiValue: { fontSize: 22, fontWeight: "900", color: COLORS.text },
  kpiSub: { fontSize: 11, color: COLORS.muted },
  sectionTitle: { fontSize: 13, fontWeight: "800", color: COLORS.muted, textTransform: "uppercase" },
  tenantCard: {
    backgroundColor: COLORS.card,
    borderRadius: 18,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 10,
  },
  tenantTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 8 },
  tenantName: { fontSize: 15, fontWeight: "900", color: COLORS.text },
  tenantMeta: { fontSize: 12, color: COLORS.muted, marginTop: 2 },
  statusBadge: { fontSize: 11, fontWeight: "800", paddingHorizontal: 8, paddingVertical: 4, borderRadius: 99 },
  tenantActions: { flexDirection: "row", justifyContent: "flex-end", gap: 8 },
  actionBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10 },
  actionText: { color: COLORS.white, fontSize: 12, fontWeight: "800" },
});
