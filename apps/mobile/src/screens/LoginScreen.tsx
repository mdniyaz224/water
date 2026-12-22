import React, { useState } from "react";
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Pressable } from "../components/SoftPressable";
import { api } from "../services/api";
import { COLORS } from "../theme/colors";
import type { AuthUser, Tenant } from "../types/app";

interface Props {
  onSuccess: (session: { token: string; user: AuthUser; tenant: Tenant | null }) => void;
}

export function LoginScreen({ onSuccess }: Props) {
  const [phone, setPhone] = useState(__DEV__ ? "9820000002" : "");
  const [pin, setPin] = useState(__DEV__ ? "2222" : "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleLogin(customPhone?: string, customPin?: string) {
    const p = (customPhone ?? phone).trim();
    const n = (customPin ?? pin).trim();
    if (!p || !n) return;

    setLoading(true);
    setError(null);
    try {
      const session = await api.login(p, n);
      onSuccess(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <View style={styles.container}>
      <View style={styles.brandBox}>
        <Text style={styles.logoDrop}>💧</Text>
        <Text style={styles.title}>AquaFlow SaaS</Text>
        <Text style={styles.subtitle}>Phone + 4-Digit PIN Login (Zero SMS Cost)</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.label}>Mobile Number</Text>
        <TextInput
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          placeholder="Enter 10-digit phone"
          placeholderTextColor={COLORS.muted}
          style={styles.input}
        />

        <Text style={styles.label}>4-Digit PIN</Text>
        <TextInput
          value={pin}
          onChangeText={setPin}
          keyboardType="number-pad"
          secureTextEntry
          maxLength={6}
          placeholder="••••"
          placeholderTextColor={COLORS.muted}
          style={styles.input}
        />

        {error && <Text style={styles.errorText}>{error}</Text>}

        <Pressable
          disabled={loading}
          onPress={() => handleLogin()}
          style={[styles.loginBtn, loading && { opacity: 0.7 }]}
        >
          {loading ? (
            <ActivityIndicator color={COLORS.white} />
          ) : (
            <Text style={styles.loginBtnText}>Sign In →</Text>
          )}
        </Pressable>
      </View>

      {/* Quick Demo Role Buttons (dev only; hidden in release APK) */}
      {__DEV__ && (
        <View style={styles.demoSection}>
          <Text style={styles.demoTitle}>Quick Demo Accounts (Seeded DB)</Text>
          <View style={styles.demoRow}>
            <Pressable
              onPress={() => {
                setPhone("9820000002");
                setPin("2222");
                handleLogin("9820000002", "2222");
              }}
              style={styles.demoChip}
            >
              <Text style={styles.demoChipText}>🚚 Driver (Ganga)</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                setPhone("9820000001");
                setPin("1111");
                handleLogin("9820000001", "1111");
              }}
              style={styles.demoChip}
            >
              <Text style={styles.demoChipText}>📊 Owner (Ganga)</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                setPhone("9999999999");
                setPin("0000");
                handleLogin("9999999999", "0000");
              }}
              style={[styles.demoChip, { borderColor: COLORS.navyDark }]}
            >
              <Text style={styles.demoChipText}>👑 My SaaS</Text>
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.navyDark,
    justifyContent: "center",
    padding: 20,
    gap: 18,
  },
  brandBox: { alignItems: "center", gap: 4 },
  logoDrop: { fontSize: 44 },
  title: { fontSize: 26, fontWeight: "900", color: COLORS.white },
  subtitle: { fontSize: 13, color: "#94A3B8" },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 24,
    padding: 18,
    gap: 10,
  },
  label: { fontSize: 12, fontWeight: "700", color: COLORS.muted },
  input: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    fontWeight: "700",
    color: COLORS.text,
  },
  errorText: { color: COLORS.crimson, fontSize: 12, fontWeight: "700" },
  loginBtn: {
    backgroundColor: COLORS.ocean,
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: "center",
    marginTop: 6,
  },
  loginBtnText: { color: COLORS.white, fontSize: 16, fontWeight: "800" },
  demoSection: { gap: 8, alignItems: "center" },
  demoTitle: { fontSize: 12, color: "#94A3B8", fontWeight: "600" },
  demoRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, justifyContent: "center" },
  demoChip: {
    backgroundColor: "rgba(255,255,255,0.12)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.22)",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
  },
  demoChipText: { color: COLORS.white, fontSize: 12, fontWeight: "700" },
});
