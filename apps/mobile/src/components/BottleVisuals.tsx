import React from "react";
import { StyleSheet, Text, View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";
import { COLORS } from "../theme/colors";

export function BottleVisuals({ count }: { count: number }) {
  const shown = Math.min(count, 4);
  return (
    <View style={styles.row}>
      {Array.from({ length: shown }).map((_, idx) => (
        <Svg key={idx} width={26} height={30} viewBox="0 0 24 28">
          <Rect x="8.5" y="1" width="7" height="3.2" rx="1" fill="#0369A1" />
          <Path
            d="M7 5.5 C5 7 4 9.5 4 12 L4 23.5 C4 25.4 5.6 27 7.5 27 L16.5 27 C18.4 27 20 25.4 20 23.5 L20 12 C20 9.5 19 7 17 5.5 Z"
            fill="#0284C7"
          />
          <Path
            d="M6.5 13 L17.5 13 L17.5 22.5 C17.5 23.6 16.6 24.5 15.5 24.5 L8.5 24.5 C7.4 24.5 6.5 23.6 6.5 22.5 Z"
            fill="#38BDF8"
          />
        </Svg>
      ))}
      {count > 4 && <Text style={styles.extra}>+{count - 4}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 4 },
  extra: { fontSize: 13, fontWeight: "800", color: COLORS.ocean, marginLeft: 2 },
});
