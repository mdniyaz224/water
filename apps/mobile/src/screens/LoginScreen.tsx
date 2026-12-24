import React, { useState } from "react";
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import Svg, { Defs, LinearGradient, Path, Stop } from "react-native-svg";
import { Pressable } from "../components/SoftPressable";
import { api } from "../services/api";
import { COLORS } from "../theme/colors";
import type { AuthUser, Tenant } from "../types/app";
import { isValidPin, isValidPhone, normalizePhone } from "../utils/validation";

interface Props {
  onSuccess: (session: { token: string; user: AuthUser; tenant: Tenant | null }) => void;
}

export function LoginScreen({ onSuccess }: Props) {
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleLogin(customPhone?: string, customPin?: string) {
    const rawPhone = customPhone ?? phone;
    const p = normalizePhone(rawPhone);
    const n = (customPin ?? pin).trim();
    if (!rawPhone.trim() || !n) {
      setError("Enter your mobile number and PIN.");
      return;
    }
    if (!isValidPhone(p)) {
      setError("Enter a valid 10 to 15 digit mobile number.");
      return;
    }
    if (!isValidPin(n)) {
      setError("PIN must be 4 to 8 numeric digits.");
      return;
    }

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
      <View style={styles.glowOrbTop} />
      <View style={styles.glowOrbBottom} />

      <View style={styles.brandBox}>
        <View style={styles.logoCircle}>
          <Svg width={44} height={44} viewBox="0 0 120 120">
            <Defs>
              <LinearGradient id="loginDrop" x1="25" y1="10" x2="95" y2="112" gradientUnits="userSpaceOnUse">
                <Stop offset="0%" stopColor="#E0F2FE" />
                <Stop offset="55%" stopColor="#38BDF8" />
                <Stop offset="100%" stopColor="#0284C7" />
              </LinearGradient>
            </Defs>
            <Path
              d="M60 10 C60 10 26 51 26 75 C26 93.8 41.2 109 60 109 C78.8 109 94 93.8 94 75 C94 51 60 10 60 10 Z"
              fill="url(#loginDrop)"
            />
            <Path
              d="M30 77 C39 69 50 70 60 77 C70 84 81 83 90 75 C89 92 76 105 60 105 C44 105 31 92 30 77 Z"
              fill="#FFFFFF"
              fillOpacity={0.92}
            />
          </Svg>
        </View>
        <Text style={styles.title}>AquaFlow SaaS</Text>
        <Text style={styles.subtitle}>Phone + 4-Digit PIN Login (Zero SMS Cost)</Text>
        <View style={styles.trustRow}>
          <View style={styles.trustPill}>
            <Text style={styles.trustText}>🚚 Multi-Driver</Text>
          </View>
          <View style={styles.trustPill}>
            <Text style={styles.trustText}>💵 Cash &amp; QR</Text>
          </View>
          <View style={styles.trustPill}>
            <Text style={styles.trustText}>⚡ Offline Ready</Text>
          </View>
        </View>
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
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#06162E",
    justifyContent: "center",
    padding: 20,
    gap: 18,
    overflow: "hidden",
  },
  glowOrbTop: {
    position: "absolute",
    top: -110,
    right: -80,
    width: 260,
    height: 260,
    borderRadius: 130,
    backgroundColor: "rgba(14, 165, 233, 0.2)",
  },
  glowOrbBottom: {
    position: "absolute",
    bottom: -120,
    left: -90,
    width: 280,
    height: 280,
    borderRadius: 140,
    backgroundColor: "rgba(2, 132, 199, 0.14)",
  },
  brandBox: { alignItems: "center", gap: 6 },
  logoCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: "rgba(14, 165, 233, 0.16)",
    borderWidth: 1.5,
    borderColor: "rgba(125, 211, 252, 0.4)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  title: { fontSize: 27, fontWeight: "900", color: COLORS.white, letterSpacing: 0.3 },
  subtitle: { fontSize: 13, color: "#BAE6FD", fontWeight: "600" },
  trustRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, justifyContent: "center", marginTop: 4 },
  trustPill: {
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderWidth: 1,
    borderColor: "rgba(125, 211, 252, 0.22)",
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 99,
  },
  trustText: { color: "#E0F2FE", fontSize: 10.5, fontWeight: "700" },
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
});
