import AsyncStorage from "@react-native-async-storage/async-storage";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import React, { Suspense, lazy, useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { Pressable } from "./src/components/SoftPressable";
import { SplashOverlay } from "./src/components/SplashOverlay";
import { subscribeApiBusy } from "./src/services/api";
import { COLORS } from "./src/theme/colors";
import type { AuthUser, Tenant } from "./src/types/app";

const LoginScreen = lazy(() =>
  import("./src/screens/LoginScreen").then((m) => ({ default: m.LoginScreen }))
);
const DriverScreen = lazy(() =>
  import("./src/screens/DriverScreen").then((m) => ({ default: m.DriverScreen }))
);
const OwnerDashboardScreen = lazy(() =>
  import("./src/screens/OwnerDashboardScreen").then((m) => ({
    default: m.OwnerDashboardScreen,
  }))
);
const SaasAdminScreen = lazy(() =>
  import("./src/screens/SaasAdminScreen").then((m) => ({ default: m.SaasAdminScreen }))
);
const ProfileScreen = lazy(() =>
  import("./src/screens/ProfileScreen").then((m) => ({ default: m.ProfileScreen }))
);

function ScreenLoader() {
  return (
    <View style={styles.screenLoader}>
      <ActivityIndicator size="large" color={COLORS.ocean} />
    </View>
  );
}

const SESSION_KEY = "aquaflow_session_v1";
const KEEP_AWAKE_TAG = "aquaflow-always-on";

SplashScreen.preventAutoHideAsync().catch(() => {});

type AppTab = "dashboard" | "driver" | "admin" | "profile";

interface Session {
  token: string;
  user: AuthUser;
  tenant: Tenant | null;
}

function getDefaultTab(role: AuthUser["role"]): AppTab {
  if (role === "owner") return "dashboard";
  if (role === "superadmin") return "admin";
  return "driver";
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "U";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [activeTab, setActiveTab] = useState<AppTab>("dashboard");
  // Keep screen light continuously ON by default so phone never sleeps mid-delivery
  const [keepScreenOn, setKeepScreenOn] = useState(true);
  const [apiBusy, setApiBusy] = useState(false);
  const [sessionReady, setSessionReady] = useState(false);
  const [showSplash, setShowSplash] = useState(true);

  useEffect(() => subscribeApiBusy(setApiBusy), []);

  useEffect(() => {
    if (keepScreenOn) {
      activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
    } else {
      deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    }
    return () => {
      deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    };
  }, [keepScreenOn]);

  useEffect(() => {
    AsyncStorage.getItem(SESSION_KEY)
      .then((raw) => {
        if (raw) {
          try {
            const parsed = JSON.parse(raw) as Session;
            setSession(parsed);
            setActiveTab(getDefaultTab(parsed.user.role));
          } catch {
            // ignore corrupt cache
          }
        }
      })
      .finally(() => {
        setSessionReady(true);
        SplashScreen.hideAsync().catch(() => {});
      });
  }, []);

  async function handleLogin(next: Session) {
    setSession(next);
    setActiveTab(getDefaultTab(next.user.role));
    await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(next));
  }

  async function handleLogout() {
    setSession(null);
    await AsyncStorage.removeItem(SESSION_KEY);
  }

  async function handleProfileUpdated(nextUser: AuthUser, nextToken: string) {
    if (!session) return;
    const nextSession: Session = { ...session, token: nextToken, user: nextUser };
    setSession(nextSession);
    await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(nextSession));
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <SafeAreaView style={styles.safeArea} edges={["top", "bottom"]}>
          <StatusBar style="light" />
          {!session ? (
            <Suspense fallback={<ScreenLoader />}>
              <LoginScreen onSuccess={handleLogin} />
            </Suspense>
          ) : (
            <View style={{ flex: 1 }}>
              {/* Polished Brand + User Header */}
              <View style={styles.appHeader}>
                <View style={styles.brandBlock}>
                  <View style={styles.brandEmblem}>
                    <Text style={styles.brandEmblemText}>💧</Text>
                  </View>
                  <View style={styles.headerTextWrap}>
                    <Text style={styles.headerTitle} numberOfLines={1}>
                      {session.user.role === "superadmin"
                        ? "AquaFlow Control Panel"
                        : session.tenant?.name ?? "AquaFlow"}
                    </Text>
                    <View style={styles.userMetaRow}>
                      <Text style={styles.headerSub} numberOfLines={1}>
                        {session.user.name}
                      </Text>
                      <View style={styles.roleTag}>
                        <Text style={styles.roleTagText}>
                          {session.user.role === "superadmin"
                            ? "Admin"
                            : session.user.role === "owner"
                              ? "Owner"
                              : "Driver"}
                        </Text>
                      </View>
                    </View>
                  </View>
                </View>

                <Pressable
                  onPress={() => setActiveTab("profile")}
                  style={[
                    styles.headerAvatar,
                    activeTab === "profile" && styles.headerAvatarActive,
                  ]}
                >
                  <Text style={styles.headerAvatarText}>{getInitials(session.user.name)}</Text>
                  <View style={styles.onlineDot} />
                </Pressable>
              </View>

              {/* Strict Role-Based Screen Routing (Lazy-Loaded per Role/Tab) */}
              <View style={{ flex: 1 }}>
                <Suspense fallback={<ScreenLoader />}>
                  {activeTab === "profile" ? (
                    <ProfileScreen
                      token={session.token}
                      user={session.user}
                      tenant={session.tenant}
                      keepScreenOn={keepScreenOn}
                      onToggleKeepScreenOn={setKeepScreenOn}
                      onProfileUpdated={handleProfileUpdated}
                      onLogout={handleLogout}
                    />
                  ) : session.user.role === "driver" ? (
                    <DriverScreen token={session.token} />
                  ) : session.user.role === "superadmin" ? (
                    <SaasAdminScreen token={session.token} />
                  ) : (
                    <OwnerDashboardScreen token={session.token} />
                  )}
                </Suspense>
              </View>

              {/* Standard Bottom Tab Bar */}
              <View style={styles.bottomNav}>
                {session.user.role === "owner" && (
                  <NavTab
                    icon="📊"
                    label="Dashboard"
                    active={activeTab === "dashboard"}
                    onPress={() => setActiveTab("dashboard")}
                  />
                )}
                {session.user.role === "superadmin" && (
                  <NavTab
                    icon="🛡️"
                    label="Overview"
                    active={activeTab === "admin"}
                    onPress={() => setActiveTab("admin")}
                  />
                )}
                {session.user.role === "driver" && (
                  <NavTab
                    icon="🚚"
                    label="Deliveries"
                    active={activeTab === "driver"}
                    onPress={() => setActiveTab("driver")}
                  />
                )}
                <NavTab
                  icon="👤"
                  label="Profile"
                  active={activeTab === "profile"}
                  onPress={() => setActiveTab("profile")}
                />
              </View>
            </View>
          )}
          {apiBusy && (
            <View pointerEvents="none" style={styles.globalLoaderWrap}>
              <View style={styles.globalLoaderPill}>
                <ActivityIndicator size="small" color={COLORS.white} />
                <Text style={styles.globalLoaderText}>Syncing...</Text>
              </View>
            </View>
          )}
          {showSplash && (
            <SplashOverlay ready={sessionReady} onFinish={() => setShowSplash(false)} />
          )}
        </SafeAreaView>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function NavTab({
  icon,
  label,
  active,
  onPress,
}: {
  icon: string;
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={styles.navTab}>
      <View style={[styles.navIconWrap, active && styles.navIconWrapActive]}>
        <Text style={styles.navIcon}>{icon}</Text>
      </View>
      <Text style={[styles.navText, active && styles.navTextActive]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.navyDark },
  appHeader: {
    backgroundColor: COLORS.navyDark,
    paddingHorizontal: 14,
    paddingVertical: 11,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 10,
  },
  brandBlock: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10 },
  brandEmblem: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: COLORS.ocean,
    alignItems: "center",
    justifyContent: "center",
  },
  brandEmblemText: { fontSize: 18 },
  headerTextWrap: { flex: 1, gap: 3 },
  headerTitle: { color: COLORS.white, fontSize: 16, fontWeight: "900", letterSpacing: 0.2 },
  userMetaRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  headerSub: { color: "#CBD5E1", fontSize: 12, fontWeight: "700", flexShrink: 1 },
  roleTag: {
    backgroundColor: "rgba(56, 189, 248, 0.16)",
    borderWidth: 1,
    borderColor: "rgba(56, 189, 248, 0.35)",
    paddingHorizontal: 7,
    paddingVertical: 1,
    borderRadius: 99,
  },
  roleTagText: { color: "#7DD3FC", fontSize: 10, fontWeight: "800" },
  headerAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(255,255,255,0.14)",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderColor: "rgba(255,255,255,0.28)",
    position: "relative",
  },
  headerAvatarActive: {
    backgroundColor: COLORS.ocean,
    borderColor: COLORS.white,
  },
  headerAvatarText: { color: COLORS.white, fontSize: 13, fontWeight: "900" },
  onlineDot: {
    position: "absolute",
    bottom: -1,
    right: -1,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: COLORS.emerald,
    borderWidth: 2,
    borderColor: COLORS.navyDark,
  },
  bottomNav: {
    flexDirection: "row",
    backgroundColor: COLORS.card,
    borderTopWidth: 1,
    borderColor: COLORS.border,
    paddingTop: 6,
    paddingBottom: 6,
    paddingHorizontal: 8,
  },
  navTab: { flex: 1, alignItems: "center", justifyContent: "center", gap: 2 },
  navIconWrap: {
    paddingHorizontal: 16,
    paddingVertical: 4,
    borderRadius: 99,
  },
  navIconWrapActive: { backgroundColor: COLORS.aquaSoft },
  navIcon: { fontSize: 16 },
  navText: { fontSize: 11, fontWeight: "700", color: COLORS.muted },
  navTextActive: { color: COLORS.ocean, fontWeight: "800" },
  globalLoaderWrap: {
    position: "absolute",
    top: 44,
    left: 0,
    right: 0,
    alignItems: "center",
    zIndex: 999,
  },
  globalLoaderPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(15, 23, 42, 0.92)",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: "rgba(56, 189, 248, 0.45)",
  },
  globalLoaderText: { color: COLORS.white, fontSize: 12, fontWeight: "800" },
  screenLoader: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.bg,
  },
});
