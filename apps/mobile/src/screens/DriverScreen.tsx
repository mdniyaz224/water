import React, { Suspense, lazy, useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Dimensions,
  Linking,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Pressable } from "../components/SoftPressable";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { BottleVisuals } from "../components/BottleVisuals";
import { CustomerAvatar } from "../components/CustomerAvatar";

const PaymentQrModal = lazy(() =>
  import("../components/PaymentQrModal").then((m) => ({ default: m.PaymentQrModal }))
);
const WalkInModal = lazy(() =>
  import("../components/WalkInModal").then((m) => ({ default: m.WalkInModal }))
);
import {
  api,
  enqueueOfflineMutation,
  flushOfflineQueue,
  getOfflineQueueCount,
  readScreenCache,
  writeScreenCache,
} from "../services/api";
import { COLORS } from "../theme/colors";
import type { DeliveryCard, DriverRouteResponse, PaymentMode, Tenant } from "../types/app";

const SCREEN_WIDTH = Dimensions.get("window").width;
const SWIPE_THRESHOLD = 95;

interface Props {
  token: string;
}

interface UndoEntry {
  deliveryId: string;
  prevCard: DeliveryCard;
  isWalkin: boolean;
}

export function DriverScreen({ token }: Props) {
  const [loading, setLoading] = useState(true);
  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [cards, setCards] = useState<DeliveryCard[]>([]);
  const [paidToday, setPaidToday] = useState(0);
  const [routePlannedGallons, setRoutePlannedGallons] = useState(0);
  const [gallonsDelivered, setGallonsDelivered] = useState(0);
  const [vanStockRemaining, setVanStockRemaining] = useState(40);
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [toast, setToast] = useState("");
  const [qrVisible, setQrVisible] = useState(false);
  const [walkInVisible, setWalkInVisible] = useState(false);
  const [historyVisible, setHistoryVisible] = useState(false);
  const [rollingBackId, setRollingBackId] = useState<string | null>(null);
  const [cashBusy, setCashBusy] = useState(false);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);

  const cacheKey = `driver_route_${token.slice(-12)}`;
  const hasDataRef = React.useRef(false);

  const applyRouteData = useCallback((data: DriverRouteResponse) => {
    hasDataRef.current = true;
    setTenant(data.tenant);
    setCards(data.cards);
    setPaidToday(data.totalPaidToday);
    setRoutePlannedGallons(data.routePlannedGallons ?? 0);
    setGallonsDelivered(data.gallonsDelivered ?? 0);
    setVanStockRemaining(data.vanStockRemaining);
    setErrorMsg(null);
  }, []);

  const loadRoute = useCallback(async () => {
    try {
      const queueCount = await getOfflineQueueCount();
      if (queueCount > 0) {
        await flushOfflineQueue(token);
      }
      const [data, remainingCount] = await Promise.all([
        api.getDriverRoute(token),
        queueCount > 0 ? getOfflineQueueCount() : Promise.resolve(0),
      ]);
      setPendingSyncCount(remainingCount);
      applyRouteData(data);
      writeScreenCache(cacheKey, data);
    } catch (err) {
      setPendingSyncCount(await getOfflineQueueCount());
      if (!hasDataRef.current) {
        setErrorMsg(err instanceof Error ? err.message : "Failed to load route");
      }
    } finally {
      setLoading(false);
    }
  }, [token, cacheKey, applyRouteData]);

  useEffect(() => {
    let active = true;
    readScreenCache<DriverRouteResponse>(cacheKey).then((cached) => {
      if (active && cached) {
        applyRouteData(cached);
        setLoading(false);
      }
    });
    loadRoute();
    return () => {
      active = false;
    };
  }, [cacheKey]);

  const pendingCards = cards.filter((c) => c.delivery.status === "pending");
  const doneCards = cards.filter((c) => c.delivery.status !== "pending");
  const topCard = pendingCards[0] ?? null;

  function updateTopQty(delta: number, exact?: number) {
    if (!topCard) return;
    setCards((prev) =>
      prev.map((item) => {
        if (item.delivery.id !== topCard.delivery.id) return item;
        const nextQty =
          exact !== undefined ? exact : Math.max(1, Math.min(20, item.delivery.deliveredQty + delta));
        return {
          ...item,
          delivery: {
            ...item.delivery,
            deliveredQty: nextQty,
            emptyReturned: Math.min(item.delivery.emptyReturned, nextQty),
          },
        };
      })
    );
  }

  function updateTopEmpty(delta: number) {
    if (!topCard) return;
    setCards((prev) =>
      prev.map((item) => {
        if (item.delivery.id !== topCard.delivery.id) return item;
        return {
          ...item,
          delivery: {
            ...item.delivery,
            emptyReturned: Math.max(0, Math.min(20, item.delivery.emptyReturned + delta)),
          },
        };
      })
    );
  }

  const commitSwipe = useCallback(
    async (direction: "left" | "right") => {
      if (!topCard) return;
      const status = direction === "left" ? "delivered" : "skipped";
      const snapshot = { ...topCard, delivery: { ...topCard.delivery } };
      const clientTxId = `swipe-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

      setUndoStack((prev) => [...prev, { deliveryId: topCard.delivery.id, prevCard: snapshot, isWalkin: false }]);
      setCards((prev) =>
        prev.map((c) =>
          c.delivery.id === topCard.delivery.id
            ? { ...c, delivery: { ...c.delivery, status } }
            : c
        )
      );
      if (status === "delivered") {
        setGallonsDelivered((g) => g + topCard.delivery.deliveredQty);
        setVanStockRemaining((v) => Math.max(0, v - topCard.delivery.deliveredQty));
        setToast(`✓ Delivered ${topCard.delivery.deliveredQty} gal to ${topCard.customer?.name ?? "Customer"}`);
      } else {
        setToast(`✕ Skipped ${topCard.customer?.name ?? "Customer"}`);
      }

      translateX.value = 0;
      translateY.value = 0;

      const payload = {
        deliveryId: topCard.delivery.id,
        status: status as "delivered" | "skipped",
        deliveredQty: topCard.delivery.deliveredQty,
        emptyReturned: topCard.delivery.emptyReturned,
        clientTxId,
      };
      try {
        await api.swipeDelivery(token, payload);
      } catch {
        await enqueueOfflineMutation({ path: "/api/v1/driver/swipe", method: "POST", body: payload });
      }
    },
    [topCard, token, translateX, translateY]
  );

  function triggerButtonSwipe(direction: "left" | "right") {
    if (!topCard) return;
    const targetX = direction === "left" ? -SCREEN_WIDTH * 1.2 : SCREEN_WIDTH * 1.2;
    translateX.value = withTiming(targetX, { duration: 150 }, (finished) => {
      if (finished) runOnJS(commitSwipe)(direction);
    });
  }

  async function handleRollback() {
    const last = undoStack[undoStack.length - 1];
    if (!last || rollingBackId) return;
    setRollingBackId(last.deliveryId);
    setUndoStack((prev) => prev.slice(0, -1));

    try {
      if (last.isWalkin) {
        setCards((prev) => prev.filter((c) => c.delivery.id !== last.deliveryId));
        setVanStockRemaining((v) => v + last.prevCard.delivery.deliveredQty);
        setToast("↺ Rolled back Walk-In sale");
      } else {
        setCards((prev) => {
          const rest = prev.filter((c) => c.delivery.id !== last.deliveryId);
          return [last.prevCard, ...rest];
        });
        setToast(`↺ Rolled back ${last.prevCard.customer?.name ?? "stop"}`);
      }

      try {
        await api.rollbackDelivery(token, last.deliveryId);
        await loadRoute();
      } catch {
        await enqueueOfflineMutation({
          path: "/api/v1/driver/rollback",
          method: "POST",
          body: { deliveryId: last.deliveryId },
        });
      }
    } finally {
      setRollingBackId(null);
    }
  }

  async function handleConfirmPayment(params: {
    customerId: string;
    deliveryId?: string;
    mode: PaymentMode;
    amount: number;
  }) {
    const clientTxId = `pay-${Date.now()}`;
    setPaidToday((p) => p + params.amount);
    setCards((prev) =>
      prev.map((c) => (c.customer?.id === params.customerId ? { ...c, paidToday: true } : c))
    );
    setToast(`✅ Paid ₹${params.amount} · Synced to Dashboard!`);

    try {
      await api.recordPayment(token, { ...params, clientTxId });
    } catch {
      await enqueueOfflineMutation({
        path: "/api/v1/driver/payment",
        method: "POST",
        body: { ...params, clientTxId },
      });
    }
  }

  async function handleWalkInComplete(params: {
    qty: number;
    hasJarDeposit: boolean;
    paymentMode: "walkin_cash" | "walkin_qr";
    spot?: string;
  }) {
    if (!tenant) return;
    const total = params.qty * tenant.pricePerGallon + (params.hasJarDeposit ? tenant.jarDepositAmount : 0);
    const clientTxId = `walkin-${Date.now()}`;
    setVanStockRemaining((v) => Math.max(0, v - params.qty));
    setGallonsDelivered((g) => g + params.qty);
    setPaidToday((p) => p + total);
    setToast(`🚶 Walk-In Sold: ${params.qty} Gal · ₹${total}`);

    try {
      await api.createWalkIn(token, { ...params, clientTxId });
      await loadRoute();
    } catch {
      await enqueueOfflineMutation({
        path: "/api/v1/driver/walkin",
        method: "POST",
        body: { ...params, clientTxId },
      });
    }
  }

  async function handleQuickCash() {
    if (!topCard?.customer || !tenant || topCard.paidToday || cashBusy) return;
    const cust = topCard.customer;
    const qty = topCard.delivery.deliveredQty;
    const amount =
      cust.billingType === "monthly"
        ? Math.max(cust.monthlyGallonsDue, qty) * tenant.pricePerGallon
        : qty * tenant.pricePerGallon;
    const mode: PaymentMode = cust.billingType === "monthly" ? "monthly_cash" : "daily_cash";
    setCashBusy(true);
    try {
      await handleConfirmPayment({
        customerId: cust.id,
        deliveryId: topCard.delivery.id,
        mode,
        amount,
      });
    } finally {
      setCashBusy(false);
    }
  }

  const panGesture = Gesture.Pan()
    .minDistance(14)
    .activeOffsetX([-16, 16])
    .failOffsetY([-14, 14])
    .onUpdate((e) => {
      translateX.value = e.translationX;
      translateY.value = e.translationY * 0.12;
    })
    .onEnd((e) => {
      if (e.translationX < -SWIPE_THRESHOLD) {
        translateX.value = withTiming(-SCREEN_WIDTH * 1.2, { duration: 150 }, (done) => {
          if (done) runOnJS(commitSwipe)("left");
        });
      } else if (e.translationX > SWIPE_THRESHOLD) {
        translateX.value = withTiming(SCREEN_WIDTH * 1.2, { duration: 150 }, (done) => {
          if (done) runOnJS(commitSwipe)("right");
        });
      } else {
        translateX.value = withSpring(0, { damping: 18, stiffness: 180 });
        translateY.value = withSpring(0, { damping: 18, stiffness: 180 });
      }
    });

  const animatedCardStyle = useAnimatedStyle(() => {
    const rotate = interpolate(translateX.value, [-250, 0, 250], [-14, 0, 14]);
    return {
      transform: [
        { translateX: translateX.value },
        { translateY: translateY.value },
        { rotate: `${rotate}deg` },
      ],
    };
  });

  const backCardAnimatedStyle = useAnimatedStyle(() => {
    const dragProgress = Math.min(1, Math.abs(translateX.value) / 140);
    return {
      transform: [
        { scale: 0.95 + dragProgress * 0.05 },
        { translateY: 8 - dragProgress * 8 },
      ],
      opacity: 0.75 + dragProgress * 0.25,
    };
  });

  const leftStampStyle = useAnimatedStyle(() => ({
    opacity: interpolate(translateX.value, [-110, -20, 0], [1, 0.2, 0]),
  }));

  const rightStampStyle = useAnimatedStyle(() => ({
    opacity: interpolate(translateX.value, [0, 20, 110], [0, 0.2, 1]),
  }));

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={COLORS.ocean} />
      </View>
    );
  }

  if (errorMsg || !tenant) {
    return (
      <View style={styles.centered}>
        <Text style={styles.errTitle}>{errorMsg || "Unable to load driver route"}</Text>
        <Pressable onPress={loadRoute} style={styles.retryBtn}>
          <Text style={styles.retryText}>Retry</Text>
        </Pressable>
      </View>
    );
  }

  const price = topCard ? topCard.delivery.deliveredQty * tenant.pricePerGallon : 0;

  return (
    <View style={styles.container}>
      {/* Unified Driver Summary Strip */}
      <View style={styles.statusBar}>
        <View style={styles.statusLeft}>
          <View style={styles.stockPill}>
            <Text style={styles.stockText}>
              🚚 {routePlannedGallons > 0 ? `${gallonsDelivered}/${routePlannedGallons}` : gallonsDelivered} Gal
            </Text>
          </View>
          <View style={styles.paidPill}>
            <Text style={styles.paidPillText}>₹{paidToday}</Text>
          </View>
        </View>
        <View style={styles.statusRight}>
          {pendingSyncCount > 0 && (
            <Pressable onPress={loadRoute} style={styles.syncPill}>
              <Text style={styles.syncPillText}>⏳ {pendingSyncCount}</Text>
            </Pressable>
          )}
          <View style={styles.leftPill}>
            <Text style={styles.leftPillText}>{pendingCards.length} Left</Text>
          </View>
          <Pressable onPress={() => setHistoryVisible(true)} style={styles.donePill}>
            <Text style={styles.undoTopText}>Done ({doneCards.length})</Text>
          </Pressable>
        </View>
      </View>

      {/* Tinder Card Deck Stage */}
      <View style={styles.deckStage}>
        {pendingCards.length === 0 ? (
          <View style={styles.emptyDeck}>
            <Text style={styles.emptyIcon}>✓</Text>
            <Text style={styles.emptyTitle}>All Route Stops Done!</Text>
            <Text style={styles.emptySub}>
              Tap 🚶 + WALK-IN for street buyers or ↺ Undo if needed.
            </Text>
          </View>
        ) : (
          pendingCards
            .slice(0, 2)
            .reverse()
            .map((cardItem, idx, arr) => {
              const isTop = idx === arr.length - 1;
              const cust = cardItem.customer;
              if (!cust) return null;

              const cardContent = (
                <View style={[styles.card, !isTop && styles.backCard]}>
                  {isTop && (
                    <>
                      <Animated.View style={[styles.stampLeft, leftStampStyle]}>
                        <Text style={styles.stampText}>✓ DELIVERED</Text>
                      </Animated.View>
                      <Animated.View style={[styles.stampRight, rightStampStyle]}>
                        <Text style={styles.stampText}>✕ NOT DONE</Text>
                      </Animated.View>
                    </>
                  )}

                  {/* Hero Customer Photo */}
                  <View style={styles.photoWrap}>
                    <CustomerAvatar photoUrl={cust.photoUrl} fill borderRadius={0} />
                    <View style={styles.photoTopActions}>
                      <Pressable
                        onPress={() => setQrVisible(true)}
                        style={[
                          styles.payBadge,
                          { backgroundColor: cardItem.paidToday ? COLORS.emerald : COLORS.royalBlue },
                        ]}
                      >
                        <Text style={styles.payBadgeText}>
                          {cardItem.paidToday
                            ? "✅ Paid"
                            : cust.billingType === "monthly"
                              ? `📅 Month ₹${Math.max(cust.monthlyGallonsDue, cardItem.delivery.deliveredQty) * tenant.pricePerGallon}`
                              : `💵 Daily ₹${cardItem.delivery.deliveredQty * tenant.pricePerGallon}`}
                        </Text>
                      </Pressable>

                      <View style={styles.circleActions}>
                        <Pressable
                          onPress={async () => {
                            const Speech = await import("expo-speech");
                            Speech.speak(
                              `${cust.name}. ${cardItem.delivery.deliveredQty} water gallons. ${cust.address}. ${cust.landmark}`
                            );
                          }}
                          style={[styles.circleBtn, { backgroundColor: COLORS.ocean }]}
                        >
                          <Text style={styles.circleEmoji}>🔊</Text>
                        </Pressable>
                        <Pressable
                          onPress={() => Linking.openURL(`tel:${cust.phone}`)}
                          style={[styles.circleBtn, { backgroundColor: COLORS.emerald }]}
                        >
                          <Text style={styles.circleEmoji}>📞</Text>
                        </Pressable>
                      </View>
                    </View>

                    <View style={styles.nameOverlay}>
                      <Text style={styles.custName} numberOfLines={1}>
                        {cust.name}
                      </Text>
                    </View>
                  </View>

                  {/* Address + Landmark + Google Maps Deep Link */}
                  <View style={styles.addrBox}>
                    <View style={styles.addrLeft}>
                      <Text style={styles.addrPin}>📍</Text>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.addrText} numberOfLines={2}>
                          {cust.address}
                        </Text>
                        <Text style={styles.landmarkText} numberOfLines={1}>
                          {cust.landmark}
                        </Text>
                      </View>
                    </View>
                    <Pressable
                      onPress={() =>
                        Linking.openURL(
                          `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                            cust.address
                          )}`
                        )
                      }
                      style={styles.mapBtn}
                    >
                      <Text style={styles.mapBtnText}>🗺️ Go</Text>
                    </Pressable>
                  </View>

                  {/* Bottle & Empty Jar Controls */}
                  <View style={styles.qtySection}>
                    <View style={styles.bottleRow}>
                      <BottleVisuals count={cardItem.delivery.deliveredQty} />
                      <View style={styles.stepperBtns}>
                        <Pressable
                          onPress={() => updateTopQty(-1)}
                          style={[styles.stepBtn, { backgroundColor: COLORS.crimsonSoft }]}
                        >
                          <Text style={[styles.stepChar, { color: COLORS.crimson }]}>−</Text>
                        </Pressable>
                        <Text style={styles.qtyNum}>{cardItem.delivery.deliveredQty}</Text>
                        <Pressable
                          onPress={() => updateTopQty(1)}
                          style={[styles.stepBtn, { backgroundColor: COLORS.emeraldSoft }]}
                        >
                          <Text style={[styles.stepChar, { color: COLORS.emerald }]}>+</Text>
                        </Pressable>
                      </View>
                    </View>

                    <View style={styles.emptyJarRow}>
                      <Text style={styles.emptyJarLabel}>♻ Empty Jars Back</Text>
                      <View style={styles.emptyJarCtrls}>
                        <Pressable onPress={() => updateTopEmpty(-1)} style={styles.miniBtn}>
                          <Text style={styles.miniBtnText}>−</Text>
                        </Pressable>
                        <Text style={styles.emptyJarNum}>{cardItem.delivery.emptyReturned}</Text>
                        <Pressable onPress={() => updateTopEmpty(1)} style={styles.miniBtn}>
                          <Text style={styles.miniBtnText}>+</Text>
                        </Pressable>
                      </View>
                    </View>
                  </View>
                </View>
              );

              if (!isTop) {
                return (
                  <Animated.View key={cardItem.delivery.id} style={[styles.cardWrapper, backCardAnimatedStyle]} pointerEvents="none">
                    {cardContent}
                  </Animated.View>
                );
              }

              return (
                <GestureDetector key={cardItem.delivery.id} gesture={panGesture}>
                  <Animated.View style={[styles.cardWrapper, animatedCardStyle]}>
                    {cardContent}
                  </Animated.View>
                </GestureDetector>
              );
            })
        )}
      </View>

      {/* Driver Bottom Action Bar */}
      <View style={styles.bottomBar}>
        <View style={styles.payWalkRow}>
          <Pressable
            disabled={!topCard || topCard.paidToday || cashBusy}
            onPress={handleQuickCash}
            style={[
              styles.cashActionBtn,
              {
                opacity: !topCard || topCard.paidToday || cashBusy ? 0.5 : 1,
              },
            ]}
          >
            {cashBusy ? (
              <ActivityIndicator size="small" color={COLORS.white} />
            ) : (
              <Text style={styles.payActionText} numberOfLines={1}>
                {topCard?.paidToday ? "✅ Paid" : `💵 Cash`}
              </Text>
            )}
          </Pressable>
          <Pressable
            disabled={!topCard}
            onPress={() => setQrVisible(true)}
            style={[
              styles.payActionBtn,
              {
                backgroundColor: topCard?.paidToday ? COLORS.emerald : COLORS.royalBlue,
                opacity: topCard ? 1 : 0.45,
              },
            ]}
          >
            <Text style={styles.payActionText} numberOfLines={1}>
              {topCard
                ? topCard.paidToday
                  ? `✅ ₹${price}`
                  : `💳 QR · ₹${price}`
                : "💳 Pay QR"}
            </Text>
          </Pressable>
          <Pressable onPress={() => setWalkInVisible(true)} style={styles.walkInBtn}>
            <Text style={styles.walkInText}>🚶 + Walk-In</Text>
          </Pressable>
          <Pressable
            disabled={!undoStack.length || Boolean(rollingBackId)}
            onPress={handleRollback}
            style={[styles.undoBtn, { opacity: undoStack.length && !rollingBackId ? 1 : 0.35 }]}
          >
            {rollingBackId ? (
              <ActivityIndicator size="small" color={COLORS.white} />
            ) : (
              <Text style={styles.undoBtnText}>↺</Text>
            )}
          </Pressable>
        </View>

        <View style={styles.swipeBtnsRow}>
          <Pressable
            disabled={!topCard}
            onPress={() => triggerButtonSwipe("left")}
            style={[styles.swipeBtn, { backgroundColor: COLORS.emerald, opacity: topCard ? 1 : 0.45 }]}
          >
            <Text style={styles.swipeBtnText}>✓ Delivered</Text>
          </Pressable>
          <Pressable
            disabled={!topCard}
            onPress={() => triggerButtonSwipe("right")}
            style={[styles.swipeBtn, { backgroundColor: COLORS.crimson, opacity: topCard ? 1 : 0.45 }]}
          >
            <Text style={styles.swipeBtnText}>✕ Skip</Text>
          </Pressable>
        </View>

        {Boolean(toast) && (
          <Text style={styles.toast} numberOfLines={1}>
            {toast}
          </Text>
        )}
      </View>

      {qrVisible && (
        <Suspense fallback={null}>
          <PaymentQrModal
            visible={qrVisible}
            tenant={tenant}
            customer={topCard?.customer ?? null}
            delivery={topCard?.delivery ?? null}
            paidToday={Boolean(topCard?.paidToday)}
            onClose={() => setQrVisible(false)}
            onConfirmPaid={handleConfirmPayment}
          />
        </Suspense>
      )}

      {walkInVisible && (
        <Suspense fallback={null}>
          <WalkInModal
            visible={walkInVisible}
            tenant={tenant}
            onClose={() => setWalkInVisible(false)}
            onComplete={handleWalkInComplete}
          />
        </Suspense>
      )}

      {/* Completed Stops & Walk-In History Modal (Undo any item) */}
      <Modal
        visible={historyVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setHistoryVisible(false)}
      >
        <View style={styles.histBackdrop}>
          <View style={styles.histSheet}>
            <View style={styles.histHeader}>
              <Text style={styles.histTitle}>📋 Completed Today ({doneCards.length})</Text>
              <Pressable onPress={() => setHistoryVisible(false)} style={styles.histClose}>
                <Text style={styles.histCloseText}>✕</Text>
              </Pressable>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8, paddingBottom: 12 }}>
              {doneCards.length === 0 ? (
                <Text style={styles.histEmpty}>No deliveries or walk-ins recorded yet today.</Text>
              ) : (
                doneCards.map((item) => (
                  <View key={item.delivery.id} style={styles.histRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.histName}>
                        {item.delivery.isWalkin
                          ? `🚶 Walk-In · ${item.delivery.walkinSpot ?? "Street"}`
                          : item.customer?.name ?? "Customer"}
                      </Text>
                      <Text style={styles.histMeta}>
                        {item.delivery.status === "delivered" ? "✓ Delivered" : "✕ Skipped"} ·{" "}
                        {item.delivery.deliveredQty} gal
                      </Text>
                    </View>
                    <Pressable
                      disabled={rollingBackId === item.delivery.id}
                      onPress={async () => {
                        setRollingBackId(item.delivery.id);
                        try {
                          await api.rollbackDelivery(token, item.delivery.id);
                          await loadRoute();
                          setToast("↺ Rolled back stop to deck");
                        } finally {
                          setRollingBackId(null);
                        }
                      }}
                      style={[styles.histUndoBtn, rollingBackId === item.delivery.id && { opacity: 0.65 }]}
                    >
                      {rollingBackId === item.delivery.id ? (
                        <ActivityIndicator size="small" color={COLORS.white} />
                      ) : (
                        <Text style={styles.histUndoText}>↺ Undo</Text>
                      )}
                    </Pressable>
                  </View>
                ))
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  centered: { flex: 1, justifyContent: "center", alignItems: "center", padding: 24, gap: 12 },
  errTitle: { fontSize: 15, fontWeight: "700", color: COLORS.crimson, textAlign: "center" },
  retryBtn: { backgroundColor: COLORS.ocean, paddingHorizontal: 20, paddingVertical: 10, borderRadius: 12 },
  retryText: { color: COLORS.white, fontWeight: "800" },
  statusBar: {
    backgroundColor: COLORS.card,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: 1,
    borderColor: COLORS.border,
  },
  statusLeft: { flexDirection: "row", alignItems: "center", gap: 6 },
  statusRight: { flexDirection: "row", alignItems: "center", gap: 6 },
  stockPill: {
    backgroundColor: COLORS.aquaSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 99,
  },
  stockText: { color: COLORS.navyDark, fontSize: 12, fontWeight: "800" },
  paidPill: { backgroundColor: COLORS.emeraldSoft, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 99 },
  paidPillText: { color: COLORS.emerald, fontSize: 12, fontWeight: "900" },
  syncPill: { backgroundColor: COLORS.amberSoft, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 99 },
  syncPillText: { color: "#92400E", fontSize: 11, fontWeight: "800" },
  leftPill: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 99,
  },
  leftPillText: { color: COLORS.ocean, fontSize: 12, fontWeight: "800" },
  donePill: { backgroundColor: COLORS.navy, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 99 },
  undoTopText: { color: COLORS.white, fontSize: 12, fontWeight: "800" },
  deckStage: { flex: 1, marginHorizontal: 12, marginTop: 10, marginBottom: 8, position: "relative" },
  cardWrapper: { ...StyleSheet.absoluteFill },
  card: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: "hidden",
  },
  backCard: { transform: [{ scale: 0.96 }, { translateY: 8 }], opacity: 0.75 },
  stampLeft: {
    position: "absolute",
    top: 18,
    left: 14,
    zIndex: 20,
    backgroundColor: COLORS.emerald,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    transform: [{ rotate: "-12deg" }],
  },
  stampRight: {
    position: "absolute",
    top: 18,
    right: 14,
    zIndex: 20,
    backgroundColor: COLORS.crimson,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    transform: [{ rotate: "12deg" }],
  },
  stampText: { color: COLORS.white, fontWeight: "900", fontSize: 14 },
  photoWrap: {
    flex: 1,
    minHeight: 200,
    position: "relative",
    backgroundColor: "#E2E8F0",
  },
  photoTopActions: {
    position: "absolute",
    top: 12,
    left: 12,
    right: 12,
    zIndex: 10,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  payBadge: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 99 },
  payBadgeText: { color: COLORS.white, fontSize: 12, fontWeight: "800" },
  circleActions: { flexDirection: "row", gap: 6 },
  circleBtn: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  circleEmoji: { fontSize: 15 },
  nameOverlay: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: "rgba(15, 23, 42, 0.72)",
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  custName: { color: COLORS.white, fontSize: 19, fontWeight: "900" },
  addrBox: {
    marginHorizontal: 12,
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 16,
    backgroundColor: COLORS.aquaSoft,
    borderWidth: 1,
    borderColor: "#BAE6FD",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  addrLeft: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8 },
  addrPin: { fontSize: 16 },
  addrText: { fontSize: 13, fontWeight: "800", color: COLORS.navyDark },
  landmarkText: { fontSize: 12, fontWeight: "700", color: COLORS.ocean, marginTop: 1 },
  mapBtn: { backgroundColor: COLORS.amber, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 12 },
  mapBtnText: { color: COLORS.white, fontSize: 12, fontWeight: "800" },
  qtySection: { paddingHorizontal: 12, paddingTop: 10, paddingBottom: 12, gap: 8 },
  bottleRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: COLORS.bg,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  stepperBtns: { flexDirection: "row", alignItems: "center", gap: 8 },
  stepBtn: { width: 36, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  stepChar: { fontSize: 18, fontWeight: "900" },
  qtyNum: { fontSize: 18, fontWeight: "900", minWidth: 24, textAlign: "center", color: COLORS.text },
  emptyJarRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: COLORS.amberSoft,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 14,
  },
  emptyJarLabel: { fontSize: 12, fontWeight: "800", color: "#92400E" },
  emptyJarCtrls: { flexDirection: "row", alignItems: "center", gap: 8 },
  miniBtn: {
    width: 30,
    height: 30,
    borderRadius: 9,
    backgroundColor: COLORS.white,
    alignItems: "center",
    justifyContent: "center",
  },
  miniBtnText: { fontWeight: "900", fontSize: 15, color: COLORS.text },
  emptyJarNum: { fontWeight: "900", fontSize: 15, minWidth: 20, textAlign: "center", color: COLORS.text },
  emptyDeck: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderRadius: 24,
    borderWidth: 2,
    borderStyle: "dashed",
    borderColor: COLORS.emerald,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    gap: 8,
  },
  emptyIcon: { fontSize: 34, color: COLORS.emerald, fontWeight: "900" },
  emptyTitle: { fontSize: 18, fontWeight: "900", color: COLORS.text },
  emptySub: { fontSize: 12, color: COLORS.muted, textAlign: "center" },
  bottomBar: {
    backgroundColor: COLORS.card,
    borderTopWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  payWalkRow: { flexDirection: "row", gap: 6 },
  cashActionBtn: {
    backgroundColor: COLORS.emerald,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  payActionBtn: { flex: 1, paddingVertical: 10, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  payActionText: { color: COLORS.white, fontSize: 13, fontWeight: "800" },
  walkInBtn: { backgroundColor: COLORS.amber, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, justifyContent: "center" },
  walkInText: { color: COLORS.white, fontSize: 13, fontWeight: "800" },
  swipeBtnsRow: { flexDirection: "row", gap: 8 },
  swipeBtn: { flex: 1, paddingVertical: 12, borderRadius: 14, alignItems: "center" },
  swipeBtnText: { color: COLORS.white, fontSize: 14, fontWeight: "800" },
  undoBtn: {
    width: 44,
    backgroundColor: COLORS.navy,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  undoBtnText: { color: COLORS.white, fontSize: 18, fontWeight: "900" },
  toast: { textAlign: "center", fontSize: 12, color: COLORS.muted, fontWeight: "600" },
  histBackdrop: { flex: 1, backgroundColor: "rgba(15,23,42,0.7)", justifyContent: "flex-end" },
  histSheet: {
    backgroundColor: COLORS.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 16,
    maxHeight: "70%",
    gap: 12,
  },
  histHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  histTitle: { fontSize: 16, fontWeight: "900", color: COLORS.text },
  histClose: { backgroundColor: COLORS.bg, width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  histCloseText: { fontWeight: "800", color: COLORS.text },
  histEmpty: { textAlign: "center", color: COLORS.muted, paddingVertical: 20, fontSize: 13 },
  histRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.bg,
    padding: 12,
    borderRadius: 14,
    gap: 10,
  },
  histName: { fontSize: 13, fontWeight: "800", color: COLORS.text },
  histMeta: { fontSize: 12, color: COLORS.muted, marginTop: 2 },
  histUndoBtn: { backgroundColor: COLORS.navy, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10 },
  histUndoText: { color: COLORS.white, fontSize: 12, fontWeight: "800" },
});
