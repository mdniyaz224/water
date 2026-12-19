import React from "react";
import { Image, StyleSheet, View } from "react-native";
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";

interface Props {
  photoUrl: string;
  size?: number;
  height?: number;
  borderRadius?: number;
  fill?: boolean;
}

const PALETTES: Record<string, [string, string, string]> = {
  "avatar:sky": ["#0284C7", "#1E40AF", "#F59E0B"],
  "avatar:rose": ["#BE185D", "#7C3AED", "#059669"],
  "avatar:emerald": ["#059669", "#0F766E", "#DB2777"],
  "shop:amber": ["#D97706", "#B45309", "#0284C7"],
  "shop:indigo": ["#4338CA", "#1E40AF", "#0EA5E9"],
};

export function CustomerAvatar({ photoUrl, size, height, borderRadius = 16, fill = false }: Props) {
  const isImageUri =
    photoUrl.startsWith("http") ||
    photoUrl.startsWith("file:") ||
    photoUrl.startsWith("data:image");

  const boxStyle = fill
    ? { width: "100%" as const, height: "100%" as const, borderRadius }
    : {
        width: size ?? ("100%" as const),
        height: height ?? size ?? 140,
        borderRadius,
      };

  if (isImageUri) {
    return (
      <Image
        source={{ uri: photoUrl }}
        style={[styles.image, boxStyle]}
        resizeMode="cover"
      />
    );
  }

  const [bg1, bg2, accent] = PALETTES[photoUrl] || PALETTES["avatar:sky"];
  const isShop = photoUrl.startsWith("shop:");

  return (
    <View style={[styles.svgWrap, boxStyle]}>
      <Svg width="100%" height="100%" viewBox="0 0 240 160" preserveAspectRatio="xMidYMid slice">
        <Defs>
          <LinearGradient id="grad" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0%" stopColor={bg1} />
            <Stop offset="100%" stopColor={bg2} />
          </LinearGradient>
        </Defs>
        <Rect width="240" height="160" fill="url(#grad)" />
        {isShop ? (
          <>
            <Rect x="44" y="48" width="152" height="100" rx="12" fill="#FFFFFF" />
            <Path d="M36 52 L54 26 L186 26 L204 52 Z" fill={accent} />
            <Circle cx="120" cy="84" r="22" fill="#E0A97D" />
            <Path d="M100 80 Q120 58 140 80" fill="#1E293B" />
            <Circle cx="112" cy="84" r="2.5" fill="#1E293B" />
            <Circle cx="128" cy="84" r="2.5" fill="#1E293B" />
          </>
        ) : (
          <>
            <Path d="M60 160 C60 116 180 116 180 160 Z" fill={accent} />
            <Rect x="106" y="96" width="28" height="24" rx="10" fill="#E8B48D" />
            <Circle cx="120" cy="74" r="34" fill="#E8B48D" />
            <Path d="M84 72 C84 36 156 36 156 72 C146 54 94 54 84 72 Z" fill="#1E293B" />
            <Circle cx="107" cy="74" r="3.5" fill="#0F172A" />
            <Circle cx="133" cy="74" r="3.5" fill="#0F172A" />
            <Path d="M109 88 Q120 98 131 88" stroke="#7F1D1D" strokeWidth="3" fill="none" strokeLinecap="round" />
          </>
        )}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  image: { backgroundColor: "#E2E8F0" },
  svgWrap: { overflow: "hidden" },
});
