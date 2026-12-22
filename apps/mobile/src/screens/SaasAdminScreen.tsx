import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Pressable } from "../components/SoftPressable";
import { api } from "../services/api";
import { COLORS } from "../theme/colors";
import type { SaasOverviewResponse } from "../types/app";

interface Props {
  token: string;
}

interface TenantUserItem {
  id: string;
  tenantId: string | null;
  name: string;
  phone: string;
  role: "owner" | "driver";
  area?: string | null;
  isActive: boolean;
  createdAt: string;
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
  const [creatingTenant, setCreatingTenant] = useState(false);
  const [busyTenantId, setBusyTenantId] = useState<string | null>(null);

  // Edit Water Dealer (Agency) state
  const [editingTenantId, setEditingTenantId] = useState<string | null>(null);
  const [tName, setTName] = useState("");
  const [tCity, setTCity] = useState("");
  const [tUpi, setTUpi] = useState("");
  const [tPrice, setTPrice] = useState("");
  const [tStock, setTStock] = useState("");
  const [savingTenant, setSavingTenant] = useState(false);

  // Inspect & Edit Agency Users (Water Dealer Owner + Drivers)
  const [usersByTenant, setUsersByTenant] = useState<Record<string, TenantUserItem[]>>({});
  const [openUsersTenantId, setOpenUsersTenantId] = useState<string | null>(null);
  const [loadingUsersTenantId, setLoadingUsersTenantId] = useState<string | null>(null);

  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [uName, setUName] = useState("");
  const [uPhone, setUPhone] = useState("");
  const [uArea, setUArea] = useState("");
  const [uPin, setUPin] = useState("");
  const [savingUser, setSavingUser] = useState(false);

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

  async function loadTenantUsers(tenantId: string) {
    setLoadingUsersTenantId(tenantId);
    try {
      const res = await api.getSaasTenantUsers(token, tenantId);
      setUsersByTenant((prev) => ({ ...prev, [tenantId]: res.users }));
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Failed to load users");
    } finally {
      setLoadingUsersTenantId(null);
    }
  }

  async function toggleTenantUsers(tenantId: string) {
    if (openUsersTenantId === tenantId) {
      setOpenUsersTenantId(null);
      setEditingUserId(null);
      return;
    }
    setOpenUsersTenantId(tenantId);
    setEditingTenantId(null);
    setEditingUserId(null);
    await loadTenantUsers(tenantId);
  }

  function startEditTenant(t: SaasOverviewResponse["tenants"][number]) {
    if (editingTenantId === t.id) {
      setEditingTenantId(null);
      return;
    }
    setEditingTenantId(t.id);
    setOpenUsersTenantId(null);
    setTName(t.name);
    setTCity(t.city);
    setTUpi(t.upiId);
    setTPrice(String(t.pricePerGallon));
    setTStock(String(t.vanStockDefault));
  }

  async function handleSaveTenant(tenantId: string) {
    if (!tName.trim() || !tCity.trim() || !tUpi.trim()) {
      Alert.alert("Invalid Fields", "Agency name, city, and UPI ID are required.");
      return;
    }
    setSavingTenant(true);
    try {
      await api.updateSaasTenant(token, tenantId, {
        name: tName.trim(),
        city: tCity.trim(),
        upiId: tUpi.trim(),
        pricePerGallon: Math.max(5, parseInt(tPrice || "40", 10)),
        vanStockDefault: Math.max(5, parseInt(tStock || "40", 10)),
      });
      setEditingTenantId(null);
      await loadOverview();
      Alert.alert("Agency Updated", "Water dealer details saved.");
    } catch (err) {
      Alert.alert("Update failed", err instanceof Error ? err.message : "Error");
    } finally {
      setSavingTenant(false);
    }
  }

  function startEditUser(u: TenantUserItem) {
    if (editingUserId === u.id) {
      setEditingUserId(null);
      return;
    }
    setEditingUserId(u.id);
    setUName(u.name);
    setUPhone(u.phone);
    setUArea(u.area ?? "");
    setUPin("");
  }

  async function handleSaveUser(u: TenantUserItem, tenantId: string) {
    const nextName = uName.trim();
    const nextPhone = uPhone.trim();
    const nextPin = uPin.trim();
    if (!nextName || nextPhone.length < 6) {
      Alert.alert("Invalid Fields", "Name and valid phone (6+ digits) are required.");
      return;
    }
    if (nextPin && (nextPin.length < 4 || nextPin.length > 8)) {
      Alert.alert("Invalid PIN", "New PIN must be 4 to 8 digits.");
      return;
    }
    setSavingUser(true);
    try {
      await api.updateSaasUser(token, u.id, {
        name: nextName,
        phone: nextPhone,
        ...(u.role === "driver" ? { area: uArea.trim() || null } : {}),
        ...(nextPin ? { pin: nextPin } : {}),
      });
      setEditingUserId(null);
      setUPin("");
      await Promise.all([loadTenantUsers(tenantId), loadOverview()]);
      Alert.alert("User Updated", `${nextName} updated successfully.`);
    } catch (err) {
      Alert.alert("Update failed", err instanceof Error ? err.message : "Error");
    } finally {
      setSavingUser(false);
    }
  }

  async function handleToggleUserActive(u: TenantUserItem, tenantId: string) {
    setSavingUser(true);
    try {
      await api.updateSaasUser(token, u.id, { isActive: !u.isActive });
      await Promise.all([loadTenantUsers(tenantId), loadOverview()]);
    } catch (err) {
      Alert.alert("Update failed", err instanceof Error ? err.message : "Error");
    } finally {
      setSavingUser(false);
    }
  }

  async function handleOnboard() {
    if (!name.trim() || !ownerPhone.trim()) {
      Alert.alert("Missing fields", "Enter agency name and owner phone.");
      return;
    }
    setCreatingTenant(true);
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
      Alert.alert("Agency Launched", "New water agency created.");
    } catch (err) {
      Alert.alert("Onboarding failed", err instanceof Error ? err.message : "Error");
    } finally {
      setCreatingTenant(false);
    }
  }

  async function toggleStatus(tenantId: string, curStatus: string) {
    setBusyTenantId(tenantId);
    try {
      const next = curStatus === "suspended" ? "active" : "suspended";
      await api.updateTenantSub(token, tenantId, { subStatus: next });
      await loadOverview();
    } catch (err) {
      Alert.alert("Update failed", err instanceof Error ? err.message : "Error");
    } finally {
      setBusyTenantId(null);
    }
  }

  async function handleRenew(tenantId: string) {
    setBusyTenantId(tenantId);
    try {
      await api.renewTenant(token, tenantId, { days: 30, amount: 200 });
      await loadOverview();
      Alert.alert("Renewed", "Subscription extended by +30 days (₹200).");
    } catch (err) {
      Alert.alert("Renew failed", err instanceof Error ? err.message : "Error");
    } finally {
      setBusyTenantId(null);
    }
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
      keyboardShouldPersistTaps="handled"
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
          <TextInput
            value={price}
            onChangeText={setPrice}
            placeholder="Price/Gallon (₹40)"
            keyboardType="number-pad"
            style={styles.input}
          />
          <TextInput value={ownerName} onChangeText={setOwnerName} placeholder="Owner Name" style={styles.input} />
          <TextInput
            value={ownerPhone}
            onChangeText={setOwnerPhone}
            placeholder="Owner Phone (Login)"
            keyboardType="phone-pad"
            style={styles.input}
          />
          <TextInput
            value={ownerPin}
            onChangeText={setOwnerPin}
            placeholder="Owner 4-Digit PIN"
            keyboardType="number-pad"
            style={styles.input}
          />
          <Pressable
            disabled={creatingTenant}
            onPress={handleOnboard}
            style={[styles.saveBtn, creatingTenant && { opacity: 0.7 }]}
          >
            {creatingTenant ? (
              <View style={styles.btnLoaderRow}>
                <ActivityIndicator size="small" color={COLORS.white} />
                <Text style={styles.saveBtnText}>Launching...</Text>
              </View>
            ) : (
              <Text style={styles.saveBtnText}>✓ Launch Tenant (₹200/mo)</Text>
            )}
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
        {data.tenants.map((t) => {
          const users = usersByTenant[t.id] ?? [];
          const isUsersOpen = openUsersTenantId === t.id;
          const isEditingTenant = editingTenantId === t.id;
          const isLoadingUsers = loadingUsersTenantId === t.id;

          return (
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
                  <Text style={styles.tenantMeta}>Exp: {t.subExpiresAt.slice(0, 10)}</Text>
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
                <Pressable onPress={() => startEditTenant(t)} style={styles.outlineBtn}>
                  <Text style={styles.outlineBtnText}>
                    {isEditingTenant ? "Cancel" : "✏️ Edit Agency"}
                  </Text>
                </Pressable>
                <Pressable onPress={() => toggleTenantUsers(t.id)} style={styles.outlineBtn}>
                  {isLoadingUsers ? (
                    <ActivityIndicator size="small" color={COLORS.ocean} />
                  ) : (
                    <Text style={styles.outlineBtnText}>
                      {isUsersOpen ? "Hide Users ▲" : "👥 Owner & Drivers"}
                    </Text>
                  )}
                </Pressable>
                <Pressable
                  disabled={busyTenantId === t.id}
                  onPress={() => handleRenew(t.id)}
                  style={[
                    styles.actionBtn,
                    { backgroundColor: COLORS.ocean },
                    busyTenantId === t.id && { opacity: 0.65 },
                  ]}
                >
                  {busyTenantId === t.id ? (
                    <ActivityIndicator size="small" color={COLORS.white} />
                  ) : (
                    <Text style={styles.actionText}>+30d</Text>
                  )}
                </Pressable>
                <Pressable
                  disabled={busyTenantId === t.id}
                  onPress={() => toggleStatus(t.id, t.subStatus)}
                  style={[
                    styles.actionBtn,
                    { backgroundColor: t.subStatus === "suspended" ? COLORS.emerald : COLORS.crimson },
                    busyTenantId === t.id && { opacity: 0.65 },
                  ]}
                >
                  {busyTenantId === t.id ? (
                    <ActivityIndicator size="small" color={COLORS.white} />
                  ) : (
                    <Text style={styles.actionText}>
                      {t.subStatus === "suspended" ? "Activate" : "Suspend"}
                    </Text>
                  )}
                </Pressable>
              </View>

              {/* Inline Edit Water Dealer (Agency) */}
              {isEditingTenant && (
                <View style={styles.subBox}>
                  <Text style={styles.subBoxTitle}>Edit Water Dealer Details</Text>
                  <View style={styles.rowGap}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.fieldLabel}>Agency Name</Text>
                      <TextInput value={tName} onChangeText={setTName} style={styles.input} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.fieldLabel}>City</Text>
                      <TextInput value={tCity} onChangeText={setTCity} style={styles.input} />
                    </View>
                  </View>
                  <View>
                    <Text style={styles.fieldLabel}>UPI ID</Text>
                    <TextInput value={tUpi} onChangeText={setTUpi} style={styles.input} />
                  </View>
                  <View style={styles.rowGap}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.fieldLabel}>Price / Gal (₹)</Text>
                      <TextInput
                        value={tPrice}
                        onChangeText={setTPrice}
                        keyboardType="number-pad"
                        style={styles.input}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.fieldLabel}>Van Stock</Text>
                      <TextInput
                        value={tStock}
                        onChangeText={setTStock}
                        keyboardType="number-pad"
                        style={styles.input}
                      />
                    </View>
                  </View>
                  <Pressable
                    disabled={savingTenant}
                    onPress={() => handleSaveTenant(t.id)}
                    style={[styles.saveBtn, savingTenant && { opacity: 0.7 }]}
                  >
                    {savingTenant ? (
                      <View style={styles.btnLoaderRow}>
                        <ActivityIndicator size="small" color={COLORS.white} />
                        <Text style={styles.saveBtnText}>Saving...</Text>
                      </View>
                    ) : (
                      <Text style={styles.saveBtnText}>✓ Save Agency</Text>
                    )}
                  </Pressable>
                </View>
              )}

              {/* Agency Users List (Water Dealer Owner + Drivers) */}
              {isUsersOpen && (
                <View style={styles.subBox}>
                  <Text style={styles.subBoxTitle}>Owner & Delivery Boys ({users.length})</Text>
                  {users.length === 0 ? (
                    <Text style={styles.tenantMeta}>No users found.</Text>
                  ) : (
                    users.map((u) => {
                      const isEditingThisUser = editingUserId === u.id;
                      return (
                        <View key={u.id} style={styles.userBlock}>
                          <View style={styles.userRow}>
                            <View style={{ flex: 1 }}>
                              <Text style={styles.userName}>
                                {u.name}{" "}
                                <Text style={styles.userRole}>
                                  ({u.role === "owner" ? "Water Dealer" : "Driver"})
                                </Text>
                              </Text>
                              <Text style={styles.tenantMeta}>
                                📞 {u.phone}
                                {u.role === "driver" ? ` · 📍 ${u.area || "All Areas"}` : ""}
                              </Text>
                            </View>
                            <Pressable
                              disabled={savingUser}
                              onPress={() => handleToggleUserActive(u, t.id)}
                              style={[
                                styles.miniBadge,
                                {
                                  backgroundColor: u.isActive ? COLORS.emeraldSoft : COLORS.crimsonSoft,
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.miniBadgeText,
                                  { color: u.isActive ? COLORS.emerald : COLORS.crimson },
                                ]}
                              >
                                {u.isActive ? "ACTIVE" : "OFF"}
                              </Text>
                            </Pressable>
                            <Pressable onPress={() => startEditUser(u)} style={styles.outlineBtn}>
                              <Text style={styles.outlineBtnText}>
                                {isEditingThisUser ? "Cancel" : "✏️ Edit"}
                              </Text>
                            </Pressable>
                          </View>

                          {isEditingThisUser && (
                            <View style={styles.editUserForm}>
                              <View style={styles.rowGap}>
                                <View style={{ flex: 1 }}>
                                  <Text style={styles.fieldLabel}>Full Name</Text>
                                  <TextInput value={uName} onChangeText={setUName} style={styles.input} />
                                </View>
                                <View style={{ flex: 1 }}>
                                  <Text style={styles.fieldLabel}>Phone</Text>
                                  <TextInput
                                    value={uPhone}
                                    onChangeText={setUPhone}
                                    keyboardType="phone-pad"
                                    style={styles.input}
                                  />
                                </View>
                              </View>
                              <View style={styles.rowGap}>
                                {u.role === "driver" && (
                                  <View style={{ flex: 1 }}>
                                    <Text style={styles.fieldLabel}>Area / Route</Text>
                                    <TextInput
                                      value={uArea}
                                      onChangeText={setUArea}
                                      placeholder="All Areas"
                                      style={styles.input}
                                    />
                                  </View>
                                )}
                                <View style={{ flex: 1 }}>
                                  <Text style={styles.fieldLabel}>New PIN (optional)</Text>
                                  <TextInput
                                    value={uPin}
                                    onChangeText={setUPin}
                                    placeholder="Leave blank"
                                    keyboardType="number-pad"
                                    secureTextEntry
                                    maxLength={8}
                                    style={styles.input}
                                  />
                                </View>
                              </View>
                              <Pressable
                                disabled={savingUser}
                                onPress={() => handleSaveUser(u, t.id)}
                                style={[styles.saveBtn, savingUser && { opacity: 0.7 }]}
                              >
                                {savingUser ? (
                                  <View style={styles.btnLoaderRow}>
                                    <ActivityIndicator size="small" color={COLORS.white} />
                                    <Text style={styles.saveBtnText}>Saving...</Text>
                                  </View>
                                ) : (
                                  <Text style={styles.saveBtnText}>✓ Save User</Text>
                                )}
                              </Pressable>
                            </View>
                          )}
                        </View>
                      );
                    })
                  )}
                </View>
              )}
            </View>
          );
        })}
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
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 13,
    color: COLORS.text,
  },
  fieldLabel: { fontSize: 11, fontWeight: "700", color: COLORS.muted, marginBottom: 3 },
  rowGap: { flexDirection: "row", gap: 8, alignItems: "center" },
  saveBtn: { backgroundColor: COLORS.emerald, paddingVertical: 11, borderRadius: 12, alignItems: "center" },
  saveBtnText: { color: COLORS.white, fontSize: 13, fontWeight: "800" },
  btnLoaderRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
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
  tenantActions: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 6 },
  outlineBtn: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
  },
  outlineBtnText: { fontSize: 11, fontWeight: "800", color: COLORS.text },
  actionBtn: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10 },
  actionText: { color: COLORS.white, fontSize: 11, fontWeight: "800" },
  subBox: {
    backgroundColor: COLORS.bg,
    borderRadius: 14,
    padding: 10,
    gap: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  subBoxTitle: { fontSize: 12, fontWeight: "900", color: COLORS.text },
  userBlock: {
    backgroundColor: COLORS.card,
    borderRadius: 12,
    padding: 10,
    gap: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  userRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  userName: { fontSize: 13, fontWeight: "800", color: COLORS.text },
  userRole: { fontSize: 11, fontWeight: "700", color: COLORS.ocean },
  miniBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 99 },
  miniBadgeText: { fontSize: 10, fontWeight: "800" },
  editUserForm: { gap: 8, paddingTop: 4, borderTopWidth: 1, borderColor: COLORS.bg },
});
