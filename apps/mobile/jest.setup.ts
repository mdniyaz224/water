import React from "react";

// Silence React Native / Reanimated test noise and mock native Expo modules cleanly
jest.mock("@react-native-async-storage/async-storage", () => {
  const store = new Map<string, string>();
  return {
    __esModule: true,
    default: {
      getItem: jest.fn(async (key: string) => store.get(key) ?? null),
      setItem: jest.fn(async (key: string, val: string) => {
        store.set(key, val);
      }),
      removeItem: jest.fn(async (key: string) => {
        store.delete(key);
      }),
      clear: jest.fn(async () => {
        store.clear();
      }),
    },
  };
});

jest.mock("expo-keep-awake", () => ({
  activateKeepAwakeAsync: jest.fn(async () => {}),
  deactivateKeepAwake: jest.fn(async () => {}),
}));

jest.mock("expo-splash-screen", () => ({
  preventAutoHideAsync: jest.fn(async () => true),
  hideAsync: jest.fn(async () => {}),
}));

jest.mock("expo-status-bar", () => ({
  StatusBar: () => null,
}));

jest.mock("expo-speech", () => ({
  speak: jest.fn(),
  stop: jest.fn(),
}));

jest.mock("expo-file-system", () => ({
  File: jest.fn(),
  Paths: { cache: "/tmp" },
}));

jest.mock("expo-image-manipulator", () => ({
  manipulateAsync: jest.fn(async (uri: string) => ({ uri })),
  SaveFormat: { JPEG: "jpeg" },
}));

jest.mock("expo-image-picker", () => ({
  requestMediaLibraryPermissionsAsync: jest.fn(async () => ({ granted: true })),
  launchImageLibraryAsync: jest.fn(async () => ({ canceled: true, assets: [] })),
}));

jest.mock("expo-sharing", () => ({
  isAvailableAsync: jest.fn(async () => false),
  shareAsync: jest.fn(async () => {}),
}));

jest.mock("react-native-gesture-handler", () => {
  const mockReact = require("react");
  const { View } = require("react-native");
  const chainable = {
    minDistance: () => chainable,
    activeOffsetX: () => chainable,
    failOffsetY: () => chainable,
    onUpdate: () => chainable,
    onEnd: () => chainable,
  };
  return {
    GestureHandlerRootView: ({ children, ...props }: any) => mockReact.createElement(View, props, children),
    GestureDetector: ({ children }: any) => children,
    Gesture: {
      Pan: () => chainable,
    },
  };
});

jest.mock("react-native-reanimated", () => {
  const { View } = require("react-native");
  return {
    __esModule: true,
    default: { View },
    useSharedValue: (init: number) => ({ value: init }),
    useAnimatedStyle: () => ({}),
    withSpring: (val: number) => val,
    withTiming: (val: number, _cfg?: any, cb?: (done: boolean) => void) => {
      if (cb) cb(true);
      return val;
    },
    interpolate: (val: number) => val,
    runOnJS: (fn: Function) => fn,
  };
});

jest.mock("react-native-safe-area-context", () => {
  const mockReact = require("react");
  const { View } = require("react-native");
  return {
    SafeAreaProvider: ({ children }: any) => children,
    SafeAreaView: ({ children, ...props }: any) => mockReact.createElement(View, props, children),
  };
});

jest.mock("react-native-svg", () => {
  const mockReact = require("react");
  const { View } = require("react-native");
  const MockSvg = ({ children, ...props }: any) => mockReact.createElement(View, props, children);
  return {
    __esModule: true,
    default: MockSvg,
    Circle: MockSvg,
    Defs: MockSvg,
    LinearGradient: MockSvg,
    Path: MockSvg,
    Rect: MockSvg,
    Stop: MockSvg,
  };
});

jest.mock("react-native-qrcode-svg", () => {
  const mockReact = require("react");
  const { Text } = require("react-native");
  return function MockQRCode({ value }: { value: string }) {
    return mockReact.createElement(Text, { testID: "mock-qrcode" }, value);
  };
});
