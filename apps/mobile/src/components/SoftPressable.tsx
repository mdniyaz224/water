import React from "react";
import { Pressable as RNPressable, type PressableProps } from "react-native";

const DEFAULT_HIT_SLOP = { top: 6, bottom: 6, left: 6, right: 6 };
const DEFAULT_RETENTION = { top: 24, bottom: 24, left: 24, right: 24 };
const DEFAULT_RIPPLE = { color: "rgba(15, 23, 42, 0.12)" };

/**
 * Drop-in Pressable tuned for light/quick Android taps inside ScrollViews and GestureDetectors:
 * - Zero press-in delay (`unstable_pressDelay={0}`)
 * - Expanded `hitSlop` and generous `pressRetentionOffset`
 * - Instant visual pressed state + Android ripple feedback
 */
export function Pressable({
  style,
  hitSlop = DEFAULT_HIT_SLOP,
  pressRetentionOffset = DEFAULT_RETENTION,
  android_ripple = DEFAULT_RIPPLE,
  unstable_pressDelay = 0,
  ...rest
}: PressableProps) {
  return (
    <RNPressable
      hitSlop={hitSlop}
      pressRetentionOffset={pressRetentionOffset}
      android_ripple={android_ripple}
      unstable_pressDelay={unstable_pressDelay}
      style={(state) => {
        const base = typeof style === "function" ? style(state) : style;
        return state.pressed
          ? [base, { opacity: 0.72, transform: [{ scale: 0.97 }] }]
          : base;
      }}
      {...rest}
    />
  );
}
