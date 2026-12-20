// Offline Area Pack — the pre-trip screen (Field-Trip Readiness F1).
//
// Before leaving signal for somewhere like Cal Madow, a geologist opens this for
// their mission area and pulls the map backdrop onto the phone. The geology
// (units, faults, occurrences, terrain) is already offline in the bundled pack;
// what this fetches is the raster backdrop that opportunistic caching would
// otherwise only fill in for ground already walked over. All the maths and
// orchestration live in lib/geo/offlineAreaPack.ts — this screen is just its face.
//
// The area box arrives as query params w,s,e,n (west,south,east,north). The
// caller (a mission/area screen) passes its area bounds; a saved manifest keyed
// by those bounds lets the screen come back up showing "Ready offline".
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View, Text, ScrollView, StyleSheet, Pressable, Alert } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { colors, spacing, radius, type as t } from "../../lib/theme";
import { Card } from "../../components/ui/Card";
import { Button } from "../../components/ui/Button";
import { SectionLabel } from "../../components/ui/SectionLabel";
import { EmptyState } from "../../components/ui/EmptyState";
import { ProgressChecklist, type ProgressStep } from "../../components/ui/ProgressChecklist";
import {
  planAreaPack,
  downloadAreaPack,
  formatPackBytes,
  type Bbox,
  type AreaPackProgress,
  type AreaPackManifest,
} from "../../lib/geo/offlineAreaPack";

type DetailKey = "overview" | "standard" | "detailed";
const DETAIL: { key: DetailKey; maxZoom: number; en: string; so: string }[] = [
  { key: "overview", maxZoom: 12, en: "Overview", so: "Guud" },
  { key: "standard", maxZoom: 14, en: "Standard", so: "Caadi" },
  { key: "detailed", maxZoom: 16, en: "Detailed", so: "Faahfaahsan" },
];

type Phase = "idle" | "downloading" | "done";

export default function OfflineAreaScreen() {
  const { w, s, e, n, label, packVersion } = useLocalSearchParams<{
    w?: string; s?: string; e?: string; n?: string; label?: string; packVersion?: string;
  }>();
  const { i18n } = useTranslation();
  const so = i18n.language === "so";
  const insets = useSafeAreaInsets();

  const bbox = useMemo<Bbox | null>(() => {
    const nums = [w, s, e, n].map((v) => Number(v));
    if (nums.some((x) => !Number.isFinite(x))) return null;
    const [bw, bs, be, bn] = nums;
    if (be <= bw || bn <= bs) return null; // zero-area or reversed box
    return [bw, bs, be, bn];
  }, [w, s, e, n]);

  const [detail, setDetail] = useState<DetailKey>("standard");
  const [phase, setPhase] = useState<Phase>("idle");
  const [progress, setProgress] = useState<AreaPackProgress | null>(null);
  const [saved, setSaved] = useState<AreaPackManifest | null>(null);
  const signalRef = useRef<{ cancelled: boolean }>({ cancelled: false });

  const maxZoom = DETAIL.find((d) => d.key === detail)!.maxZoom;
  const plan = useMemo(() => (bbox ? planAreaPack(bbox, { maxZoom }) : null), [bbox, maxZoom]);

  const storageKey = useMemo(
    () => (bbox ? `offlineAreaPack:${bbox.map((x) => x.toFixed(3)).join(",")}` : null),
    [bbox],
  );

  // Come back up showing a previously downloaded pack for this exact box.
  useEffect(() => {
    if (!storageKey) return;
    let live = true;
    AsyncStorage.getItem(storageKey)
      .then((v) => {
        if (live && v) setSaved(JSON.parse(v) as AreaPackManifest);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [storageKey]);

  const start = useCallback(async () => {
    if (!plan || !storageKey) return;
    signalRef.current = { cancelled: false };
    setPhase("downloading");
    setProgress(null);
    try {
      const manifest = await downloadAreaPack(plan, {
        signal: signalRef.current,
        packVersion: packVersion ?? undefined,
        onProgress: setProgress,
      });
      await AsyncStorage.setItem(storageKey, JSON.stringify(manifest)).catch(() => {});
      setSaved(manifest);
      setPhase("done");
    } catch (err) {
      setPhase("idle");
      Alert.alert(so ? "Khalad" : "Error", (err as Error).message);
    }
  }, [plan, storageKey, packVersion, so]);

  const cancel = useCallback(() => {
    signalRef.current.cancelled = true;
  }, []);

  if (!bbox || !plan) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top + spacing.lg }]}>
        <EmptyState
          icon="map-outline"
          title={so ? "Aag lama dooran" : "No area selected"}
          hint={
            so
              ? "Fur shaashaddan iyadoo mission ama aag la doortay si aad offline ugu diyaariso."
              : "Open this from a mission or area so there is a region to prepare for offline."
          }
        />
      </View>
    );
  }

  const pct = progress ? Math.round((progress.tilesWritten / Math.max(1, progress.totalTiles)) * 100) : 0;
  const steps: ProgressStep[] = [
    {
      key: "geology",
      label: so ? "Pack-ga juqraafi (horey u jira)" : "Geology pack (already on device)",
      done: true,
      active: false,
    },
    {
      key: "tiles",
      label: so ? "Khariidadda raster" : "Map backdrop tiles",
      done: phase === "done",
      active: phase === "downloading",
    },
  ];

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={{ padding: spacing.lg, paddingTop: insets.top + spacing.lg, paddingBottom: insets.bottom + spacing.xl }}
    >
      <Text style={t.title}>{so ? "Diyaari aagga offline" : "Prepare area for offline"}</Text>
      {!!label && <Text style={[t.body, { marginTop: 4 }]}>{label}</Text>}
      <Text style={[t.bodySmall, { marginTop: spacing.sm }]}>
        {so
          ? "Cilmiga juqraafi horey buu u jiraa taleefanka. Tani waxay soo dejinaysaa khariidadda sawirka ee aaggan si ay u shaqeyso signal la'aan."
          : "The geology is already on your phone. This downloads the map imagery for this area so it works with no signal."}
      </Text>

      {saved && (
        <Card accent style={{ marginTop: spacing.lg }}>
          <View style={styles.readyRow}>
            <Ionicons name="checkmark-circle" size={20} color={colors.success} />
            <Text style={[t.subheading, { marginLeft: 8 }]}>{so ? "Diyaar offline" : "Ready offline"}</Text>
          </View>
          <Text style={[t.bodySmall, { marginTop: 4 }]}>
            {formatPackBytes(saved.estBytes)} · {saved.tilesWritten.toLocaleString()} {so ? "tiles" : "tiles"}
            {saved.packVersion ? ` · pack ${saved.packVersion}` : ""}
          </Text>
          <Text style={t.caption}>{new Date(saved.completedAt).toLocaleString()}</Text>
        </Card>
      )}

      <SectionLabel>{so ? "Heerka faahfaahinta" : "Detail level"}</SectionLabel>
      <View style={styles.chips}>
        {DETAIL.map((d) => {
          const active = d.key === detail;
          return (
            <Pressable
              key={d.key}
              onPress={() => {
                if (phase === "downloading") return;
                setDetail(d.key);
                setPhase("idle");
              }}
              disabled={phase === "downloading"}
              style={[styles.chip, active && styles.chipActive]}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{so ? d.so : d.en}</Text>
              <Text style={[t.caption, active && { color: colors.gold }]}>z{d.maxZoom}</Text>
            </Pressable>
          );
        })}
      </View>

      <Card style={{ marginTop: spacing.md }}>
        <View style={styles.statRow}>
          <Text style={t.body}>{so ? "Cabbirka la qiyaasay" : "Estimated size"}</Text>
          <Text style={[t.subheading, plan.exceedsBudget && { color: colors.danger }]}>
            {formatPackBytes(plan.estBytes)}
          </Text>
        </View>
        <View style={styles.statRow}>
          <Text style={t.body}>{so ? "Tirada tiles" : "Tiles"}</Text>
          <Text style={t.subheading}>{plan.totalTiles.toLocaleString()}</Text>
        </View>
        {plan.exceedsBudget && (
          <Text style={[t.bodySmall, { color: colors.danger, marginTop: spacing.sm }]}>
            {so
              ? `Ka weyn kaydka la ogolyahay (${formatPackBytes(plan.budgetBytes)}). Dooro heer ka yar ama aag yar.`
              : `Larger than the cache budget (${formatPackBytes(plan.budgetBytes)}). Pick a lower detail or a smaller area.`}
          </Text>
        )}
      </Card>

      {phase !== "idle" && (
        <Card style={{ marginTop: spacing.md }}>
          <ProgressChecklist steps={steps} />
          {phase === "downloading" && progress && (
            <>
              <View style={styles.barTrack}>
                <View style={[styles.barFill, { width: `${pct}%` }]} />
              </View>
              <Text style={[t.bodySmall, { marginTop: 6 }]}>
                {pct}% · {progress.tilesWritten.toLocaleString()}/{progress.totalTiles.toLocaleString()} ·{" "}
                {formatPackBytes(progress.bytesWritten)}
              </Text>
            </>
          )}
        </Card>
      )}

      <View style={{ marginTop: spacing.lg }}>
        {phase === "downloading" ? (
          <Button title={so ? "Jooji" : "Cancel"} variant="danger" onPress={cancel} />
        ) : (
          <Button
            title={
              saved
                ? so ? "Dib u cusboonaysii" : "Refresh pack"
                : so ? "Soo degso aagga" : "Download area"
            }
            variant="primary"
            onPress={start}
            disabled={plan.exceedsBudget}
            icon={<Ionicons name="cloud-download-outline" size={18} color="#0B0B0C" />}
          />
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  readyRow: { flexDirection: "row", alignItems: "center" },
  chips: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.xs },
  chip: {
    flex: 1,
    alignItems: "center",
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceAlt,
  },
  chipActive: { borderColor: colors.goldBorder, backgroundColor: colors.goldSoft },
  chipText: { ...t.body, color: colors.text, fontWeight: "700" },
  chipTextActive: { color: colors.gold },
  statRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 4 },
  barTrack: { height: 8, borderRadius: 4, backgroundColor: colors.surfaceSunken, marginTop: spacing.md, overflow: "hidden" },
  barFill: { height: 8, borderRadius: 4, backgroundColor: colors.gold },
});
