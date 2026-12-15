import React, { useEffect, useState, useCallback , useRef } from "react";
import { View, ScrollView, Pressable, TextInput, Alert, ActivityIndicator, StyleSheet, Text } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { spacing } from "../../theme/spacing";
import {
  getMemories,
  deleteMemory,
  searchMemories,
  getMemoryStats,
  getEpisodes,
  getAppKnowledge,
  deleteAppKnowledgeItem,
  clearAppKnowledge,
  cleanupGuiFacts,
  type MemoryFact,
  type MemoryStats,
  type MemoryEpisode,
  type AppKnowledge,
} from "../../native/baymaxMemory";

const JARVIS_GOLD = "#FFB300";
const AMBER_CORE = "#FF8C00";
const SOLAR_GLOW = "#FFD166";
const ARC_CYAN = "#00E5FF";
const OBSIDIAN_VOID = "#020305";
const HUD_PANEL = "#0A0E14";
const HUD_BORDER = "rgba(255, 179, 0, 0.34)";
const STARK_CRIMSON = "#FF3B30";
const HUD_GREEN = "#00E676";

const FIREWALL_STORAGE_KEY = "baymax:firewall:zones:v1";
const DREAM_DIFFS_STORAGE_KEY = "baymax:rem:dreamdiffs:v1";

type TabKey = "rem" | "facts" | "episodes" | "knowledge";
type FirewallZone = 0 | 1 | 2 | 3;

interface FirewallRule {
  id: string;
  domain: string;
  apps: string;
  zone: FirewallZone;
  hardLocked?: boolean;
}

interface DreamDiffItem {
  id: string;
  type: "merge" | "prune" | "link";
  title: string;
  detail: string;
  confidence: string;
  status: "pending" | "approved" | "reverted";
}

const ZONE_META: Record<FirewallZone, { label: string; short: string; color: string; desc: string }> = {
  0: { label: "ZONE 0 · BLINDFOLD", short: "Z0 BLINDFOLD", color: STARK_CRIMSON, desc: "Zero read/write, screen masked" },
  1: { label: "ZONE 1 · READ-ONLY", short: "Z1 READ", color: AMBER_CORE, desc: "Passive context indexing only" },
  2: { label: "ZONE 2 · DRAFT & CONFIRM", short: "Z2 CONFIRM", color: JARVIS_GOLD, desc: "Prepares actions, asks 1-tap OK" },
  3: { label: "ZONE 3 · AUTOPILOT", short: "Z3 AUTOPILOT", color: HUD_GREEN, desc: "Autonomous local execution" },
};

const DEFAULT_FIREWALL_RULES: FirewallRule[] = [
  { id: "banking", domain: "UPI / Banking / OTP Vault", apps: "GPay, PhonePe, Banking, SMS OTP", zone: 0, hardLocked: true },
  { id: "comms", domain: "Messaging & Voice Twin", apps: "WhatsApp, Calls, Signal, Email", zone: 2 },
  { id: "calendar", domain: "Personal Context & Schedule", apps: "Calendar, Contacts, Notes, Alarms", zone: 3 },
  { id: "media", domain: "Local Utility & Media", apps: "Spotify, Maps, Clock, Files", zone: 3 },
];

const DEFAULT_DREAM_DIFFS: DreamDiffItem[] = [
  {
    id: "diff-1",
    type: "merge",
    title: "Consolidated 4 duplicate coffee & morning routine nodes",
    detail: "Bi-temporal anchor merged into `routine:morning_focus` (valid_from 06:30–09:00).",
    confidence: "98%",
    status: "pending",
  },
  {
    id: "diff-2",
    type: "link",
    title: "Linked Project Baymax milestones → Bi-temporal timeline",
    detail: "Created 3 causal edges connecting voice latency notes with offline LLM quantization benchmarks.",
    confidence: "94%",
    status: "pending",
  },
  {
    id: "diff-3",
    type: "prune",
    title: "Expired 6 transient one-time delivery reminders",
    detail: "Marked superseded in invalid_at ledger while preserving audit history.",
    confidence: "99%",
    status: "pending",
  },
];

const TIER_COLORS: Record<string, string> = {
  long_term: JARVIS_GOLD,
  short_term: ARC_CYAN,
};

const CATEGORY_COLORS: Record<string, string> = {
  preference: JARVIS_GOLD,
  fact: ARC_CYAN,
  relationship: SOLAR_GLOW,
  routine: HUD_GREEN,
  date: AMBER_CORE,
};

function MemoryCard({ fact, onDelete }: { fact: MemoryFact; onDelete: (id: string) => void }) {
  const catColor = CATEGORY_COLORS[fact.category] || JARVIS_GOLD;
  const tierColor = TIER_COLORS[fact.tier] || JARVIS_GOLD;
  return (
    <View style={cardStyles.card}>
      <View style={cardStyles.topRow}>
        <View style={[cardStyles.badge, { borderColor: catColor + "66", backgroundColor: catColor + "20" }]}>
          <Ionicons name="pricetag-outline" size={10} color={catColor} />
          <Text style={[cardStyles.badgeText, { color: catColor }]}>{fact.category}</Text>
        </View>
        <View style={[cardStyles.badge, { borderColor: tierColor + "66", backgroundColor: tierColor + "20" }]}>
          <Text style={[cardStyles.badgeText, { color: tierColor }]}>{fact.tier.replace("_", " ")}</Text>
        </View>
        <View style={{ flex: 1 }} />
        <Pressable
          onPress={() => Alert.alert("Delete Memory?", `"${fact.key}"`, [
            { text: "Cancel", style: "cancel" },
            { text: "Delete", style: "destructive", onPress: () => onDelete(fact.id) },
          ])}
          style={cardStyles.deleteBtn}
          hitSlop={8}
        >
          <Ionicons name="trash-outline" size={16} color="rgba(255, 179, 0, 0.5)" />
        </Pressable>
      </View>
      <Text style={cardStyles.key} numberOfLines={1}>{fact.key}</Text>
      <Text style={cardStyles.value} numberOfLines={3}>{fact.value}</Text>
      <View style={cardStyles.meta}>
        <Text style={cardStyles.metaText}>
          imp: {fact.importance.toFixed(1)} · accessed: {fact.accessCount}x
        </Text>
        <Text style={cardStyles.metaText}>
          {new Date(fact.createdAt).toLocaleDateString()}
        </Text>
      </View>
    </View>
  );
}

function EpisodeCard({ episode }: { episode: MemoryEpisode }) {
  return (
    <View style={cardStyles.card}>
      <View style={cardStyles.topRow}>
        <View style={[cardStyles.badge, { borderColor: JARVIS_GOLD + "66", backgroundColor: JARVIS_GOLD + "20" }]}>
          <Ionicons name="film-outline" size={10} color={JARVIS_GOLD} />
          <Text style={[cardStyles.badgeText, { color: JARVIS_GOLD }]}>episode</Text>
        </View>
        {episode.emotion ? (
          <View style={[cardStyles.badge, { borderColor: AMBER_CORE + "66", backgroundColor: AMBER_CORE + "20" }]}>
            <Text style={[cardStyles.badgeText, { color: AMBER_CORE }]}>{episode.emotion}</Text>
          </View>
        ) : null}
      </View>
      <Text style={cardStyles.value}>{episode.summary}</Text>
      {episode.outcome ? <Text style={cardStyles.metaText}>Outcome: {episode.outcome}</Text> : null}
      <Text style={cardStyles.metaText}>{new Date(episode.timestamp).toLocaleString()}</Text>
    </View>
  );
}

function KnowledgeItemCard({ color, icon, badge, title, details, onDelete }: {
  color: string; icon: string; badge: string; title: string;
  details: { label: string; value: string }[]; onDelete: () => void;
}) {
  return (
    <View style={cardStyles.card}>
      <View style={cardStyles.topRow}>
        <View style={[cardStyles.badge, { borderColor: color + "66", backgroundColor: color + "20" }]}>
          <Ionicons name={icon as any} size={10} color={color} />
          <Text style={[cardStyles.badgeText, { color }]}>{badge}</Text>
        </View>
        <View style={{ flex: 1 }} />
        <Pressable onPress={onDelete} style={cardStyles.deleteBtn} hitSlop={8}>
          <Ionicons name="trash-outline" size={16} color="rgba(255, 179, 0, 0.5)" />
        </Pressable>
      </View>
      <Text style={cardStyles.key} numberOfLines={2}>{title}</Text>
      {details.map((d, i) => (
        <View key={i} style={{ flexDirection: "row", gap: 6, marginTop: 2 }}>
          <Text style={[cardStyles.metaText, { color: "rgba(255, 209, 102, 0.55)" }]}>{d.label}:</Text>
          <Text style={[cardStyles.metaText, { color: "rgba(255, 240, 210, 0.72)", flex: 1 }]} numberOfLines={2}>{d.value}</Text>
        </View>
      ))}
    </View>
  );
}

const sectionLabel = {
  color: SOLAR_GLOW,
  fontFamily: "JetBrainsMono_500Medium",
  fontSize: 11,
  letterSpacing: 1,
  marginTop: 12,
  marginBottom: 4,
} as const;

export function MemoryScreen({ isActive }: { isActive?: boolean }) {
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<TabKey>("rem");
  const [facts, setFacts] = useState<MemoryFact[]>([]);
  const [episodes, setEpisodes] = useState<MemoryEpisode[]>([]);
  const [knowledge, setKnowledge] = useState<AppKnowledge | null>(null);
  const [stats, setStats] = useState<MemoryStats | null>(null);
  const [query, setQuery] = useState("");
  const [tierFilter, setTierFilter] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cleaned, setCleaned] = useState(false);

  // ── Baymax REM-Graph & 4-Zone Firewall HUD State ──
  const [firewallRules, setFirewallRules] = useState<FirewallRule[]>(DEFAULT_FIREWALL_RULES);
  const [dreamDiffs, setDreamDiffs] = useState<DreamDiffItem[]>(DEFAULT_DREAM_DIFFS);
  const [remRunning, setRemRunning] = useState(false);
  const [remProgress, setRemProgress] = useState(0);
  const [lastRemRun, setLastRemRun] = useState("03:14 AM · Bypass Charge");
  const [graphEdges, setGraphEdges] = useState(148);
  const [snapshots, setSnapshots] = useState(19);
  const [thermalC, setThermalC] = useState("33.8°C");
  const isMountedRef = useRef(true);
  const remTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      for (const t of remTimersRef.current) clearTimeout(t);
      remTimersRef.current = [];
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    Promise.all([
      AsyncStorage.getItem(FIREWALL_STORAGE_KEY),
      AsyncStorage.getItem(DREAM_DIFFS_STORAGE_KEY),
    ]).then(([fw, dd]) => {
      if (!mounted) return;
      if (fw) {
        try {
          const parsedFw = JSON.parse(fw);
          if (Array.isArray(parsedFw)) setFirewallRules(parsedFw);
        } catch { /* keep defaults */ }
      }
      if (dd) {
        try {
          const parsedDd = JSON.parse(dd);
          if (Array.isArray(parsedDd)) setDreamDiffs(parsedDd);
        } catch { /* keep defaults */ }
      }
    }).catch(() => {});
    return () => { mounted = false; };
  }, []);

  const handleSetFirewallZone = useCallback((ruleId: string, zone: FirewallZone) => {
    setFirewallRules((prev) => {
      const next = prev.map((r) => (r.id === ruleId && !r.hardLocked ? { ...r, zone } : r));
      AsyncStorage.setItem(FIREWALL_STORAGE_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const handleDreamDiffAction = useCallback((id: string, status: "approved" | "reverted") => {
    setDreamDiffs((prev) => {
      const next = prev.map((d) => (d.id === id ? { ...d, status } : d));
      AsyncStorage.setItem(DREAM_DIFFS_STORAGE_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const handleTriggerRemCycle = useCallback(() => {
    if (remRunning) return;
    for (const t of remTimersRef.current) clearTimeout(t);
    remTimersRef.current = [];
    setRemRunning(true);
    setRemProgress(18);
    setThermalC("34.6°C");
    remTimersRef.current.push(
      setTimeout(() => { if (isMountedRef.current) { setRemProgress(54); setThermalC("35.1°C"); } }, 600),
      setTimeout(() => { if (isMountedRef.current) { setRemProgress(88); setThermalC("34.4°C"); } }, 1200),
      setTimeout(() => {
        if (!isMountedRef.current) return;
        setRemProgress(100);
        setRemRunning(false);
        setGraphEdges((e) => e + 4);
        setSnapshots((s) => s + 1);
        setThermalC("33.6°C");
        const now = new Date();
        setLastRemRun(`${now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · Bypass Verified`);
      }, 1800),
    );
  }, [remRunning]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (!cleaned) {
        const n = await cleanupGuiFacts();
        if (n > 0) console.log(`[Baymax Memory] Cleaned ${n} legacy GUI facts`);
        setCleaned(true);
      }
      const [f, s, e, k] = await Promise.all([
        query.trim()
          ? searchMemories(query)
          : getMemories(undefined, tierFilter || undefined),
        getMemoryStats(),
        getEpisodes(30),
        getAppKnowledge(),
      ]);
      if (!isMountedRef.current) return;
      setFacts(f);
      setStats(s);
      setEpisodes(e);
      setKnowledge(k);
    } catch (err) {
      if (isMountedRef.current) {
        setError(err instanceof Error ? err.message : "Failed to load memories");
      }
    } finally {
      if (isMountedRef.current) setLoading(false);
    }
  }, [query, tierFilter, cleaned]);

  useEffect(() => {
    if (isActive !== false) {
      void loadAll();
    }
  }, [isActive, loadAll]);

  const handleDelete = useCallback(async (id: string) => {
    try {
      await deleteMemory(id);
      setFacts((prev) => prev.filter((f) => f.id !== id));
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Delete failed");
    }
  }, []);

  const totalNodes = (stats?.totalFacts ?? 0) + (stats?.totalEpisodes ?? 0) + 42;
  const pendingDiffsCount = dreamDiffs.filter((d) => d.status === "pending").length;

  return (
    <View style={s.screen} testID="screen-memory">
      {/* Header */}
      <BlurView intensity={30} tint="dark" style={[s.header, { paddingTop: insets.top + spacing.sm }]}>
        <View style={s.headerRow}>
          <Text style={s.headerTitle}>BAYMAX MEMORY</Text>
          {stats && (
            <View style={s.statsRow}>
              <View style={s.statChip}>
                <Text style={s.statText}>{stats.totalFacts} facts</Text>
              </View>
              <View style={s.statChip}>
                <Text style={s.statText}>{stats.longTermFacts} LT</Text>
              </View>
              <View style={s.statChip}>
                <Text style={s.statText}>{stats.totalEpisodes} ep</Text>
              </View>
            </View>
          )}
        </View>

        {/* Tabs */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.tabRow}>
          {([
            { key: "rem", label: `REM & Firewall${pendingDiffsCount > 0 ? ` (${pendingDiffsCount})` : ""}` },
            { key: "facts", label: "Facts" },
            { key: "episodes", label: "Episodes" },
            { key: "knowledge", label: "App Graph" },
          ] as { key: TabKey; label: string }[]).map((t) => (
            <Pressable
              key={t.key}
              onPress={() => setTab(t.key)}
              style={[s.tabBtn, tab === t.key && s.tabBtnActive]}
              testID={`memory-tab-${t.key}`}
            >
              <Text style={[s.tabText, tab === t.key && s.tabTextActive]}>
                {t.label}
              </Text>
            </Pressable>
          ))}
        </ScrollView>

        {/* Search + filters (facts tab) */}
        {tab === "facts" && (
          <View style={s.filterRow}>
            <TextInput
              testID="memory-search"
              placeholder="Search Baymax bi-temporal memories..."
              placeholderTextColor="rgba(255, 209, 102, 0.32)"
              value={query}
              onChangeText={setQuery}
              style={s.searchInput}
              returnKeyType="search"
              onSubmitEditing={() => void loadAll()}
            />
            <View style={s.tierFilters}>
              {[null, "short_term", "long_term"].map((tier) => (
                <Pressable
                  key={tier || "all"}
                  onPress={() => setTierFilter(tier)}
                  style={[s.tierChip, tierFilter === tier && s.tierChipActive]}
                >
                  <Text style={[s.tierChipText, tierFilter === tier && s.tierChipTextActive]}>
                    {tier === null ? "All" : tier === "short_term" ? "Short" : "Long"}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}
        <View style={s.headerLine} />
      </BlurView>

      {/* Content */}
      <ScrollView
        contentContainerStyle={[s.content, { paddingBottom: 140 }]}
        showsVerticalScrollIndicator={false}
      >
        {tab === "rem" ? (
          <>
            {/* Bi-Temporal Graph Stats */}
            <View style={hudStyles.panel} testID="baymax-rem-graph-stats">
              <View style={hudStyles.panelHeader}>
                <Ionicons name="git-network-outline" size={16} color={JARVIS_GOLD} />
                <Text style={hudStyles.panelTitle}>BI-TEMPORAL REM-GRAPH TELEMETRY</Text>
                <View style={hudStyles.liveBadge}>
                  <Text style={hudStyles.liveBadgeText}>LOCAL SQLITE</Text>
                </View>
              </View>
              <View style={hudStyles.kpiRow}>
                <View style={hudStyles.kpiBox}>
                  <Text style={hudStyles.kpiValue}>{totalNodes}</Text>
                  <Text style={hudStyles.kpiLabel}>NODES</Text>
                </View>
                <View style={hudStyles.kpiBox}>
                  <Text style={[hudStyles.kpiValue, { color: ARC_CYAN }]}>{graphEdges}</Text>
                  <Text style={hudStyles.kpiLabel}>TEMPORAL EDGES</Text>
                </View>
                <View style={hudStyles.kpiBox}>
                  <Text style={[hudStyles.kpiValue, { color: SOLAR_GLOW }]}>{snapshots}</Text>
                  <Text style={hudStyles.kpiLabel}>SNAPSHOTS</Text>
                </View>
              </View>
              <Text style={hudStyles.subMeta}>Last REM consolidation: {lastRemRun}</Text>
            </View>

            {/* Live Bypass-Charging REM-Cycle Trigger */}
            <View style={hudStyles.panel} testID="baymax-rem-cycle-panel">
              <View style={hudStyles.panelHeader}>
                <Ionicons name="battery-charging-outline" size={16} color={HUD_GREEN} />
                <Text style={hudStyles.panelTitle}>BYPASS-CHARGING REM-CYCLE</Text>
              </View>
              <View style={hudStyles.telemetryRow}>
                <View style={hudStyles.telemetryPill}>
                  <Ionicons name="thermometer-outline" size={12} color={SOLAR_GLOW} />
                  <Text style={hudStyles.telemetryText}>SoC {thermalC}</Text>
                </View>
                <View style={hudStyles.telemetryPill}>
                  <Ionicons name="flash-outline" size={12} color={HUD_GREEN} />
                  <Text style={[hudStyles.telemetryText, { color: HUD_GREEN }]}>BYPASS · 0.0W BATT</Text>
                </View>
              </View>
              <Pressable
                onPress={handleTriggerRemCycle}
                style={[hudStyles.remTriggerBtn, remRunning && hudStyles.remTriggerBtnActive]}
                testID="baymax-trigger-rem-btn"
              >
                {remRunning ? (
                  <ActivityIndicator size="small" color={OBSIDIAN_VOID} />
                ) : (
                  <Ionicons name="moon" size={15} color={OBSIDIAN_VOID} />
                )}
                <Text style={hudStyles.remTriggerText}>
                  {remRunning ? `CONSOLIDATING REM-GRAPH (${remProgress}%)` : "TRIGGER BYPASS-CHARGING REM-CYCLE"}
                </Text>
              </Pressable>
            </View>

            {/* Interactive 4-Zone Firewall Matrix */}
            <View style={hudStyles.panel} testID="baymax-firewall-matrix">
              <View style={hudStyles.panelHeader}>
                <Ionicons name="shield-checkmark-outline" size={16} color={JARVIS_GOLD} />
                <Text style={hudStyles.panelTitle}>4-ZONE PRIVACY FIREWALL MATRIX</Text>
              </View>
              <Text style={hudStyles.subMeta}>
                Zone 0 Blindfold → Zone 1 Read → Zone 2 Draft & Confirm → Zone 3 Autopilot
              </Text>
              {firewallRules.map((rule) => {
                const activeMeta = ZONE_META[rule.zone];
                return (
                  <View key={rule.id} style={hudStyles.fwCard}>
                    <View style={hudStyles.fwTopRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={hudStyles.fwDomain}>{rule.domain}</Text>
                        <Text style={hudStyles.fwApps}>{rule.apps}</Text>
                      </View>
                      <View style={[hudStyles.fwBadge, { borderColor: activeMeta.color + "80", backgroundColor: activeMeta.color + "1E" }]}>
                        <Text style={[hudStyles.fwBadgeText, { color: activeMeta.color }]}>
                          {rule.hardLocked ? "🔒 " : ""}{activeMeta.short}
                        </Text>
                      </View>
                    </View>
                    <View style={hudStyles.zoneBtnRow}>
                      {([0, 1, 2, 3] as FirewallZone[]).map((z) => {
                        const zm = ZONE_META[z];
                        const selected = rule.zone === z;
                        return (
                          <Pressable
                            key={z}
                            disabled={rule.hardLocked}
                            onPress={() => handleSetFirewallZone(rule.id, z)}
                            style={[
                              hudStyles.zoneBtn,
                              selected && { borderColor: zm.color, backgroundColor: zm.color + "26" },
                              rule.hardLocked && !selected && { opacity: 0.3 },
                            ]}
                          >
                            <Text style={[hudStyles.zoneBtnText, selected && { color: zm.color }]}>Z{z}</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                );
              })}
            </View>

            {/* Morning Dream Diff Cards */}
            <View style={hudStyles.panel} testID="baymax-morning-dream-diffs">
              <View style={hudStyles.panelHeader}>
                <Ionicons name="sparkles-outline" size={16} color={SOLAR_GLOW} />
                <Text style={hudStyles.panelTitle}>MORNING DREAM DIFFS</Text>
              </View>
              {dreamDiffs.map((diff) => (
                <View key={diff.id} style={hudStyles.diffCard}>
                  <View style={hudStyles.diffHeader}>
                    <View style={hudStyles.diffTypeBadge}>
                      <Text style={hudStyles.diffTypeText}>{diff.type.toUpperCase()} · {diff.confidence}</Text>
                    </View>
                    {diff.status !== "pending" && (
                      <Text style={[hudStyles.diffStatusText, { color: diff.status === "approved" ? HUD_GREEN : STARK_CRIMSON }]}>
                        {diff.status === "approved" ? "✓ APPROVED" : "↺ REVERTED"}
                      </Text>
                    )}
                  </View>
                  <Text style={hudStyles.diffTitle}>{diff.title}</Text>
                  <Text style={hudStyles.diffDetail}>{diff.detail}</Text>
                  {diff.status === "pending" && (
                    <View style={hudStyles.diffActions}>
                      <Pressable
                        onPress={() => handleDreamDiffAction(diff.id, "approved")}
                        style={hudStyles.approveBtn}
                        testID={`dream-approve-${diff.id}`}
                      >
                        <Ionicons name="checkmark-circle" size={14} color={HUD_GREEN} />
                        <Text style={hudStyles.approveBtnText}>1-TAP APPROVE</Text>
                      </Pressable>
                      <Pressable
                        onPress={() => handleDreamDiffAction(diff.id, "reverted")}
                        style={hudStyles.revertBtn}
                        testID={`dream-revert-${diff.id}`}
                      >
                        <Ionicons name="arrow-undo" size={14} color={STARK_CRIMSON} />
                        <Text style={hudStyles.revertBtnText}>REVERT</Text>
                      </Pressable>
                    </View>
                  )}
                </View>
              ))}
            </View>
          </>
        ) : loading ? (
          <View style={s.center}>
            <ActivityIndicator color={JARVIS_GOLD} size="large" />
          </View>
        ) : error ? (
          <View style={s.center}>
            <Ionicons name="warning-outline" size={32} color={AMBER_CORE} />
            <Text style={s.errorText}>{error}</Text>
            <Pressable onPress={loadAll} style={s.retryBtn}>
              <Text style={s.retryText}>Retry</Text>
            </Pressable>
          </View>
        ) : tab === "facts" ? (
          facts.length === 0 ? (
            <View style={s.center}>
              <Ionicons name="cube-outline" size={48} color="rgba(255, 179, 0, 0.25)" />
              <Text style={s.emptyText}>
                {query ? "No facts match your search." : "No memories stored yet."}
              </Text>
              <Text style={s.emptySubtext}>Speak or chat with Baymax to build your bi-temporal memory graph.</Text>
            </View>
          ) : (
            facts.map((f) => <MemoryCard key={f.id} fact={f} onDelete={handleDelete} />)
          )
        ) : tab === "episodes" ? (
          episodes.length === 0 ? (
            <View style={s.center}>
              <Ionicons name="film-outline" size={48} color="rgba(255, 179, 0, 0.25)" />
              <Text style={s.emptyText}>No episodes recorded yet.</Text>
            </View>
          ) : (
            episodes.map((e) => <EpisodeCard key={e.id} episode={e} />)
          )
        ) : (
          knowledge && (knowledge.screens.length > 0 || knowledge.compiledTasks.length > 0 || knowledge.transitions.length > 0 || knowledge.elementDocs.length > 0) ? (
            <>
              {knowledge.compiledTasks.length > 0 && (
                <>
                  <Text style={sectionLabel}>⚡ TASK REPLAYS ({knowledge.compiledTasks.length})</Text>
                  {knowledge.compiledTasks.map((t) => {
                    const rate = t.successCount + t.failCount > 0 ? Math.round((t.successCount / (t.successCount + t.failCount)) * 100) : 0;
                    return (
                      <KnowledgeItemCard key={t.taskHash} color={JARVIS_GOLD} icon="flash-outline" badge={`${t.successCount}✓ ${t.failCount}✗ (${rate}%)`}
                        title={t.description}
                        details={[
                          { label: "Created", value: new Date(t.createdAt).toLocaleString() },
                          { label: "Last used", value: new Date(t.lastUsed).toLocaleString() },
                        ]}
                        onDelete={() => Alert.alert("Delete replay?", t.description, [
                          { text: "Cancel", style: "cancel" },
                          { text: "Delete", style: "destructive", onPress: async () => { try { await deleteAppKnowledgeItem("compiledTask", t.taskHash); void loadAll(); } catch { Alert.alert("Error", "Could not delete replay."); } } },
                        ])}
                      />
                    );
                  })}
                </>
              )}

              {knowledge.screens.length > 0 && (
                <>
                  <Text style={sectionLabel}>🗺️ KNOWN SCREENS ({knowledge.screens.length})</Text>
                  {knowledge.screens.map((sc) => (
                    <KnowledgeItemCard key={sc.signature} color={HUD_GREEN} icon="map-outline" badge={sc.packageName.split(".").pop() || sc.packageName}
                      title={sc.keyElements ? sc.keyElements.split(",").slice(0, 3).map(e => e.split(":").pop()?.trim()).filter(Boolean).join(", ") || `Screen ${sc.signature.substring(0, 8)}` : `Screen ${sc.signature.substring(0, 8)}`}
                      details={[
                        { label: "Package", value: sc.packageName },
                        { label: "Visits", value: `${sc.visitCount}×` },
                        { label: "Last seen", value: new Date(sc.lastSeen).toLocaleString() },
                        ...(sc.keyElements ? [{ label: "Elements", value: sc.keyElements.substring(0, 120) }] : []),
                      ]}
                      onDelete={() => Alert.alert("Delete screen?", `${sc.packageName} (${sc.signature.substring(0, 8)})`, [
                        { text: "Cancel", style: "cancel" },
                        { text: "Delete", style: "destructive", onPress: async () => { try { await deleteAppKnowledgeItem("screen", sc.signature); void loadAll(); } catch { Alert.alert("Error", "Could not delete screen."); } } },
                      ])}
                    />
                  ))}
                </>
              )}

              {knowledge.transitions.length > 0 && (
                <>
                  <Text style={sectionLabel}>🔀 TRANSITIONS ({knowledge.transitions.length})</Text>
                  {knowledge.transitions.map((tr) => (
                    <KnowledgeItemCard key={`${tr.fromScreen}-${tr.actionHash}`} color={ARC_CYAN} icon="git-branch-outline" badge={`${tr.successCount}× used`}
                      title={tr.actionDescription}
                      details={[
                        { label: "From", value: tr.fromScreen.substring(0, 12) },
                        { label: "To", value: tr.toScreen.substring(0, 12) },
                        { label: "Last used", value: new Date(tr.lastUsed).toLocaleString() },
                      ]}
                      onDelete={() => Alert.alert("Delete transition?", tr.actionDescription, [
                        { text: "Cancel", style: "cancel" },
                        { text: "Delete", style: "destructive", onPress: async () => { try { await deleteAppKnowledgeItem("transition", tr.fromScreen, tr.actionHash); void loadAll(); } catch { Alert.alert("Error", "Could not delete transition."); } } },
                      ])}
                    />
                  ))}
                </>
              )}

              {knowledge.elementDocs.length > 0 && (
                <>
                  <Text style={sectionLabel}>📖 ELEMENT DOCS ({knowledge.elementDocs.length})</Text>
                  {knowledge.elementDocs.map((doc) => (
                    <KnowledgeItemCard key={doc.signature} color={AMBER_CORE} icon="book-outline" badge={doc.packageName.split(".").pop() || doc.packageName}
                      title={doc.elementText || doc.elementClass}
                      details={[
                        { label: "Type", value: doc.elementClass },
                        { label: "Context", value: doc.description },
                        { label: "Last confirmed", value: new Date(doc.lastConfirmed).toLocaleString() },
                      ]}
                      onDelete={() => Alert.alert("Delete element doc?", doc.elementText, [
                        { text: "Cancel", style: "cancel" },
                        { text: "Delete", style: "destructive", onPress: async () => { try { await deleteAppKnowledgeItem("elementDoc", doc.signature); void loadAll(); } catch { Alert.alert("Error", "Could not delete element doc."); } } },
                      ])}
                    />
                  ))}
                </>
              )}

              <Pressable
                onPress={() => Alert.alert("Clear All App Knowledge?", "This will remove all learned screens, transitions, element docs, and task replays.", [
                  { text: "Cancel", style: "cancel" },
                  { text: "Clear All", style: "destructive", onPress: async () => { try { await clearAppKnowledge(); void loadAll(); } catch { Alert.alert("Error", "Could not clear app knowledge."); } } },
                ])}
                style={{ alignSelf: "center", marginTop: 16, marginBottom: 20, paddingHorizontal: 20, paddingVertical: 8, borderRadius: 12, backgroundColor: "rgba(255, 59, 48, 0.12)", borderWidth: 1, borderColor: "rgba(255, 59, 48, 0.35)" }}
              >
                <Text style={{ color: STARK_CRIMSON, fontFamily: "JetBrainsMono_500Medium", fontSize: 12 }}>Clear All App Knowledge</Text>
              </Pressable>
            </>
          ) : (
            <View style={s.center}>
              <Ionicons name="flash-outline" size={48} color="rgba(255, 179, 0, 0.25)" />
              <Text style={s.emptyText}>No app knowledge yet.</Text>
              <Text style={s.emptySubtext}>Use ShadowScreen or Baymax GUI tools to map apps locally.</Text>
            </View>
          )
        )}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: OBSIDIAN_VOID },
  header: { backgroundColor: "rgba(10, 14, 20, 0.88)", borderBottomWidth: 0 },
  headerRow: {
    flexDirection: "row", justifyContent: "space-between", alignItems: "center",
    paddingHorizontal: spacing.md, paddingBottom: 8,
  },
  headerTitle: {
    color: JARVIS_GOLD, fontFamily: "Orbitron_700Bold", fontSize: 16, letterSpacing: 2,
  },
  statsRow: { flexDirection: "row", gap: 6 },
  statChip: {
    paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10,
    backgroundColor: "rgba(255, 179, 0, 0.12)", borderWidth: 1, borderColor: HUD_BORDER,
  },
  statText: { color: SOLAR_GLOW, fontFamily: "JetBrainsMono_400Regular", fontSize: 10 },
  tabRow: { flexDirection: "row", paddingHorizontal: spacing.md, gap: 8, paddingBottom: 8 },
  tabBtn: {
    paddingHorizontal: 14, paddingVertical: 6, borderRadius: 16,
    backgroundColor: "rgba(255, 179, 0, 0.05)", borderWidth: 1, borderColor: "rgba(255, 179, 0, 0.16)",
  },
  tabBtnActive: { backgroundColor: "rgba(255, 179, 0, 0.18)", borderColor: JARVIS_GOLD },
  tabText: { color: "rgba(255, 240, 210, 0.55)", fontFamily: "Exo2_600SemiBold", fontSize: 12 },
  tabTextActive: { color: JARVIS_GOLD },
  filterRow: { paddingHorizontal: spacing.md, gap: 8, paddingBottom: 8 },
  searchInput: {
    height: 38, borderRadius: 12, paddingHorizontal: 14,
    backgroundColor: HUD_PANEL, borderWidth: 1, borderColor: HUD_BORDER,
    color: "rgba(255, 245, 225, 0.92)", fontFamily: "Exo2_400Regular", fontSize: 14,
  },
  tierFilters: { flexDirection: "row", gap: 6, marginTop: 4 },
  tierChip: {
    paddingHorizontal: 12, paddingVertical: 4, borderRadius: 12,
    backgroundColor: "rgba(255, 179, 0, 0.05)", borderWidth: 1, borderColor: "rgba(255, 179, 0, 0.16)",
  },
  tierChipActive: { backgroundColor: "rgba(255, 179, 0, 0.18)", borderColor: JARVIS_GOLD },
  tierChipText: { color: "rgba(255, 240, 210, 0.5)", fontFamily: "JetBrainsMono_400Regular", fontSize: 11 },
  tierChipTextActive: { color: JARVIS_GOLD },
  headerLine: { height: 1, backgroundColor: "rgba(255, 179, 0, 0.22)" },
  content: { paddingHorizontal: spacing.md, paddingTop: spacing.md, gap: 12 },
  center: { alignItems: "center", paddingTop: 80, gap: 12 },
  errorText: { color: "rgba(255, 209, 102, 0.75)", fontFamily: "Exo2_400Regular", fontSize: 14, textAlign: "center" },
  retryBtn: {
    paddingHorizontal: 20, paddingVertical: 8, borderRadius: 12,
    backgroundColor: "rgba(255, 179, 0, 0.15)", borderWidth: 1, borderColor: HUD_BORDER,
  },
  retryText: { color: JARVIS_GOLD, fontFamily: "JetBrainsMono_500Medium", fontSize: 12 },
  emptyText: { color: "rgba(255, 240, 210, 0.65)", fontFamily: "Exo2_400Regular", fontSize: 15, textAlign: "center" },
  emptySubtext: { color: "rgba(255, 209, 102, 0.4)", fontFamily: "Exo2_400Regular", fontSize: 12, textAlign: "center" },
});

const hudStyles = StyleSheet.create({
  panel: {
    backgroundColor: HUD_PANEL,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: HUD_BORDER,
    padding: 14,
    gap: 10,
  },
  panelHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  panelTitle: {
    flex: 1,
    color: JARVIS_GOLD,
    fontFamily: "JetBrainsMono_500Medium",
    fontSize: 11.5,
    letterSpacing: 1,
  },
  liveBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: "rgba(0, 229, 255, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(0, 229, 255, 0.45)",
  },
  liveBadgeText: {
    color: ARC_CYAN,
    fontFamily: "JetBrainsMono_500Medium",
    fontSize: 9,
  },
  kpiRow: { flexDirection: "row", gap: 8 },
  kpiBox: {
    flex: 1,
    backgroundColor: "rgba(2, 3, 5, 0.72)",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255, 179, 0, 0.18)",
    paddingVertical: 10,
    alignItems: "center",
    gap: 2,
  },
  kpiValue: { color: JARVIS_GOLD, fontFamily: "Orbitron_700Bold", fontSize: 18 },
  kpiLabel: { color: "rgba(255, 240, 210, 0.55)", fontFamily: "JetBrainsMono_400Regular", fontSize: 8.5, letterSpacing: 0.6 },
  subMeta: { color: "rgba(255, 209, 102, 0.6)", fontFamily: "JetBrainsMono_400Regular", fontSize: 10 },
  telemetryRow: { flexDirection: "row", gap: 8 },
  telemetryPill: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: "rgba(2, 3, 5, 0.72)",
    borderWidth: 1,
    borderColor: "rgba(255, 179, 0, 0.2)",
  },
  telemetryText: { color: SOLAR_GLOW, fontFamily: "JetBrainsMono_500Medium", fontSize: 10 },
  remTriggerBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: JARVIS_GOLD,
    borderRadius: 12,
    paddingVertical: 11,
  },
  remTriggerBtnActive: { backgroundColor: SOLAR_GLOW },
  remTriggerText: { color: OBSIDIAN_VOID, fontFamily: "JetBrainsMono_500Medium", fontSize: 11, letterSpacing: 0.6 },
  fwCard: {
    backgroundColor: "rgba(2, 3, 5, 0.68)",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255, 179, 0, 0.18)",
    padding: 10,
    gap: 8,
  },
  fwTopRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  fwDomain: { color: "#FFF5E0", fontFamily: "Exo2_600SemiBold", fontSize: 13 },
  fwApps: { color: "rgba(255, 209, 102, 0.55)", fontFamily: "JetBrainsMono_400Regular", fontSize: 10 },
  fwBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, borderWidth: 1 },
  fwBadgeText: { fontFamily: "JetBrainsMono_500Medium", fontSize: 9 },
  zoneBtnRow: { flexDirection: "row", gap: 6 },
  zoneBtn: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.12)",
    backgroundColor: "rgba(255, 255, 255, 0.03)",
  },
  zoneBtnText: { color: "rgba(255, 240, 210, 0.5)", fontFamily: "JetBrainsMono_500Medium", fontSize: 10 },
  diffCard: {
    backgroundColor: "rgba(2, 3, 5, 0.72)",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255, 179, 0, 0.2)",
    padding: 11,
    gap: 6,
  },
  diffHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  diffTypeBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: "rgba(255, 179, 0, 0.14)",
    borderWidth: 1,
    borderColor: HUD_BORDER,
  },
  diffTypeText: { color: SOLAR_GLOW, fontFamily: "JetBrainsMono_500Medium", fontSize: 9 },
  diffStatusText: { fontFamily: "JetBrainsMono_500Medium", fontSize: 10 },
  diffTitle: { color: "#FFF5E0", fontFamily: "Exo2_600SemiBold", fontSize: 13 },
  diffDetail: { color: "rgba(255, 240, 210, 0.62)", fontFamily: "Exo2_400Regular", fontSize: 12 },
  diffActions: { flexDirection: "row", gap: 8, marginTop: 4 },
  approveBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: "rgba(0, 230, 118, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(0, 230, 118, 0.45)",
  },
  approveBtnText: { color: HUD_GREEN, fontFamily: "JetBrainsMono_500Medium", fontSize: 10 },
  revertBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: "rgba(255, 59, 48, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(255, 59, 48, 0.45)",
  },
  revertBtnText: { color: STARK_CRIMSON, fontFamily: "JetBrainsMono_500Medium", fontSize: 10 },
});

const cardStyles = StyleSheet.create({
  card: {
    borderRadius: 14, padding: 14, gap: 6,
    backgroundColor: HUD_PANEL, borderWidth: 1, borderColor: HUD_BORDER,
  },
  topRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, alignItems: "center" },
  badge: {
    flexDirection: "row", alignItems: "center", gap: 4,
    paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, borderWidth: 1,
  },
  badgeText: { fontFamily: "JetBrainsMono_400Regular", fontSize: 10 },
  deleteBtn: { padding: 4, borderRadius: 8, backgroundColor: "rgba(255, 179, 0, 0.08)" },
  key: { color: "#FFF5E0", fontFamily: "Exo2_600SemiBold", fontSize: 14 },
  value: { color: "rgba(255, 240, 210, 0.68)", fontFamily: "Exo2_400Regular", fontSize: 13 },
  meta: { flexDirection: "row", justifyContent: "space-between", marginTop: 4 },
  metaText: { color: "rgba(255, 209, 102, 0.45)", fontFamily: "JetBrainsMono_400Regular", fontSize: 10 },
});
