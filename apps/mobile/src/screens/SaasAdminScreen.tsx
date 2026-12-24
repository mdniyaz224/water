import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Pressable } from "../components/SoftPressable";
import { api, readScreenCache, writeScreenCache } from "../services/api";
import { COLORS } from "../theme/colors";
import type { SaasOverviewResponse } from "../types/app";
import {
  isValidPin,
  isValidPhone,
  isValidUpi,
  normalizePhone,
  parseIntInRange,
} from "../utils/validation";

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
  const [newQrImageUrl, setNewQrImageUrl] = useState<string | null>(null);
  const [price, setPrice] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [ownerPhone, setOwnerPhone] = useState("");
  const [ownerPin, setOwnerPin] = useState("");
  const [creatingTenant, setCreatingTenant] = useState(false);
  const [busyTenantId, setBusyTenantId] = useState<string | null>(null);

  // Edit Water Dealer (Agency) state
  const [editingTenantId, setEditingTenantId] = useState<string | null>(null);
  const [tName, setTName] = useState("");
  const [tCity, setTCity] = useState("");
  const [tUpi, setTUpi] = useState("");
  const [tQrImageUrl, setTQrImageUrl] = useState<string | null>(null);
  const [tPrice, setTPrice] = useState("");
  const [tStock, setTStock] = useState("");
  const [savingTenant, setSavingTenant] = useState(false);
  const [pickingQr, setPickingQr] = useState(false);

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

  const cacheKey = `saas_overview_${token.slice(-12)}`;

  const loadOverview = useCallback(async () => {
    try {
      const res = await api.getSaasOverview(token);
      setData(res);
      writeScreenCache(cacheKey, res);
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Failed to load SaaS admin");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token, cacheKey]);

  useEffect(() => {
    let active = true;
    let freshLoaded = false;
    readScreenCache<SaasOverviewResponse>(cacheKey).then((cached) => {
      if (active && !freshLoaded && cached) {
        setData(cached);
        setLoading(false);
      }
    });
    loadOverview().finally(() => {
      freshLoaded = true;
    });
    return () => {
      active = false;
    };
  }, [loadOverview, cacheKey]);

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

  async function selectQrFromGallery(onSelected: (dataUri: string) => void) {
    const [ImagePicker, ImageManipulator] = await Promise.all([
      import("expo-image-picker"),
      import("expo-image-manipulator"),
    ]);
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert("Permission needed", "Allow gallery access to upload a QR code image.");
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });
    if (result.canceled || !result.assets[0]) return;

    setPickingQr(true);
    try {
      const manipulated = await ImageManipulator.manipulateAsync(
        result.assets[0].uri,
        [{ resize: { width: 520 } }],
        { compress: 0.72, format: ImageManipulator.SaveFormat.JPEG, base64: true }
      );
      if (!manipulated.base64) {
        throw new Error("Could not process selected QR image");
      }
      onSelected(`data:image/jpeg;base64,${manipulated.base64}`);
    } catch (err) {
      Alert.alert("QR Upload Failed", err instanceof Error ? err.message : "Could not load image");
    } finally {
      setPickingQr(false);
    }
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
    setTQrImageUrl(t.qrImageUrl ?? null);
    setTPrice(String(t.pricePerGallon));
    setTStock(String(t.vanStockDefault));
  }

  async function handleSaveTenant(tenantId: string) {
    const nextName = tName.trim();
    const nextCity = tCity.trim();
    const nextUpi = tUpi.trim();
    if (nextName.length < 2 || nextCity.length < 2 || !isValidUpi(nextUpi)) {
      Alert.alert(
        "Invalid Fields",
        "Agency name (2+ chars), city (2+ chars), and valid UPI ID (e.g. name@upi) are required."
      );
      return;
    }
    const nextPrice = parseIntInRange(tPrice, 5, 500);
    const nextStock = parseIntInRange(tStock, 5, 500);
    if (nextPrice === null || nextStock === null) {
      Alert.alert(
        "Invalid Numbers",
        "Price/Gallon (₹5-500) and Van Stock (5-500) must be whole numbers."
      );
      return;
    }
    setSavingTenant(true);
    try {
      await api.updateSaasTenant(token, tenantId, {
        name: nextName,
        city: nextCity,
        upiId: nextUpi,
        qrImageUrl: tQrImageUrl,
        pricePerGallon: nextPrice,
        vanStockDefault: nextStock,
      });
      setEditingTenantId(null);
      await loadOverview();
      Alert.alert("Agency Updated", "Water dealer details and QR code saved.");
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
    const nextPhone = normalizePhone(uPhone);
    const nextPin = uPin.trim();
    if (!nextName || !isValidPhone(nextPhone)) {
      Alert.alert("Invalid Fields", "Name and valid 10 to 15 digit phone are required.");
      return;
    }
    if (nextPin && !isValidPin(nextPin)) {
      Alert.alert("Invalid PIN", "New PIN must be 4 to 8 numeric digits.");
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
    const nextName = name.trim();
    const nextCity = city.trim();
    const nextUpi = upiId.trim();
    const nextOwnerName = ownerName.trim();
    const nextOwnerPhone = normalizePhone(ownerPhone);
    const nextOwnerPin = ownerPin.trim();
    if (nextName.length < 2 || nextCity.length < 2 || nextOwnerName.length < 2) {
      Alert.alert("Missing fields", "Enter agency name, city, and owner name (at least 2 characters each).");
      return;
    }
    if (!isValidUpi(nextUpi)) {
      Alert.alert("Invalid UPI ID", "Enter a valid UPI ID (e.g. agency@upi).");
      return;
    }
    if (!isValidPhone(nextOwnerPhone)) {
      Alert.alert("Invalid Phone", "Owner phone must be 10 to 15 digits.");
      return;
    }
    if (!isValidPin(nextOwnerPin)) {
      Alert.alert("Invalid PIN", "Owner PIN must be 4 to 8 numeric digits.");
      return;
    }
    const nextPrice = parseIntInRange(price, 5, 500);
    if (nextPrice === null) {
      Alert.alert("Invalid Price", "Price per gallon must be a whole number from ₹5 to ₹500.");
      return;
    }
    setCreatingTenant(true);
    try {
      await api.onboardTenant(token, {
        name: nextName,
        city: nextCity,
        upiId: nextUpi,
        qrImageUrl: newQrImageUrl,
        pricePerGallon: nextPrice,
        plan: "growth",
        ownerName: nextOwnerName,
        ownerPhone: nextOwnerPhone,
        ownerPin: nextOwnerPin,
      });
      setName("");
      setCity("");
      setUpiId("");
      setPrice("");
      setNewQrImageUrl(null);
      setOwnerName("");
      setOwnerPhone("");
      setOwnerPin("");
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

  function confirmDelete(title: string, message: string, onConfirm: () => Promise<void>) {
    if (Platform.OS === "web") {
      const ok = typeof window !== "undefined" ? window.confirm(`${title}\n\n${message}`) : true;
      if (ok) {
        void onConfirm();
      }
      return;
    }
    Alert.alert(title, message, [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => void onConfirm() },
    ]);
  }

  function handleDeleteTenant(t: SaasOverviewResponse["tenants"][number]) {
    confirmDelete(
      "Delete Water Agency",
      `Permanently delete "${t.name}" along with its owners, drivers, customers, and history?`,
      async () => {
        setBusyTenantId(t.id);
        try {
          await api.deleteSaasTenant(token, t.id);
          if (editingTenantId === t.id) setEditingTenantId(null);
          if (openUsersTenantId === t.id) setOpenUsersTenantId(null);
          await loadOverview();
          Alert.alert("Agency Deleted", `${t.name} has been removed.`);
        } catch (err) {
          Alert.alert("Delete failed", err instanceof Error ? err.message : "Error");
        } finally {
          setBusyTenantId(null);
        }
      }
    );
  }

  function handleDeleteUser(u: TenantUserItem, tenantId: string) {
    confirmDelete(
      "Delete User",
      `Delete ${u.name} (${u.role === "owner" ? "Water Dealer" : "Driver"})?`,
      async () => {
        setSavingUser(true);
        try {
          await api.deleteSaasUser(token, u.id);
          if (editingUserId === u.id) setEditingUserId(null);
          await Promise.all([loadTenantUsers(tenantId), loadOverview()]);
          Alert.alert("User Deleted", `${u.name} has been removed.`);
        } catch (err) {
          Alert.alert("Delete failed", err instanceof Error ? err.message : "Error");
        } finally {
          setSavingUser(false);
        }
      }
    );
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
            placeholder="Price per Gallon (₹)"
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
            placeholder="Owner PIN (4-8 digits)"
            keyboardType="number-pad"
            style={styles.input}
          />
          <View style={styles.qrUploadBox}>
            <Text style={styles.fieldLabel}>Payment QR Code Image (Control Panel Upload)</Text>
            <View style={styles.qrUploadRow}>
              {newQrImageUrl ? (
                <Image source={{ uri: newQrImageUrl }} style={styles.qrThumb} resizeMode="contain" />
              ) : (
                <View style={styles.qrThumbEmpty}>
                  <Text style={{ fontSize: 18 }}>📲</Text>
                </View>
              )}
              <View style={{ flex: 1, gap: 6 }}>
                <Text style={styles.tenantMeta}>
                  {newQrImageUrl ? "QR uploaded & ready." : "Upload agency's GPay/PhonePe/UPI QR image."}
                </Text>
                <View style={styles.rowGap}>
                  <Pressable
                    disabled={pickingQr}
                    onPress={() => selectQrFromGallery(setNewQrImageUrl)}
                    style={[styles.uploadBtn, pickingQr && { opacity: 0.65 }]}
                  >
                    <Text style={styles.uploadBtnText}>
                      {newQrImageUrl ? "📷 Change QR" : "📷 Upload QR"}
                    </Text>
                  </Pressable>
                  {newQrImageUrl && (
                    <Pressable onPress={() => setNewQrImageUrl(null)} style={styles.clearQrBtn}>
                      <Text style={styles.clearQrText}>✕ Remove</Text>
                    </Pressable>
                  )}
                </View>
              </View>
            </View>
          </View>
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
                    {t.driversCount} driver(s) · {t.customersCount} customers · ₹{t.pricePerGallon}/gal ·{" "}
                    {t.qrImageUrl ? "QR Uploaded ✓" : "No QR Uploaded"}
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
                <Pressable
                  disabled={busyTenantId === t.id}
                  onPress={() => handleDeleteTenant(t)}
                  style={[styles.deleteOutlineBtn, busyTenantId === t.id && { opacity: 0.65 }]}
                >
                  <Text style={styles.deleteOutlineBtnText}>🗑️ Delete</Text>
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
                  <View style={styles.qrUploadBox}>
                    <Text style={styles.fieldLabel}>Payment QR Code Image (Control Panel Upload)</Text>
                    <View style={styles.qrUploadRow}>
                      {tQrImageUrl ? (
                        <Image source={{ uri: tQrImageUrl }} style={styles.qrThumb} resizeMode="contain" />
                      ) : (
                        <View style={styles.qrThumbEmpty}>
                          <Text style={{ fontSize: 18 }}>📲</Text>
                        </View>
                      )}
                      <View style={{ flex: 1, gap: 6 }}>
                        <Text style={styles.tenantMeta}>
                          {tQrImageUrl
                            ? "Custom QR image will show to customers."
                            : "No QR image uploaded yet (using UPI text)."}
                        </Text>
                        <View style={styles.rowGap}>
                          <Pressable
                            disabled={pickingQr}
                            onPress={() => selectQrFromGallery(setTQrImageUrl)}
                            style={[styles.uploadBtn, pickingQr && { opacity: 0.65 }]}
                          >
                            {pickingQr ? (
                              <ActivityIndicator size="small" color={COLORS.ocean} />
                            ) : (
                              <Text style={styles.uploadBtnText}>
                                {tQrImageUrl ? "📷 Change QR" : "📷 Upload QR"}
                              </Text>
                            )}
                          </Pressable>
                          {tQrImageUrl && (
                            <Pressable onPress={() => setTQrImageUrl(null)} style={styles.clearQrBtn}>
                              <Text style={styles.clearQrText}>✕ Remove</Text>
                            </Pressable>
                          )}
                        </View>
                      </View>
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
                            <Pressable
                              disabled={savingUser}
                              onPress={() => handleDeleteUser(u, t.id)}
                              style={[styles.deleteOutlineBtn, savingUser && { opacity: 0.65 }]}
                            >
                              <Text style={styles.deleteOutlineBtnText}>🗑️</Text>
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
  deleteOutlineBtn: {
    backgroundColor: COLORS.crimsonSoft,
    borderWidth: 1,
    borderColor: COLORS.crimson,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
  },
  deleteOutlineBtnText: { fontSize: 11, fontWeight: "800", color: COLORS.crimson },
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
  qrUploadBox: {
    backgroundColor: COLORS.card,
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  qrUploadRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  qrThumb: {
    width: 60,
    height: 60,
    borderRadius: 10,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  qrThumbEmpty: {
    width: 60,
    height: 60,
    borderRadius: 10,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: COLORS.border,
    alignItems: "center",
    justifyContent: "center",
  },
  uploadBtn: { backgroundColor: COLORS.aquaSoft, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
  uploadBtnText: { color: COLORS.ocean, fontSize: 12, fontWeight: "800" },
  clearQrBtn: {
    backgroundColor: COLORS.crimsonSoft,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
  },
  clearQrText: { color: COLORS.crimson, fontSize: 12, fontWeight: "800" },
});
