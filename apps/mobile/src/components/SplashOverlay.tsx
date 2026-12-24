import React, { useEffect, useRef } from "react";
import { Animated, Easing, Platform, StyleSheet, Text, View } from "react-native";
import Svg, { Defs, LinearGradient, Path, Stop } from "react-native-svg";
import { COLORS } from "../theme/colors";

interface Props {
  ready: boolean;
  onFinish: () => void;
}

export function SplashOverlay({ ready, onFinish }: Props) {
  const logoScale = useRef(new Animated.Value(0.76)).current;
  const logoOpacity = useRef(new Animated.Value(0)).current;
  const textTranslate = useRef(new Animated.Value(14)).current;
  const textOpacity = useRef(new Animated.Value(0)).current;
  const pulseScale = useRef(new Animated.Value(0.9)).current;
  const pulseOpacity = useRef(new Animated.Value(0.55)).current;
  const progressWidth = useRef(new Animated.Value(0.15)).current;
  const overlayOpacity = useRef(new Animated.Value(1)).current;
  const minElapsedRef = useRef(false);
  const dismissedRef = useRef(false);

  const useNative = Platform.OS !== "web";

  useEffect(() => {
    Animated.parallel([
      Animated.spring(logoScale, {
        toValue: 1,
        tension: 60,
        friction: 7,
        useNativeDriver: useNative,
      }),
      Animated.timing(logoOpacity, {
        toValue: 1,
        duration: 420,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: useNative,
      }),
      Animated.timing(textTranslate, {
        toValue: 0,
        duration: 320,
        delay: 60,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: useNative,
      }),
      Animated.timing(textOpacity, {
        toValue: 1,
        duration: 320,
        delay: 60,
        useNativeDriver: useNative,
      }),
    ]).start();

    const rippleLoop = Animated.loop(
      Animated.parallel([
        Animated.timing(pulseScale, {
          toValue: 1.38,
          duration: 900,
          easing: Easing.out(Easing.quad),
          useNativeDriver: useNative,
        }),
        Animated.timing(pulseOpacity, {
          toValue: 0,
          duration: 900,
          easing: Easing.out(Easing.quad),
          useNativeDriver: useNative,
        }),
      ]),
      { iterations: 1 }
    );
    rippleLoop.start();

    Animated.timing(progressWidth, {
      toValue: 1,
      duration: 550,
      easing: Easing.inOut(Easing.ease),
      useNativeDriver: false,
    }).start();

    const timer = setTimeout(() => {
      minElapsedRef.current = true;
      if (ready && !dismissedRef.current) {
        dismissedRef.current = true;
        Animated.timing(overlayOpacity, {
          toValue: 0,
          duration: 220,
          easing: Easing.out(Easing.ease),
          useNativeDriver: useNative,
        }).start(() => onFinish());
      }
    }, 620);

    return () => {
      clearTimeout(timer);
      rippleLoop.stop();
    };
  }, []);

  useEffect(() => {
    if (ready && minElapsedRef.current && !dismissedRef.current) {
      dismissedRef.current = true;
      Animated.timing(overlayOpacity, {
        toValue: 0,
        duration: 220,
        easing: Easing.out(Easing.ease),
        useNativeDriver: useNative,
      }).start(() => onFinish());
    }
  }, [ready, onFinish]);

  const barWidthInterpolated = progressWidth.interpolate({
    inputRange: [0, 1],
    outputRange: ["15%", "100%"],
  });

  return (
    <Animated.View style={[styles.container, { opacity: overlayOpacity }]}>
      {/* Ambient Ocean Glows */}
      <View style={styles.glowTop} />
      <View style={styles.glowBottom} />

      <View style={styles.centerStage}>
        {/* Animated Ripple Ring */}
        <View style={styles.emblemWrap}>
          <Animated.View
            style={[
              styles.rippleRing,
              {
                transform: [{ scale: pulseScale }],
                opacity: pulseOpacity,
              },
            ]}
          />
          <Animated.View
            style={[
              styles.emblemCircle,
              {
                opacity: logoOpacity,
                transform: [{ scale: logoScale }],
              },
            ]}
          >
            <Svg width={94} height={94} viewBox="0 0 120 120">
              <Defs>
                <LinearGradient id="splashDrop" x1="25" y1="10" x2="95" y2="112" gradientUnits="userSpaceOnUse">
                  <Stop offset="0%" stopColor="#E0F2FE" />
                  <Stop offset="50%" stopColor="#38BDF8" />
                  <Stop offset="100%" stopColor="#0284C7" />
                </LinearGradient>
                <LinearGradient id="splashWave" x1="20" y1="68" x2="100" y2="108" gradientUnits="userSpaceOnUse">
                  <Stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.96" />
                  <Stop offset="100%" stopColor="#BAE6FD" stopOpacity="0.88" />
                </LinearGradient>
              </Defs>
              <Path
                d="M60 10 C60 10 26 51 26 75 C26 93.8 41.2 109 60 109 C78.8 109 94 93.8 94 75 C94 51 60 10 60 10 Z"
                fill="url(#splashDrop)"
              />
              <Path
                d="M30 77 C39 69 50 70 60 77 C70 84 81 83 90 75 C89 92 76 105 60 105 C44 105 31 92 30 77 Z"
                fill="url(#splashWave)"
              />
              <Path
                d="M50 34 C44 43 37 56 36 68"
                stroke="#FFFFFF"
                strokeWidth={4}
                strokeLinecap="round"
                strokeOpacity={0.78}
                fill="none"
              />
            </Svg>
          </Animated.View>
        </View>

        <Animated.View
          style={[
            styles.brandTextBox,
            {
              opacity: textOpacity,
              transform: [{ translateY: textTranslate }],
            },
          ]}
        >
          <Text style={styles.brandTitle}>AquaFlow</Text>
          <View style={styles.badgePill}>
            <Text style={styles.badgeText}>PURE WATER DELIVERY SAAS</Text>
          </View>
          <Text style={styles.tagline}>Fast Route · Instant UPI &amp; Cash · Multi-Driver Control</Text>
        </Animated.View>
      </View>

      <View style={styles.footer}>
        <View style={styles.progressTrack}>
          <Animated.View style={[styles.progressFill, { width: barWidthInterpolated }]} />
        </View>
        <Text style={styles.loadingLabel}>Preparing your water route...</Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFill,
    zIndex: 9999,
    backgroundColor: "#06162E",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 56,
    paddingHorizontal: 28,
  },
  glowTop: {
    position: "absolute",
    top: -120,
    right: -90,
    width: 320,
    height: 320,
    borderRadius: 160,
    backgroundColor: "rgba(14, 165, 233, 0.22)",
  },
  glowBottom: {
    position: "absolute",
    bottom: -140,
    left: -100,
    width: 340,
    height: 340,
    borderRadius: 170,
    backgroundColor: "rgba(2, 132, 199, 0.18)",
  },
  centerStage: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 24,
  },
  emblemWrap: {
    width: 146,
    height: 146,
    alignItems: "center",
    justifyContent: "center",
  },
  rippleRing: {
    position: "absolute",
    width: 140,
    height: 140,
    borderRadius: 70,
    borderWidth: 2,
    borderColor: "rgba(56, 189, 248, 0.65)",
    backgroundColor: "rgba(56, 189, 248, 0.08)",
  },
  emblemCircle: {
    width: 130,
    height: 130,
    borderRadius: 65,
    backgroundColor: "rgba(11, 37, 69, 0.92)",
    borderWidth: 2,
    borderColor: "rgba(125, 211, 252, 0.45)",
    alignItems: "center",
    justifyContent: "center",
  },
  brandTextBox: {
    alignItems: "center",
    gap: 10,
  },
  brandTitle: {
    fontSize: 38,
    fontWeight: "900",
    color: COLORS.white,
    letterSpacing: 0.6,
  },
  badgePill: {
    backgroundColor: "rgba(56, 189, 248, 0.16)",
    borderWidth: 1,
    borderColor: "rgba(56, 189, 248, 0.42)",
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 99,
  },
  badgeText: {
    color: "#7DD3FC",
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1.2,
  },
  tagline: {
    color: "#94A3B8",
    fontSize: 13,
    fontWeight: "600",
    textAlign: "center",
    marginTop: 2,
  },
  footer: {
    width: "100%",
    maxWidth: 260,
    alignItems: "center",
    gap: 10,
  },
  progressTrack: {
    width: "100%",
    height: 5,
    borderRadius: 99,
    backgroundColor: "rgba(255, 255, 255, 0.12)",
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: 99,
    backgroundColor: "#38BDF8",
  },
  loadingLabel: {
    color: "#BAE6FD",
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.3,
  },
});
