import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { Pressable } from "../components/SoftPressable";
import { api, flushOfflineQueue, getOfflineQueueCount } from "../services/api";
import { COLORS } from "../theme/colors";
import type { AuthUser, Tenant } from "../types/app";
import { isValidPin, isValidPhone, normalizePhone } from "../utils/validation";

interface Props {
  token: string;
  user: AuthUser;
  tenant: Tenant | null;
  keepScreenOn: boolean;
  onToggleKeepScreenOn: (next: boolean) => void;
  onProfileUpdated: (nextUser: AuthUser, nextToken: string) => Promise<void> | void;
  onLogout: () => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "U";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getRoleLabel(role: AuthUser["role"]): string {
  if (role === "superadmin") return "Platform Admin";
  if (role === "owner") return "Supplier Owner";
  return "Delivery Driver";
}

export function ProfileScreen({
  token,
  user,
  tenant,
  keepScreenOn,
  onToggleKeepScreenOn,
  onProfileUpdated,
  onLogout,
}: Props) {
  const [pendingSync, setPendingSync] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [nameInput, setNameInput] = useState(user.name);
  const [phoneInput, setPhoneInput] = useState(user.phone);
  const [areaInput, setAreaInput] = useState(user.area ?? "");
  const [pinInput, setPinInput] = useState("");

  useEffect(() => {
    setNameInput(user.name);
    setPhoneInput(user.phone);
    setAreaInput(user.area ?? "");
  }, [user]);

  const refreshQueueCount = useCallback(async () => {
    try {
      setPendingSync(await getOfflineQueueCount());
    } catch {
      setPendingSync(0);
    }
  }, []);

  useEffect(() => {
    refreshQueueCount();
  }, [refreshQueueCount]);

  async function handleSyncNow() {
    setSyncing(true);
    try {
      const synced = await flushOfflineQueue(token);
      await refreshQueueCount();
      Alert.alert(
        "Sync Complete",
        synced > 0 ? `Synced ${synced} pending update(s).` : "No updates could be synced right now."
      );
    } finally {
      setSyncing(false);
    }
  }

  async function handleSaveProfile() {
    const nextName = nameInput.trim();
    const nextPhone = normalizePhone(phoneInput);
    const nextPin = pinInput.trim();
    if (!nextName) {
      Alert.alert("Invalid Name", "Please enter your full name.");
      return;
    }
    if (!isValidPhone(nextPhone)) {
      Alert.alert("Invalid Phone", "Please enter a valid 10 to 15 digit phone number.");
      return;
    }
    if (nextPin && !isValidPin(nextPin)) {
      Alert.alert("Invalid PIN", "New PIN must be 4 to 8 numeric digits.");
      return;
    }

    setSaving(true);
    try {
      const res = await api.updateProfile(token, {
        name: nextName,
        phone: nextPhone,
        ...(user.role === "driver" ? { area: areaInput.trim() || null } : {}),
        ...(nextPin ? { pin: nextPin } : {}),
      });
      await onProfileUpdated(res.user, res.token);
      setPinInput("");
      setEditing(false);
      Alert.alert("Profile Updated", "Your profile changes have been saved.");
    } catch (err) {
      Alert.alert("Update Failed", err instanceof Error ? err.message : "Could not update profile");
    } finally {
      setSaving(false);
    }
  }

  function confirmSignOut() {
    if (Platform.OS === "web") {
      const ok = typeof window !== "undefined" ? window.confirm("Are you sure you want to sign out of AquaFlow?") : true;
      if (ok) onLogout();
      return;
    }
    Alert.alert("Sign Out", "Are you sure you want to sign out of AquaFlow?", [
      { text: "Cancel", style: "cancel" },
      { text: "Sign Out", style: "destructive", onPress: onLogout },
    ]);
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {/* User Identity Card */}
      <View style={styles.profileCard}>
        <View style={styles.avatarCircle}>
          <Text style={styles.avatarText}>{getInitials(user.name)}</Text>
        </View>
        <View style={styles.profileInfo}>
          <Text style={styles.userName} numberOfLines={1}>
            {user.name}
          </Text>
          <Text style={styles.userPhone}>📞 {user.phone}</Text>
          <View style={styles.roleBadge}>
            <Text style={styles.roleBadgeText}>{getRoleLabel(user.role)}</Text>
          </View>
        </View>
        <Pressable
          onPress={() => {
            if (editing) {
              setNameInput(user.name);
              setPhoneInput(user.phone);
              setAreaInput(user.area ?? "");
              setPinInput("");
            }
            setEditing((v) => !v);
          }}
          style={[styles.editBtn, editing && styles.editBtnActive]}
        >
          <Text style={[styles.editBtnText, editing && { color: COLORS.white }]}>
            {editing ? "Cancel" : "✏️ Edit"}
          </Text>
        </Pressable>
      </View>

      {/* Edit Basic Profile Form */}
      {editing && (
        <View style={styles.editCard}>
          <Text style={styles.editTitle}>Edit Basic Profile</Text>
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Full Name</Text>
            <TextInput
              value={nameInput}
              onChangeText={setNameInput}
              placeholder="Your name"
              style={styles.input}
            />
          </View>
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Phone Number</Text>
            <TextInput
              value={phoneInput}
              onChangeText={setPhoneInput}
              placeholder="Phone number"
              keyboardType="phone-pad"
              style={styles.input}
            />
          </View>
          {user.role === "driver" && (
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>Area / Route</Text>
              <TextInput
                value={areaInput}
                onChangeText={setAreaInput}
                placeholder="e.g. Gandhi Nagar"
                style={styles.input}
              />
            </View>
          )}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>New Login PIN (optional)</Text>
            <TextInput
              value={pinInput}
              onChangeText={setPinInput}
              placeholder="Leave blank to keep current PIN"
              keyboardType="number-pad"
              secureTextEntry
              maxLength={8}
              style={styles.input}
            />
          </View>
          <Pressable
            disabled={saving}
            onPress={handleSaveProfile}
            style={[styles.saveBtn, saving && { opacity: 0.7 }]}
          >
            {saving ? (
              <View style={styles.btnLoaderRow}>
                <ActivityIndicator size="small" color={COLORS.white} />
                <Text style={styles.saveBtnText}>Saving...</Text>
              </View>
            ) : (
              <Text style={styles.saveBtnText}>✓ Save Profile</Text>
            )}
          </Pressable>
        </View>
      )}

      {/* Agency Details */}
      {tenant && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>AGENCY DETAILS</Text>
          <View style={styles.card}>
            <InfoRow label="Agency Name" value={tenant.name} />
            <Divider />
            <InfoRow label="City" value={tenant.city || "—"} />
            <Divider />
            <InfoRow label="Agency Code" value={tenant.code} />
            <Divider />
            <InfoRow label="Price per Gallon" value={`₹${tenant.pricePerGallon}`} />
            <Divider />
            <InfoRow label="Jar Deposit" value={`₹${tenant.jarDepositAmount}`} />
            <Divider />
            <InfoRow label="Default Van Stock" value={`${tenant.vanStockDefault} Gal`} />
            {user.role === "driver" && (
              <>
                <Divider />
                <InfoRow
                  label="My Area / Route"
                  value={user.area || "Assigned Stops"}
                />
              </>
            )}
            <Divider />
            <InfoRow label="UPI ID" value={tenant.upiId || "Not set"} />
            <Divider />
            <InfoRow
              label="Plan"
              value={`${tenant.plan.toUpperCase()} · ${tenant.subStatus.toUpperCase()}`}
            />
          </View>
        </View>
      )}

      {/* App Settings & Sync */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>APP SETTINGS</Text>
        <View style={styles.card}>
          <View style={styles.row}>
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Text style={styles.rowTitle}>Keep Screen On</Text>
              <Text style={styles.rowSub}>Prevents screen sleep during active deliveries</Text>
            </View>
            <Switch
              value={keepScreenOn}
              onValueChange={onToggleKeepScreenOn}
              trackColor={{ false: COLORS.border, true: COLORS.emerald }}
              thumbColor={COLORS.white}
            />
          </View>
          <Divider />
          <View style={styles.row}>
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Text style={styles.rowTitle}>Offline Sync</Text>
              <Text style={styles.rowSub}>
                {pendingSync === 0
                  ? "All deliveries are synced"
                  : `${pendingSync} pending update(s) waiting to sync`}
              </Text>
            </View>
            {pendingSync > 0 ? (
              <Pressable
                disabled={syncing}
                onPress={handleSyncNow}
                style={[styles.syncBtn, syncing && { opacity: 0.7 }]}
              >
                {syncing ? (
                  <ActivityIndicator size="small" color={COLORS.white} />
                ) : (
                  <Text style={styles.syncBtnText}>Sync Now</Text>
                )}
              </Pressable>
            ) : (
              <Text style={styles.syncedTag}>Synced ✓</Text>
            )}
          </View>
        </View>
      </View>

      {/* About & Sign Out */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>ACCOUNT</Text>
        <View style={styles.card}>
          <InfoRow label="App Version" value="v1.0.0" />
        </View>
      </View>

      <Pressable onPress={confirmSignOut} style={styles.signOutBtn}>
        <Text style={styles.signOutText}>Sign Out</Text>
      </Pressable>
    </ScrollView>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

function Divider() {
  return <View style={styles.divider} />;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: 14, gap: 16, paddingBottom: 28 },
  profileCard: {
    backgroundColor: COLORS.card,
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  avatarCircle: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: COLORS.ocean,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { color: COLORS.white, fontSize: 22, fontWeight: "900" },
  profileInfo: { flex: 1, gap: 3 },
  userName: { fontSize: 18, fontWeight: "900", color: COLORS.text },
  userPhone: { fontSize: 13, fontWeight: "600", color: COLORS.muted },
  roleBadge: {
    alignSelf: "flex-start",
    marginTop: 4,
    backgroundColor: COLORS.aquaSoft,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 99,
  },
  roleBadgeText: { fontSize: 11, fontWeight: "800", color: COLORS.ocean },
  section: { gap: 6 },
  sectionTitle: {
    fontSize: 11,
    fontWeight: "800",
    color: COLORS.muted,
    letterSpacing: 0.6,
    paddingHorizontal: 4,
  },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: "hidden",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  rowLabel: { fontSize: 13, fontWeight: "600", color: COLORS.muted },
  rowValue: { fontSize: 13, fontWeight: "800", color: COLORS.text, maxWidth: "58%", textAlign: "right" },
  rowTitle: { fontSize: 14, fontWeight: "800", color: COLORS.text },
  rowSub: { fontSize: 12, color: COLORS.muted, marginTop: 2 },
  divider: { height: 1, backgroundColor: COLORS.border, marginHorizontal: 14 },
  syncBtn: { backgroundColor: COLORS.ocean, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10 },
  syncBtnText: { color: COLORS.white, fontSize: 12, fontWeight: "800" },
  syncedTag: { color: COLORS.emerald, fontSize: 12, fontWeight: "800" },
  signOutBtn: {
    backgroundColor: COLORS.crimsonSoft,
    borderWidth: 1,
    borderColor: "#FECACA",
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: "center",
  },
  signOutText: { color: COLORS.crimson, fontSize: 14, fontWeight: "900" },
  editBtn: {
    backgroundColor: COLORS.aquaSoft,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  editBtnActive: { backgroundColor: COLORS.navy },
  editBtnText: { color: COLORS.ocean, fontSize: 12, fontWeight: "800" },
  editCard: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.ocean,
    gap: 10,
  },
  editTitle: { fontSize: 14, fontWeight: "900", color: COLORS.text },
  fieldGroup: { gap: 4 },
  fieldLabel: { fontSize: 11, fontWeight: "700", color: COLORS.muted },
  input: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    color: COLORS.text,
  },
  saveBtn: {
    backgroundColor: COLORS.emerald,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: "center",
    marginTop: 2,
  },
  saveBtnText: { color: COLORS.white, fontSize: 13, fontWeight: "800" },
  btnLoaderRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
});
