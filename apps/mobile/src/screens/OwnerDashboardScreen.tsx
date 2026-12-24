import React, { Suspense, lazy, useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Pressable } from "../components/SoftPressable";
import { CustomerAvatar } from "../components/CustomerAvatar";

const PaymentQrModal = lazy(() =>
  import("../components/PaymentQrModal").then((m) => ({ default: m.PaymentQrModal }))
);
import { api, readScreenCache, writeScreenCache } from "../services/api";
import { COLORS } from "../theme/colors";
import {
  isValidPin,
  isValidPhone,
  isValidUpi,
  normalizePhone,
  parseIntInRange,
} from "../utils/validation";
import type {
  BillingType,
  DeliveryCard,
  OwnerDashboardResponse,
  OwnerReportResponse,
  PaymentMode,
} from "../types/app";

interface Props {
  token: string;
}

type DashSection = "overview" | "drivers" | "stops" | "reports";

export function OwnerDashboardScreen({ token }: Props) {
  const [section, setSection] = useState<DashSection>("overview");
  const [loading, setLoading] = useState(true);
  const [dash, setDash] = useState<OwnerDashboardResponse | null>(null);
  const [report, setReport] = useState<OwnerReportResponse | null>(null);
  const [period, setPeriod] = useState<"daily" | "weekly" | "monthly">("daily");
  const [filter, setFilter] = useState<"all" | "pending" | "delivered" | "skipped" | "walkin">("all");

  const [showAddCustomer, setShowAddCustomer] = useState(false);
  const [showAddDriver, setShowAddDriver] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [drivers, setDrivers] = useState<
    Array<{ id: string; name: string; phone: string; area?: string | null; dailyTarget: number; isActive: boolean }>
  >([]);
  const [dName, setDName] = useState("");
  const [dPhone, setDPhone] = useState("");
  const [dPin, setDPin] = useState("");
  const [dArea, setDArea] = useState("");
  const [creatingDriver, setCreatingDriver] = useState(false);
  const [editingDriverId, setEditingDriverId] = useState<string | null>(null);
  const [editDName, setEditDName] = useState("");
  const [editDPhone, setEditDPhone] = useState("");
  const [editDArea, setEditDArea] = useState("");
  const [editDPin, setEditDPin] = useState("");
  const [savingDriverEdit, setSavingDriverEdit] = useState(false);
  const [savingCustomer, setSavingCustomer] = useState(false);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);
  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(null);
  const [expandedDriverSales, setExpandedDriverSales] = useState<Record<string, boolean>>({});
  const [assigningCustomerId, setAssigningCustomerId] = useState<string | null>(null);

  const [sUpi, setSUpi] = useState("");
  const [sPrice, setSPrice] = useState("");
  const [sDeposit, setSDeposit] = useState("");
  const [sStock, setSStock] = useState("");
  const [savingSettings, setSavingSettings] = useState(false);
  const [uploadingQr, setUploadingQr] = useState(false);

  const [cName, setCName] = useState("");
  const [cPhone, setCPhone] = useState("");
  const [cAddress, setCAddress] = useState("");
  const [cLandmark, setCLandmark] = useState("");
  const [cBilling, setCBilling] = useState<BillingType>("daily");
  const [cQty, setCQty] = useState("1");
  const [cPhoto, setCPhoto] = useState("avatar:sky");
  const [cDriverId, setCDriverId] = useState<string | null>(null);

  const [qrCard, setQrCard] = useState<DeliveryCard | null>(null);

  const cacheKey = `owner_dash_${token.slice(-12)}`;

  const applyDash = useCallback((d: OwnerDashboardResponse) => {
    setDash(d);
    setDrivers((prev) =>
      prev.length > 0
        ? prev
        : d.driverStats
            .filter((ds) => ds.role === "driver")
            .map((ds) => ({
              id: ds.driverId,
              name: ds.driverName,
              phone: ds.phone,
              area: ds.area ?? null,
              dailyTarget: ds.dailyTarget,
              isActive: ds.isActive,
            }))
    );
    setSUpi(d.tenant.upiId);
    setSPrice(String(d.tenant.pricePerGallon));
    setSDeposit(String(d.tenant.jarDepositAmount));
    setSStock(String(d.tenant.vanStockDefault));
  }, []);

  const loadData = useCallback(
    async (opts?: { silent?: boolean }) => {
      try {
        const shouldFetchReport = !opts?.silent || section === "reports";
        const [d, dr, r] = await Promise.all([
          api.getOwnerDashboard(token, opts),
          opts?.silent ? Promise.resolve(null) : api.getOwnerDrivers(token, opts),
          shouldFetchReport ? api.getOwnerReport(token, period, opts) : Promise.resolve(null),
        ]);
        applyDash(d);
        if (dr) {
          setDrivers(dr.drivers);
        } else {
          setDrivers(
            d.driverStats
              .filter((ds) => ds.role === "driver")
              .map((ds) => ({
                id: ds.driverId,
                name: ds.driverName,
                phone: ds.phone,
                area: ds.area ?? null,
                dailyTarget: ds.dailyTarget,
                isActive: ds.isActive,
              }))
          );
        }
        if (r) setReport(r);
        writeScreenCache(cacheKey, d);
      } catch (err) {
        if (!opts?.silent) {
          Alert.alert("Error", err instanceof Error ? err.message : "Failed to load dashboard");
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token, period, section, cacheKey, applyDash]
  );

  useEffect(() => {
    let active = true;
    readScreenCache<OwnerDashboardResponse>(cacheKey).then((cached) => {
      if (active && cached) {
        applyDash(cached);
        setLoading(false);
      }
    });
    loadData();
    const timer = setInterval(() => loadData({ silent: true }), 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [cacheKey, period]);

  async function handleSaveDriver() {
    const name = dName.trim();
    const phone = normalizePhone(dPhone);
    const pin = dPin.trim();
    if (!name || !isValidPhone(phone) || !isValidPin(pin)) {
      Alert.alert("Missing fields", "Enter driver name, valid 10-15 digit phone, and 4-8 numeric PIN.");
      return;
    }
    const area = dArea.trim() || undefined;
    setCreatingDriver(true);
    try {
      await api.createDriver(token, { name, phone, pin, area });
      setDName("");
      setDPhone("");
      setDPin("");
      setDArea("");
      setShowAddDriver(false);
      await loadData();
      Alert.alert(
        "Delivery Boy Created",
        `${name} can now log in using:\nPhone: ${phone}\nPIN: ${pin}${area ? `\nArea: ${area}` : ""}`
      );
    } catch (err) {
      Alert.alert("Driver Error", err instanceof Error ? err.message : "Failed to add driver");
    } finally {
      setCreatingDriver(false);
    }
  }

  function startEditDriver(dr: { id: string; name: string; phone: string; area?: string | null }) {
    if (editingDriverId === dr.id) {
      setEditingDriverId(null);
      return;
    }
    setEditingDriverId(dr.id);
    setEditDName(dr.name);
    setEditDPhone(dr.phone);
    setEditDArea(dr.area ?? "");
    setEditDPin("");
  }

  async function handleSaveDriverEdit(driverId: string) {
    const name = editDName.trim();
    const phone = normalizePhone(editDPhone);
    const pin = editDPin.trim();
    if (!name || !isValidPhone(phone)) {
      Alert.alert("Invalid Details", "Enter driver name and valid 10-15 digit phone.");
      return;
    }
    if (pin && !isValidPin(pin)) {
      Alert.alert("Invalid PIN", "New PIN must be 4 to 8 numeric digits.");
      return;
    }
    setSavingDriverEdit(true);
    try {
      await api.updateDriver(token, driverId, {
        name,
        phone,
        area: editDArea.trim() || null,
        ...(pin ? { pin } : {}),
      });
      setEditingDriverId(null);
      setEditDPin("");
      await loadData();
      Alert.alert("Driver Updated", `${name}'s details have been saved.`);
    } catch (err) {
      Alert.alert("Update Error", err instanceof Error ? err.message : "Failed to update driver");
    } finally {
      setSavingDriverEdit(false);
    }
  }

  async function handleSaveSettings() {
    const upi = sUpi.trim();
    if (upi && !isValidUpi(upi)) {
      Alert.alert("Invalid UPI ID", "Enter a valid UPI ID (e.g. agency@upi).");
      return;
    }
    const pricePerGallon = parseIntInRange(sPrice, 5, 500);
    const jarDepositAmount = parseIntInRange(sDeposit, 0, 2000);
    const vanStockDefault = parseIntInRange(sStock, 5, 500);
    if (pricePerGallon === null || jarDepositAmount === null || vanStockDefault === null) {
      Alert.alert(
        "Invalid Numbers",
        "Price (₹5-500), Deposit (₹0-2000), and Van Stock (5-500) must be whole numbers."
      );
      return;
    }
    setSavingSettings(true);
    try {
      await api.updateOwnerSettings(token, {
        upiId: upi || undefined,
        pricePerGallon,
        jarDepositAmount,
        vanStockDefault,
      });
      await loadData();
      Alert.alert("Saved", "Agency settings updated.");
    } catch (err) {
      Alert.alert("Settings Error", err instanceof Error ? err.message : "Failed to save");
    } finally {
      setSavingSettings(false);
    }
  }

  async function pickEncodedImage(opts: {
    aspect: [number, number];
    width: number;
    compress: number;
    format: "jpeg" | "webp";
    permissionMsg: string;
  }): Promise<string | null> {
    const [ImagePicker, ImageManipulator] = await Promise.all([
      import("expo-image-picker"),
      import("expo-image-manipulator"),
    ]);
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert("Permission needed", opts.permissionMsg);
      return null;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: opts.aspect,
      quality: 0.8,
    });
    if (result.canceled || !result.assets[0]) return null;

    const manipulated = await ImageManipulator.manipulateAsync(
      result.assets[0].uri,
      [{ resize: { width: opts.width } }],
      {
        compress: opts.compress,
        format:
          opts.format === "webp"
            ? ImageManipulator.SaveFormat.WEBP
            : ImageManipulator.SaveFormat.JPEG,
        base64: true,
      }
    );
    if (!manipulated.base64) return null;
    return `data:image/${opts.format};base64,${manipulated.base64}`;
  }

  async function pickAgencyQr() {
    setUploadingQr(true);
    try {
      const dataUri = await pickEncodedImage({
        aspect: [1, 1],
        width: 520,
        compress: 0.72,
        format: "jpeg",
        permissionMsg: "Allow gallery access to upload your payment QR image.",
      });
      if (!dataUri) return;
      await api.updateOwnerSettings(token, { qrImageUrl: dataUri });
      await loadData();
      Alert.alert("QR Uploaded", "Your custom payment QR code is now shown to customers.");
    } catch (err) {
      Alert.alert("QR Upload Failed", err instanceof Error ? err.message : "Could not upload QR");
    } finally {
      setUploadingQr(false);
    }
  }

  async function clearAgencyQr() {
    setUploadingQr(true);
    try {
      await api.updateOwnerSettings(token, { qrImageUrl: null });
      await loadData();
      Alert.alert("QR Removed", "Reverted to auto-generated UPI QR code.");
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Could not remove QR");
    } finally {
      setUploadingQr(false);
    }
  }

  async function pickCustomerPhoto() {
    const dataUri = await pickEncodedImage({
      aspect: [4, 3],
      width: 420,
      compress: 0.55,
      format: "webp",
      permissionMsg: "Allow gallery access to attach a customer photo.",
    });
    if (dataUri) setCPhoto(dataUri);
  }

  async function handleSaveCustomer() {
    const name = cName.trim();
    const address = cAddress.trim();
    const rawPhone = cPhone.trim();
    if (!name || address.length < 2) {
      Alert.alert("Missing fields", "Enter customer name and address (at least 2 characters).");
      return;
    }
    if (!isValidPhone(rawPhone)) {
      Alert.alert("Invalid Phone", "Enter a valid 10 to 15 digit customer phone number.");
      return;
    }
    const defaultQty = parseIntInRange(cQty, 1, 20);
    if (defaultQty === null) {
      Alert.alert("Invalid Quantity", "Default gallons must be a whole number from 1 to 20.");
      return;
    }
    setSavingCustomer(true);
    try {
      await api.createCustomer(token, {
        name,
        phone: normalizePhone(rawPhone),
        address,
        landmark: cLandmark.trim(),
        photoUrl: cPhoto,
        billingType: cBilling,
        defaultQty,
        assignedDriverId: cDriverId,
      });
      setCName("");
      setCPhone("");
      setCAddress("");
      setCLandmark("");
      setCPhoto("avatar:sky");
      setCDriverId(null);
      setShowAddCustomer(false);
      await loadData();
      Alert.alert("Customer Added", "New customer stop added to route.");
    } catch (err) {
      Alert.alert("Customer Error", err instanceof Error ? err.message : "Failed to save customer");
    } finally {
      setSavingCustomer(false);
    }
  }

  async function handleShareCsv() {
    if (!report) return;
    const [{ File, Paths }, Sharing] = await Promise.all([
      import("expo-file-system"),
      import("expo-sharing"),
    ]);
    const lines = [
      "Period,StartDate,EndDate,RouteGallons,WalkInGallons,TotalCollected,QRCollected,EmptyReturned",
      `${report.period},${report.startDate},${report.endDate},${report.summary.routeGallons},${report.summary.walkInGallons},${report.summary.totalCollected},${report.summary.qrCollected},${report.summary.emptyReturned}`,
    ];
    const file = new File(Paths.cache, `aquaflow-${report.period}-report.csv`);
    await file.write(lines.join("\n"));
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(file.uri);
    } else {
      Alert.alert("CSV Saved", file.uri);
    }
  }

  async function handleConfirmPayment(params: {
    customerId: string;
    deliveryId?: string;
    mode: PaymentMode;
    amount: number;
  }) {
    await api.recordPayment(token, {
      ...params,
      clientTxId: `owner-pay-${Date.now()}`,
    });
    setQrCard(null);
    await loadData();
  }

  if (loading || !dash) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={COLORS.ocean} />
      </View>
    );
  }

  const filteredCards = dash.cards.filter((c) => {
    if (selectedDriverId && c.delivery.driverId !== selectedDriverId) return false;
    if (filter === "all") return true;
    if (filter === "walkin") return c.delivery.isWalkin;
    return c.delivery.status === filter;
  });

  const maxBucketGal = Math.max(10, ...(report?.buckets.map((b) => b.routeGallons + b.walkInGallons) ?? [10]));

  return (
    <View style={styles.container}>
      {/* Clean Segmented Section Tabs */}
      <View style={styles.segmentWrap}>
        {(
          [
            { id: "overview", label: "Overview" },
            { id: "drivers", label: `Drivers (${drivers.length})` },
            { id: "stops", label: `Stops (${dash.cards.length})` },
            { id: "reports", label: "Reports" },
          ] as const
        ).map((tab) => {
          const active = section === tab.id;
          return (
            <Pressable
              key={tab.id}
              onPress={() => setSection(tab.id)}
              style={[styles.segmentBtn, active && styles.segmentBtnActive]}
            >
              <Text style={[styles.segmentText, active && styles.segmentTextActive]} numberOfLines={1}>
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              loadData();
            }}
          />
        }
      >
        {/* ========================================================= */}
        {/* 1. OVERVIEW TAB                                           */}
        {/* ========================================================= */}
        {section === "overview" && (
          <>
            <View style={styles.kpiGrid}>
              <View style={[styles.kpiCard, { borderTopColor: COLORS.emerald }]}>
                <Text style={styles.kpiLabel}>💧 Delivered</Text>
                <Text style={[styles.kpiValue, { color: COLORS.emerald }]}>{dash.kpis.gallonsDelivered}</Text>
                <Text style={styles.kpiSub}>{dash.kpis.emptyJarsBack} empty back</Text>
              </View>
              <View style={[styles.kpiCard, { borderTopColor: COLORS.royalBlue }]}>
                <Text style={styles.kpiLabel}>📲 Collection</Text>
                <Text style={[styles.kpiValue, { color: COLORS.royalBlue }]}>₹{dash.kpis.totalCollected}</Text>
                <Text style={styles.kpiSub}>₹{dash.kpis.qrCollected} via QR</Text>
              </View>
              <View style={[styles.kpiCard, { borderTopColor: COLORS.ocean }]}>
                <Text style={styles.kpiLabel}>🕒 Pending</Text>
                <Text style={styles.kpiValue}>{dash.kpis.pendingStops}</Text>
                <Text style={styles.kpiSub}>{dash.kpis.plannedGallons} gal left</Text>
              </View>
              <View style={[styles.kpiCard, { borderTopColor: COLORS.crimson }]}>
                <Text style={styles.kpiLabel}>✕ Skipped</Text>
                <Text style={[styles.kpiValue, { color: COLORS.crimson }]}>{dash.kpis.skippedStops}</Text>
                <Text style={styles.kpiSub}>Not delivered</Text>
              </View>
            </View>

            {/* Quick Shortcuts */}
            <View style={styles.quickActions}>
              <Pressable
                onPress={() => {
                  setSection("stops");
                  setShowAddCustomer(true);
                }}
                style={[styles.quickBtn, { backgroundColor: COLORS.ocean }]}
              >
                <Text style={styles.quickBtnPrimaryText}>+ Customer</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  setSection("drivers");
                  setShowAddDriver(true);
                }}
                style={styles.quickBtnOutline}
              >
                <Text style={styles.quickBtnOutlineText}>👷 + Delivery Boy</Text>
              </Pressable>
              <Pressable onPress={() => setSection("reports")} style={styles.quickBtnIcon}>
                <Text style={styles.quickBtnOutlineText}>⚙️</Text>
              </Pressable>
            </View>

            {/* Compact Today by Driver Summary */}
            <View style={styles.card}>
              <View style={styles.sectionHeaderRow}>
                <Text style={styles.sectionTitle}>Today by Driver</Text>
                <Pressable onPress={() => setSection("drivers")}>
                  <Text style={styles.linkText}>Details →</Text>
                </Pressable>
              </View>
              {dash.driverStats.length === 0 ? (
                <Text style={styles.emptyNote}>No drivers added yet.</Text>
              ) : (
                dash.driverStats.map((ds, idx) => (
                  <Pressable
                    key={ds.driverId}
                    onPress={() => {
                      setSelectedDriverId(ds.driverId);
                      setSection("stops");
                    }}
                    style={[styles.overviewDriverRow, idx > 0 && styles.rowDivider]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.driverName} numberOfLines={1}>
                        {ds.driverName}
                      </Text>
                      <Text style={styles.driverMeta} numberOfLines={1}>
                        📍 {ds.role === "owner" ? "Owner" : ds.area || "All Areas"} ·{" "}
                        {ds.routeStopsDone}/{ds.routeStopsTotal} stops
                      </Text>
                    </View>
                    <View style={{ alignItems: "flex-end" }}>
                      <Text style={styles.driverAmount}>₹{ds.totalCollected}</Text>
                      <Text style={styles.driverGal}>{ds.totalGallons} gal</Text>
                    </View>
                  </Pressable>
                ))
              )}
            </View>
          </>
        )}

        {/* ========================================================= */}
        {/* 2. DRIVERS TAB (Manage Delivery Boys + Who Sold What)     */}
        {/* ========================================================= */}
        {section === "drivers" && (
          <>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>Delivery Boys & Sales</Text>
              <Pressable
                onPress={() => setShowAddDriver((v) => !v)}
                style={[styles.smallPrimaryBtn, showAddDriver && { backgroundColor: COLORS.navy }]}
              >
                <Text style={styles.smallPrimaryText}>
                  {showAddDriver ? "✕ Close" : "+ Add Delivery Boy"}
                </Text>
              </Pressable>
            </View>

            {showAddDriver && (
              <View style={styles.formCard}>
                <Text style={styles.formTitle}>New Delivery Boy Login</Text>
                <Text style={styles.helperText}>They sign in using their Phone + PIN.</Text>
                <View style={styles.rowGap}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.fieldLabel}>Full Name</Text>
                    <TextInput
                      value={dName}
                      onChangeText={setDName}
                      placeholder="e.g. Raju Kumar"
                      style={styles.input}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.fieldLabel}>Area / Route</Text>
                    <TextInput
                      value={dArea}
                      onChangeText={setDArea}
                      placeholder="e.g. Gandhi Nagar"
                      style={styles.input}
                    />
                  </View>
                </View>
                <View style={styles.rowGap}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.fieldLabel}>Phone Number</Text>
                    <TextInput
                      value={dPhone}
                      onChangeText={setDPhone}
                      placeholder="e.g. 9876543210"
                      keyboardType="phone-pad"
                      style={styles.input}
                    />
                  </View>
                  <View style={{ width: 96 }}>
                    <Text style={styles.fieldLabel}>Login PIN</Text>
                    <TextInput
                      value={dPin}
                      onChangeText={setDPin}
                      placeholder="4-8 digit PIN"
                      keyboardType="number-pad"
                      maxLength={8}
                      style={[styles.input, { textAlign: "center" }]}
                    />
                  </View>
                </View>
                <Pressable
                  disabled={creatingDriver}
                  onPress={handleSaveDriver}
                  style={[styles.saveBtn, creatingDriver && { opacity: 0.7 }]}
                >
                  {creatingDriver ? (
                    <View style={styles.btnLoaderRow}>
                      <ActivityIndicator size="small" color={COLORS.white} />
                      <Text style={styles.saveBtnText}>Creating...</Text>
                    </View>
                  ) : (
                    <Text style={styles.saveBtnText}>+ Create Delivery Boy</Text>
                  )}
                </Pressable>
              </View>
            )}

            {dash.driverStats.map((ds) => {
              const stopsPct =
                ds.routeStopsTotal > 0 ? Math.round((ds.routeStopsDone / ds.routeStopsTotal) * 100) : 0;
              const barWidth = Math.min(100, Math.max(0, stopsPct));
              const isExpanded = Boolean(expandedDriverSales[ds.driverId]);
              const driverAccount = drivers.find((d) => d.id === ds.driverId);

              return (
                <View key={ds.driverId} style={styles.driverStatCard}>
                  <View style={styles.driverStatTop}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.driverStatName} numberOfLines={1}>
                        {ds.driverName}
                      </Text>
                      <Text style={styles.driverStatSub}>
                        📍 {ds.role === "owner" ? "Owner" : ds.area || "All Areas"} · 📞 {ds.phone}
                      </Text>
                    </View>
                    {driverAccount && (
                      <Pressable
                        disabled={busyActionId === `drv-${driverAccount.id}`}
                        onPress={async () => {
                          setBusyActionId(`drv-${driverAccount.id}`);
                          try {
                            await api.toggleDriverActive(token, driverAccount.id, !driverAccount.isActive);
                            await loadData();
                          } catch (err) {
                            Alert.alert("Update Error", err instanceof Error ? err.message : "Failed");
                          } finally {
                            setBusyActionId(null);
                          }
                        }}
                        style={[
                          styles.statusChip,
                          {
                            backgroundColor: driverAccount.isActive
                              ? COLORS.emeraldSoft
                              : COLORS.crimsonSoft,
                          },
                          busyActionId === `drv-${driverAccount.id}` && { opacity: 0.6 },
                        ]}
                      >
                        {busyActionId === `drv-${driverAccount.id}` ? (
                          <ActivityIndicator
                            size="small"
                            color={driverAccount.isActive ? COLORS.emerald : COLORS.crimson}
                          />
                        ) : (
                          <Text
                            style={[
                              styles.statusChipText,
                              { color: driverAccount.isActive ? COLORS.emerald : COLORS.crimson },
                            ]}
                          >
                            {driverAccount.isActive ? "ACTIVE" : "OFF"}
                          </Text>
                        )}
                      </Pressable>
                    )}
                    <View style={styles.driverTotalBadge}>
                      <Text style={styles.driverTotalText}>₹{ds.totalCollected}</Text>
                    </View>
                  </View>

                  <View style={styles.progressTrack}>
                    <View
                      style={[
                        styles.progressFill,
                        {
                          width: `${barWidth}%`,
                          backgroundColor:
                            ds.routeStopsTotal > 0 && ds.routeStopsDone >= ds.routeStopsTotal
                              ? COLORS.emerald
                              : COLORS.ocean,
                        },
                      ]}
                    />
                  </View>

                  <View style={styles.driverMetricsRow}>
                    <Text style={styles.driverMetric}>
                      Stops: {ds.routeStopsDone}/{ds.routeStopsTotal}
                    </Text>
                    <Text style={styles.driverMetric}>
                      Route: {ds.routeGallons}/{ds.routePlannedGallons}g
                    </Text>
                    <Text style={styles.driverMetric}>Walk-In: {ds.walkInGallons}g</Text>
                    <Text style={styles.driverMetric}>Empty: {ds.emptyJarsBack}</Text>
                    <Text style={styles.driverMetric}>Cash: ₹{ds.cashCollected}</Text>
                    <Text style={styles.driverMetric}>QR: ₹{ds.qrCollected}</Text>
                  </View>

                  <View style={styles.driverCardFooter}>
                    <Pressable
                      onPress={() =>
                        setExpandedDriverSales((prev) => ({
                          ...prev,
                          [ds.driverId]: !prev[ds.driverId],
                        }))
                      }
                      style={styles.outlineMiniBtn}
                    >
                      <Text style={styles.outlineMiniText}>
                        {isExpanded
                          ? `▲ Hide Sold (${ds.salesItems.length})`
                          : `▼ Who Sold (${ds.salesItems.length})`}
                      </Text>
                    </Pressable>
                    <View style={{ flexDirection: "row", gap: 6 }}>
                      {driverAccount && (
                        <Pressable
                          onPress={() => startEditDriver(driverAccount)}
                          style={styles.outlineMiniBtn}
                        >
                          <Text style={styles.outlineMiniText}>
                            {editingDriverId === driverAccount.id ? "Cancel" : "✏️ Edit"}
                          </Text>
                        </Pressable>
                      )}
                      <Pressable
                        onPress={() => {
                          setSelectedDriverId(ds.driverId);
                          setSection("stops");
                        }}
                        style={styles.softMiniBtn}
                      >
                        <Text style={styles.softMiniText}>Stops →</Text>
                      </Pressable>
                    </View>
                  </View>

                  {driverAccount && editingDriverId === driverAccount.id && (
                    <View style={styles.inlineEditBox}>
                      <Text style={styles.formTitle}>Edit Driver Details</Text>
                      <View style={styles.rowGap}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.fieldLabel}>Full Name</Text>
                          <TextInput value={editDName} onChangeText={setEditDName} style={styles.input} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.fieldLabel}>Area / Route</Text>
                          <TextInput
                            value={editDArea}
                            onChangeText={setEditDArea}
                            placeholder="All Areas"
                            style={styles.input}
                          />
                        </View>
                      </View>
                      <View style={styles.rowGap}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.fieldLabel}>Phone Number</Text>
                          <TextInput
                            value={editDPhone}
                            onChangeText={setEditDPhone}
                            keyboardType="phone-pad"
                            style={styles.input}
                          />
                        </View>
                        <View style={{ width: 110 }}>
                          <Text style={styles.fieldLabel}>New PIN (opt.)</Text>
                          <TextInput
                            value={editDPin}
                            onChangeText={setEditDPin}
                            placeholder="••••"
                            keyboardType="number-pad"
                            secureTextEntry
                            maxLength={8}
                            style={[styles.input, { textAlign: "center" }]}
                          />
                        </View>
                      </View>
                      <Pressable
                        disabled={savingDriverEdit}
                        onPress={() => handleSaveDriverEdit(driverAccount.id)}
                        style={[styles.saveBtn, savingDriverEdit && { opacity: 0.7 }]}
                      >
                        {savingDriverEdit ? (
                          <View style={styles.btnLoaderRow}>
                            <ActivityIndicator size="small" color={COLORS.white} />
                            <Text style={styles.saveBtnText}>Saving...</Text>
                          </View>
                        ) : (
                          <Text style={styles.saveBtnText}>✓ Save Driver</Text>
                        )}
                      </Pressable>
                    </View>
                  )}

                  {isExpanded && (
                    <View style={styles.salesList}>
                      {ds.salesItems.length === 0 ? (
                        <Text style={styles.noSalesText}>No deliveries recorded yet today.</Text>
                      ) : (
                        ds.salesItems.map((s) => (
                          <View key={s.deliveryId} style={styles.salesItemRow}>
                            <Text style={styles.salesLine} numberOfLines={1}>
                              • {s.customerName}
                            </Text>
                            <Text style={styles.salesAmt}>
                              {s.qty} gal
                              {s.amount > 0
                                ? ` · ₹${s.amount}${s.paymentMode?.endsWith("_qr") ? " 📲" : s.paymentMode ? " 💵" : ""}`
                                : ""}
                            </Text>
                          </View>
                        ))
                      )}
                    </View>
                  )}
                </View>
              );
            })}
          </>
        )}

        {/* ========================================================= */}
        {/* 3. STOPS TAB (Customers, Assignment, Filters, Actions)    */}
        {/* ========================================================= */}
        {section === "stops" && (
          <>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>Today's Stops ({filteredCards.length})</Text>
              <Pressable
                onPress={() => setShowAddCustomer((s) => !s)}
                style={[styles.smallPrimaryBtn, showAddCustomer && { backgroundColor: COLORS.navy }]}
              >
                <Text style={styles.smallPrimaryText}>
                  {showAddCustomer ? "✕ Close" : "+ Add Customer"}
                </Text>
              </Pressable>
            </View>

            {showAddCustomer && (
              <View style={styles.formCard}>
                <View style={styles.photoPickerRow}>
                  <CustomerAvatar photoUrl={cPhoto} size={48} height={48} borderRadius={12} />
                  <Pressable onPress={pickCustomerPhoto} style={styles.uploadBtn}>
                    <Text style={styles.uploadBtnText}>📷 Pick Customer Photo</Text>
                  </Pressable>
                </View>
                <TextInput value={cName} onChangeText={setCName} placeholder="Customer name" style={styles.input} />
                <TextInput
                  value={cPhone}
                  onChangeText={setCPhone}
                  placeholder="Phone"
                  keyboardType="phone-pad"
                  style={styles.input}
                />
                <TextInput
                  value={cAddress}
                  onChangeText={setCAddress}
                  placeholder="Full street / house address"
                  style={styles.input}
                />
                <TextInput
                  value={cLandmark}
                  onChangeText={setCLandmark}
                  placeholder="Landmark / Floor"
                  style={styles.input}
                />
                <View style={styles.rowGap}>
                  <Pressable
                    onPress={() => setCBilling("daily")}
                    style={[styles.planBtn, cBilling === "daily" && styles.planActive]}
                  >
                    <Text style={[styles.planText, cBilling === "daily" && { color: COLORS.white }]}>
                      💵 Daily
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setCBilling("monthly")}
                    style={[styles.planBtn, cBilling === "monthly" && styles.planActive]}
                  >
                    <Text style={[styles.planText, cBilling === "monthly" && { color: COLORS.white }]}>
                      📅 Monthly
                    </Text>
                  </Pressable>
                  <TextInput
                    value={cQty}
                    onChangeText={setCQty}
                    keyboardType="number-pad"
                    style={[styles.input, { width: 56, textAlign: "center" }]}
                  />
                </View>
                {drivers.length > 0 && (
                  <View style={{ gap: 4 }}>
                    <Text style={styles.fieldLabel}>Assign to Delivery Boy</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                      <Pressable
                        onPress={() => setCDriverId(null)}
                        style={[styles.assignChip, cDriverId === null && styles.assignChipActive]}
                      >
                        <Text style={[styles.assignChipText, cDriverId === null && { color: COLORS.white }]}>
                          Shared (Any)
                        </Text>
                      </Pressable>
                      {drivers.map((dr) => (
                        <Pressable
                          key={dr.id}
                          onPress={() => setCDriverId(dr.id)}
                          style={[styles.assignChip, cDriverId === dr.id && styles.assignChipActive]}
                        >
                          <Text style={[styles.assignChipText, cDriverId === dr.id && { color: COLORS.white }]}>
                            👷 {dr.name}
                          </Text>
                        </Pressable>
                      ))}
                    </ScrollView>
                  </View>
                )}
                <Pressable
                  disabled={savingCustomer}
                  onPress={handleSaveCustomer}
                  style={[styles.saveBtn, savingCustomer && { opacity: 0.7 }]}
                >
                  {savingCustomer ? (
                    <View style={styles.btnLoaderRow}>
                      <ActivityIndicator size="small" color={COLORS.white} />
                      <Text style={styles.saveBtnText}>Saving Customer...</Text>
                    </View>
                  ) : (
                    <Text style={styles.saveBtnText}>✓ Save Customer</Text>
                  )}
                </Pressable>
              </View>
            )}

            {/* Status Filters */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
              {(["all", "pending", "delivered", "skipped", "walkin"] as const).map((f) => (
                <Pressable
                  key={f}
                  onPress={() => setFilter(f)}
                  style={[styles.filterPill, filter === f && styles.filterActive]}
                >
                  <Text style={[styles.filterText, filter === f && { color: COLORS.white }]}>
                    {f === "walkin" ? "🚶 Walk-In" : f.toUpperCase()}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>

            {/* Driver Filters */}
            {drivers.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
                <Pressable
                  onPress={() => setSelectedDriverId(null)}
                  style={[styles.assignChip, selectedDriverId === null && styles.assignChipActive]}
                >
                  <Text style={[styles.assignChipText, selectedDriverId === null && { color: COLORS.white }]}>
                    All Drivers
                  </Text>
                </Pressable>
                {drivers.map((dr) => (
                  <Pressable
                    key={dr.id}
                    onPress={() => setSelectedDriverId((cur) => (cur === dr.id ? null : dr.id))}
                    style={[styles.assignChip, selectedDriverId === dr.id && styles.assignChipActive]}
                  >
                    <Text style={[styles.assignChipText, selectedDriverId === dr.id && { color: COLORS.white }]}>
                      👷 {dr.name}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            )}

            {/* Stops List */}
            {filteredCards.length === 0 ? (
              <View style={styles.card}>
                <Text style={styles.emptyNote}>No stops match the selected filters.</Text>
              </View>
            ) : (
              filteredCards.map((item) => {
                const cust = item.customer;
                const isWalkin = item.delivery.isWalkin;
                const assignedDriver = cust?.assignedDriverId
                  ? drivers.find((d) => d.id === cust.assignedDriverId)
                  : null;
                const driverLabel = item.driverName || assignedDriver?.name || "Shared";
                const isAssigning = cust && assigningCustomerId === cust.id;
                return (
                  <View key={item.delivery.id} style={styles.custCard}>
                    <View style={styles.custTop}>
                      <CustomerAvatar
                        photoUrl={cust?.photoUrl ?? "shop:amber"}
                        size={44}
                        height={44}
                        borderRadius={12}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.custName} numberOfLines={1}>
                          {isWalkin ? "Walk-In Buyer" : cust?.name ?? "Customer"}
                        </Text>
                        <Text style={styles.custAddr} numberOfLines={1}>
                          📍 {isWalkin ? item.delivery.walkinSpot : cust?.address}
                        </Text>
                        <Text style={styles.custDriverTag} numberOfLines={1}>
                          👷 {driverLabel}
                          {cust && !cust.assignedDriverId ? " (Unassigned)" : ""}
                        </Text>
                      </View>
                      <Text
                        style={[
                          styles.statusTag,
                          item.delivery.status === "delivered"
                            ? { color: COLORS.emerald, backgroundColor: COLORS.emeraldSoft }
                            : item.delivery.status === "skipped"
                              ? { color: COLORS.crimson, backgroundColor: COLORS.crimsonSoft }
                              : { color: COLORS.ocean, backgroundColor: COLORS.aquaSoft },
                        ]}
                      >
                        {item.delivery.status.toUpperCase()}
                      </Text>
                    </View>

                    <View style={styles.custBottom}>
                      <Text style={styles.galLabel}>💧 {item.delivery.deliveredQty} gal</Text>
                      <View style={styles.custActions}>
                        {!isWalkin && cust && drivers.length > 0 && (
                          <Pressable
                            onPress={() =>
                              setAssigningCustomerId((cur) => (cur === cust.id ? null : cust.id))
                            }
                            style={styles.assignBtn}
                          >
                            <Text style={styles.assignBtnText}>👷 Assign</Text>
                          </Pressable>
                        )}
                        {!isWalkin && cust && (
                          <Pressable onPress={() => setQrCard(item)} style={styles.qrMiniBtn}>
                            <Text style={styles.qrMiniText}>💵 / 📲 Pay</Text>
                          </Pressable>
                        )}
                        {!isWalkin && item.delivery.status !== "pending" && (
                          <Pressable
                            disabled={busyActionId === `requeue-${item.delivery.id}`}
                            onPress={async () => {
                              setBusyActionId(`requeue-${item.delivery.id}`);
                              try {
                                await api.rollbackDelivery(token, item.delivery.id);
                                await loadData();
                              } catch (err) {
                                Alert.alert("Error", err instanceof Error ? err.message : "Failed");
                              } finally {
                                setBusyActionId(null);
                              }
                            }}
                            style={[styles.requeueBtn, busyActionId === `requeue-${item.delivery.id}` && { opacity: 0.65 }]}
                          >
                            {busyActionId === `requeue-${item.delivery.id}` ? (
                              <ActivityIndicator size="small" color={COLORS.white} />
                            ) : (
                              <Text style={styles.requeueText}>↺ Re-queue</Text>
                            )}
                          </Pressable>
                        )}
                      </View>
                    </View>

                    {isAssigning && cust && (
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={{ gap: 6, paddingTop: 4 }}
                      >
                        <Pressable
                          disabled={busyActionId === `assign-${cust.id}`}
                          onPress={async () => {
                            setBusyActionId(`assign-${cust.id}`);
                            try {
                              await api.updateCustomer(token, cust.id, { assignedDriverId: null });
                              setAssigningCustomerId(null);
                              await loadData();
                            } catch (err) {
                              Alert.alert("Assign Error", err instanceof Error ? err.message : "Failed");
                            } finally {
                              setBusyActionId(null);
                            }
                          }}
                          style={[
                            styles.assignChip,
                            !cust.assignedDriverId && styles.assignChipActive,
                            busyActionId === `assign-${cust.id}` && { opacity: 0.6 },
                          ]}
                        >
                          <Text style={[styles.assignChipText, !cust.assignedDriverId && { color: COLORS.white }]}>
                            Shared (Any)
                          </Text>
                        </Pressable>
                        {drivers.map((dr) => (
                          <Pressable
                            key={dr.id}
                            disabled={busyActionId === `assign-${cust.id}`}
                            onPress={async () => {
                              setBusyActionId(`assign-${cust.id}`);
                              try {
                                await api.updateCustomer(token, cust.id, { assignedDriverId: dr.id });
                                setAssigningCustomerId(null);
                                await loadData();
                              } catch (err) {
                                Alert.alert("Assign Error", err instanceof Error ? err.message : "Failed");
                              } finally {
                                setBusyActionId(null);
                              }
                            }}
                            style={[
                              styles.assignChip,
                              cust.assignedDriverId === dr.id && styles.assignChipActive,
                              busyActionId === `assign-${cust.id}` && { opacity: 0.6 },
                            ]}
                          >
                            <Text
                              style={[
                                styles.assignChipText,
                                cust.assignedDriverId === dr.id && { color: COLORS.white },
                              ]}
                            >
                              👷 {dr.name}
                            </Text>
                          </Pressable>
                        ))}
                      </ScrollView>
                    )}
                  </View>
                );
              })
            )}
          </>
        )}

        {/* ========================================================= */}
        {/* 4. REPORTS & AGENCY SETTINGS TAB                          */}
        {/* ========================================================= */}
        {section === "reports" && (
          <>
            {report && (
              <View style={styles.reportCard}>
                <View style={styles.reportHeader}>
                  <Text style={styles.sectionTitle}>📊 Sales Report</Text>
                  <View style={styles.periodRow}>
                    {(["daily", "weekly", "monthly"] as const).map((p) => (
                      <Pressable
                        key={p}
                        onPress={() => setPeriod(p)}
                        style={[styles.periodBtn, period === p && styles.periodActive]}
                      >
                        <Text style={[styles.periodText, period === p && { color: COLORS.white }]}>
                          {p === "daily" ? "Day" : p === "weekly" ? "Week" : "Month"}
                        </Text>
                      </Pressable>
                    ))}
                    <Pressable onPress={handleShareCsv} style={styles.csvBtn}>
                      <Text style={styles.csvBtnText}>⬇ CSV</Text>
                    </Pressable>
                  </View>
                </View>

                <View style={styles.reportStats}>
                  <Text style={styles.reportStatText}>Route: {report.summary.routeGallons} gal</Text>
                  <Text style={styles.reportStatText}>Walk-In: {report.summary.walkInGallons} gal</Text>
                  <Text style={styles.reportStatText}>Bills Due: ₹{report.summary.monthlyBillsDue}</Text>
                </View>

                <View style={styles.chartRow}>
                  {report.buckets.slice(-7).map((b) => {
                    const total = b.routeGallons + b.walkInGallons;
                    const pct = Math.max(10, Math.round((total / maxBucketGal) * 100));
                    return (
                      <View key={b.date} style={styles.barCol}>
                        <Text style={styles.barVal}>{total}</Text>
                        <View style={[styles.barFill, { height: `${pct}%` }]} />
                        <Text style={styles.barDay}>{b.date.slice(8)}</Text>
                      </View>
                    );
                  })}
                </View>
              </View>
            )}

            {report?.driverBreakdown && report.driverBreakdown.length > 0 && (
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>Driver Sales ({period.toUpperCase()})</Text>
                {report.driverBreakdown.map((db, idx) => (
                  <View key={db.driverId} style={[styles.overviewDriverRow, idx > 0 && styles.rowDivider]}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.driverName}>{db.driverName}</Text>
                      <Text style={styles.driverMeta}>
                        Route: {db.routeGallons}g · Walk-In: {db.walkInGallons}g · Empty: {db.emptyReturned}
                      </Text>
                    </View>
                    <View style={{ alignItems: "flex-end" }}>
                      <Text style={styles.driverAmount}>₹{db.totalCollected}</Text>
                      <Text style={styles.driverGal}>{db.totalGallons} gal</Text>
                    </View>
                  </View>
                ))}
              </View>
            )}

            {/* Agency Settings Card */}
            <View style={styles.formCard}>
              <Text style={styles.sectionTitle}>⚙️ Agency Settings</Text>
              <View>
                <Text style={styles.fieldLabel}>Agency UPI ID</Text>
                <TextInput
                  value={sUpi}
                  onChangeText={setSUpi}
                  placeholder="e.g. water@upi"
                  style={styles.input}
                />
              </View>
              <View style={styles.rowGap}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Price / Gal (₹)</Text>
                  <TextInput value={sPrice} onChangeText={setSPrice} keyboardType="number-pad" style={styles.input} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Jar Deposit (₹)</Text>
                  <TextInput value={sDeposit} onChangeText={setSDeposit} keyboardType="number-pad" style={styles.input} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Van Stock</Text>
                  <TextInput value={sStock} onChangeText={setSStock} keyboardType="number-pad" style={styles.input} />
                </View>
              </View>
              <View style={styles.qrUploadBox}>
                <Text style={styles.fieldLabel}>Payment QR Code Image (PhonePe / GPay / UPI)</Text>
                <View style={styles.qrUploadRow}>
                  {dash.tenant.qrImageUrl ? (
                    <Image
                      source={{ uri: dash.tenant.qrImageUrl }}
                      style={styles.qrThumb}
                      resizeMode="contain"
                    />
                  ) : (
                    <View style={styles.qrThumbEmpty}>
                      <Text style={{ fontSize: 18 }}>📲</Text>
                    </View>
                  )}
                  <View style={{ flex: 1, gap: 6 }}>
                    <Text style={styles.helperText}>
                      {dash.tenant.qrImageUrl
                        ? "Custom QR image is active for drivers & walk-ins."
                        : "Using auto-generated UPI QR. Upload your own image anytime."}
                    </Text>
                    <View style={styles.rowGap}>
                      <Pressable
                        disabled={uploadingQr}
                        onPress={pickAgencyQr}
                        style={[styles.uploadBtn, uploadingQr && { opacity: 0.65 }]}
                      >
                        {uploadingQr ? (
                          <ActivityIndicator size="small" color={COLORS.ocean} />
                        ) : (
                          <Text style={styles.uploadBtnText}>
                            {dash.tenant.qrImageUrl ? "📷 Change QR" : "📷 Upload QR"}
                          </Text>
                        )}
                      </Pressable>
                      {dash.tenant.qrImageUrl && (
                        <Pressable
                          disabled={uploadingQr}
                          onPress={clearAgencyQr}
                          style={styles.clearQrBtn}
                        >
                          <Text style={styles.clearQrText}>✕ Remove</Text>
                        </Pressable>
                      )}
                    </View>
                  </View>
                </View>
              </View>

              <Pressable
                disabled={savingSettings}
                onPress={handleSaveSettings}
                style={[styles.saveBtn, savingSettings && { opacity: 0.7 }]}
              >
                {savingSettings ? (
                  <View style={styles.btnLoaderRow}>
                    <ActivityIndicator size="small" color={COLORS.white} />
                    <Text style={styles.saveBtnText}>Saving...</Text>
                  </View>
                ) : (
                  <Text style={styles.saveBtnText}>✓ Save Settings</Text>
                )}
              </Pressable>
            </View>
          </>
        )}
      </ScrollView>

      {Boolean(qrCard) && (
        <Suspense fallback={null}>
          <PaymentQrModal
            visible={Boolean(qrCard)}
            tenant={dash.tenant}
            customer={qrCard?.customer ?? null}
            delivery={qrCard?.delivery ?? null}
            paidToday={Boolean(qrCard?.paidToday)}
            onClose={() => setQrCard(null)}
            onConfirmPaid={handleConfirmPayment}
          />
        </Suspense>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  scroll: { flex: 1 },
  content: { padding: 14, gap: 12, paddingBottom: 28 },
  centered: { flex: 1, justifyContent: "center", alignItems: "center" },
  segmentWrap: {
    flexDirection: "row",
    backgroundColor: COLORS.card,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 6,
    borderBottomWidth: 1,
    borderColor: COLORS.border,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 7,
    paddingHorizontal: 6,
    borderRadius: 10,
    backgroundColor: COLORS.bg,
    alignItems: "center",
  },
  segmentBtnActive: { backgroundColor: COLORS.ocean },
  segmentText: { fontSize: 12, fontWeight: "800", color: COLORS.muted },
  segmentTextActive: { color: COLORS.white },
  kpiGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  kpiCard: {
    width: "48.5%",
    backgroundColor: COLORS.card,
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderTopWidth: 4,
    gap: 2,
  },
  kpiLabel: { fontSize: 12, color: COLORS.muted, fontWeight: "700" },
  kpiValue: { fontSize: 22, fontWeight: "900", color: COLORS.text },
  kpiSub: { fontSize: 11, color: COLORS.muted },
  quickActions: { flexDirection: "row", gap: 8, alignItems: "center" },
  quickBtn: { flex: 1, paddingVertical: 10, borderRadius: 12, alignItems: "center" },
  quickBtnPrimaryText: { color: COLORS.white, fontSize: 12, fontWeight: "800" },
  quickBtnOutline: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 10,
    borderRadius: 12,
    alignItems: "center",
  },
  quickBtnOutlineText: { color: COLORS.text, fontSize: 12, fontWeight: "800" },
  quickBtnIcon: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    alignItems: "center",
  },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 8,
  },
  sectionHeaderRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  sectionTitle: { fontSize: 14, fontWeight: "900", color: COLORS.text },
  linkText: { fontSize: 12, fontWeight: "800", color: COLORS.ocean },
  emptyNote: { fontSize: 12, color: COLORS.muted, paddingVertical: 8, textAlign: "center" },
  overviewDriverRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 8,
    gap: 8,
  },
  rowDivider: { borderTopWidth: 1, borderColor: COLORS.bg },
  driverName: { fontSize: 13, fontWeight: "800", color: COLORS.text },
  driverMeta: { fontSize: 11, color: COLORS.muted, marginTop: 2 },
  driverAmount: { fontSize: 13, fontWeight: "900", color: COLORS.emerald },
  driverGal: { fontSize: 11, fontWeight: "700", color: COLORS.ocean },
  smallPrimaryBtn: {
    backgroundColor: COLORS.ocean,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  smallPrimaryText: { color: COLORS.white, fontSize: 12, fontWeight: "800" },
  formCard: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    padding: 12,
    gap: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  formTitle: { fontSize: 14, fontWeight: "900", color: COLORS.text },
  helperText: { fontSize: 12, color: COLORS.muted, fontWeight: "600" },
  fieldLabel: { fontSize: 11, fontWeight: "700", color: COLORS.muted, marginBottom: 4 },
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
  rowGap: { flexDirection: "row", gap: 8, alignItems: "center" },
  saveBtn: { backgroundColor: COLORS.emerald, paddingVertical: 11, borderRadius: 12, alignItems: "center" },
  saveBtnText: { color: COLORS.white, fontSize: 13, fontWeight: "800" },
  btnLoaderRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  driverStatCard: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 8,
  },
  driverStatTop: { flexDirection: "row", alignItems: "center", gap: 8 },
  driverStatName: { fontSize: 14, fontWeight: "900", color: COLORS.text },
  driverStatSub: { fontSize: 12, fontWeight: "600", color: COLORS.muted, marginTop: 1 },
  statusChip: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 99 },
  statusChipText: { fontSize: 10, fontWeight: "800" },
  driverTotalBadge: {
    backgroundColor: COLORS.emeraldSoft,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
  },
  driverTotalText: { fontSize: 13, fontWeight: "900", color: COLORS.emerald },
  progressTrack: { height: 6, backgroundColor: COLORS.bg, borderRadius: 99, overflow: "hidden" },
  progressFill: { height: "100%", borderRadius: 99 },
  driverMetricsRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  driverMetric: { fontSize: 11, fontWeight: "700", color: COLORS.muted },
  driverCardFooter: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  outlineMiniBtn: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  outlineMiniText: { fontSize: 11, fontWeight: "800", color: COLORS.text },
  softMiniBtn: {
    backgroundColor: COLORS.aquaSoft,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  softMiniText: { fontSize: 11, fontWeight: "800", color: COLORS.ocean },
  salesList: {
    backgroundColor: COLORS.bg,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 4,
  },
  inlineEditBox: {
    backgroundColor: COLORS.bg,
    borderRadius: 12,
    padding: 10,
    gap: 8,
    borderWidth: 1,
    borderColor: COLORS.ocean,
  },
  salesItemRow: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  salesLine: { flex: 1, fontSize: 12, fontWeight: "700", color: COLORS.text },
  salesAmt: { fontSize: 12, fontWeight: "800", color: COLORS.ocean },
  noSalesText: { fontSize: 11, color: COLORS.muted, fontStyle: "italic" },
  photoPickerRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  uploadBtn: { backgroundColor: COLORS.aquaSoft, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
  uploadBtnText: { color: COLORS.ocean, fontSize: 12, fontWeight: "800" },
  qrUploadBox: {
    backgroundColor: COLORS.bg,
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  qrUploadRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  qrThumb: {
    width: 64,
    height: 64,
    borderRadius: 10,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  qrThumbEmpty: {
    width: 64,
    height: 64,
    borderRadius: 10,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: COLORS.border,
    alignItems: "center",
    justifyContent: "center",
  },
  clearQrBtn: {
    backgroundColor: COLORS.crimsonSoft,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
  },
  clearQrText: { color: COLORS.crimson, fontSize: 12, fontWeight: "800" },
  planBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: "center",
  },
  planActive: { backgroundColor: COLORS.ocean, borderColor: COLORS.ocean },
  planText: { fontSize: 12, fontWeight: "800", color: COLORS.text },
  assignChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 99,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  assignChipActive: { backgroundColor: COLORS.ocean, borderColor: COLORS.ocean },
  assignChipText: { fontSize: 11, fontWeight: "800", color: COLORS.text },
  filterRow: { gap: 6 },
  filterPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 99,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  filterActive: { backgroundColor: COLORS.ocean, borderColor: COLORS.ocean },
  filterText: { fontSize: 12, fontWeight: "700", color: COLORS.muted },
  custCard: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 8,
  },
  custTop: { flexDirection: "row", alignItems: "center", gap: 10 },
  custName: { fontSize: 14, fontWeight: "800", color: COLORS.text },
  custAddr: { fontSize: 12, color: COLORS.muted },
  custDriverTag: { fontSize: 11, fontWeight: "700", color: COLORS.ocean, marginTop: 2 },
  statusTag: { fontSize: 11, fontWeight: "800", paddingHorizontal: 8, paddingVertical: 4, borderRadius: 99 },
  custBottom: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderTopWidth: 1,
    borderColor: COLORS.bg,
    paddingTop: 8,
  },
  galLabel: { fontSize: 12, fontWeight: "800", color: COLORS.text },
  custActions: { flexDirection: "row", gap: 6 },
  assignBtn: { backgroundColor: COLORS.aquaSoft, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  assignBtnText: { color: COLORS.ocean, fontSize: 12, fontWeight: "800" },
  qrMiniBtn: { backgroundColor: COLORS.royalBlue, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  qrMiniText: { color: COLORS.white, fontSize: 12, fontWeight: "800" },
  requeueBtn: { backgroundColor: COLORS.navy, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  requeueText: { color: COLORS.white, fontSize: 12, fontWeight: "800" },
  reportCard: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 10,
  },
  reportHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  periodRow: { flexDirection: "row", gap: 4, alignItems: "center" },
  periodBtn: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, backgroundColor: COLORS.bg },
  periodActive: { backgroundColor: COLORS.ocean },
  periodText: { fontSize: 12, fontWeight: "700", color: COLORS.muted },
  csvBtn: { backgroundColor: COLORS.emerald, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
  csvBtnText: { color: COLORS.white, fontSize: 12, fontWeight: "800" },
  reportStats: { flexDirection: "row", justifyContent: "space-between" },
  reportStatText: { fontSize: 12, fontWeight: "700", color: COLORS.text },
  chartRow: { flexDirection: "row", alignItems: "flex-end", height: 90, gap: 6, paddingTop: 10 },
  barCol: { flex: 1, alignItems: "center", justifyContent: "flex-end", height: "100%", gap: 3 },
  barVal: { fontSize: 11, fontWeight: "800", color: COLORS.text },
  barFill: { width: "70%", backgroundColor: COLORS.ocean, borderTopLeftRadius: 6, borderTopRightRadius: 6 },
  barDay: { fontSize: 11, color: COLORS.muted },
});
