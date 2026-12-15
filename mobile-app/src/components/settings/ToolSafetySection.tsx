import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  NativeModules,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { colors } from "../../theme/colors";
import { spacing } from "../../theme/spacing";
import { typography } from "../../theme/typography";
import {
  getAllToolsInfo,
  setToolSafetyModeForTool,
  TOOL_SAFETY_NATIVE_UNAVAILABLE,
  type ToolDetail,
  type ToolRiskLevel,
  type ToolSafetyMode,
} from "../../native/baymaxConfig";

const MODE_ORDER: ToolSafetyMode[] = [
  "ALWAYS_ALLOW",
  "ASK_ONCE_PER_SESSION",
  "ALWAYS_ASK",
  "ALWAYS_DENY",
];

const MODE_LABEL: Record<ToolSafetyMode, string> = {
  ALWAYS_ALLOW: "Just do it",
  ASK_ONCE_PER_SESSION: "Ask me once",
  ALWAYS_ASK: "Ask every time",
  ALWAYS_DENY: "Never",
};

/** Default risk-bucket modes shown as a fallback caption when no override is set. */
const DEFAULT_MODE_FOR_RISK: Record<ToolRiskLevel, ToolSafetyMode> = {
  LOW: "ALWAYS_ALLOW",
  MEDIUM: "ASK_ONCE_PER_SESSION",
  HIGH: "ALWAYS_ASK",
  CRITICAL: "ALWAYS_ASK",
};

const RISK_COLORS: Record<ToolRiskLevel, string> = {
  LOW: colors.semantic.success,
  MEDIUM: colors.semantic.warning,
  HIGH: colors.accent.amber,
  CRITICAL: colors.semantic.error,
};

const MAX_RESULTS = 50;

function isNativeAvailable(): boolean {
  const mod: any = (NativeModules as any)?.BaymaxConfig;
  return !!(mod && typeof mod.getAllToolsInfo === "function");
}

function tokenize(query: string): string[] {
  return query
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
}

function buildHaystack(tool: ToolDetail): string {
  return `${tool.name} ${tool.displayName} ${tool.description} ${tool.searchKeywords}`.toLowerCase();
}

export function ToolSafetySection() {
  const [tools, setTools] = useState<ToolDetail[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [query, setQuery] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!isNativeAvailable()) {
        if (!cancelled) {
          setUnavailable(true);
          setLoading(false);
        }
        return;
      }
      try {
        const list = await getAllToolsInfo();
        if (!cancelled) setTools(list);
      } catch {
        if (!cancelled) setTools([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Keep the current list in a ref so onPickMode doesn't close over stale state.
  const toolsRef = useRef(tools);
  useEffect(() => {
    toolsRef.current = tools;
  }, [tools]);

  const onPickMode = useCallback(
    async (toolName: string, nextOverride: ToolSafetyMode | null) => {
      const current = toolsRef.current;
      if (!current) return;
      const idx = current.findIndex((t) => t.name === toolName);
      if (idx === -1) return;
      const previousOverride = current[idx].override;
      if (previousOverride === nextOverride) return;

      const optimistic = current.slice();
      optimistic[idx] = { ...current[idx], override: nextOverride };
      setTools(optimistic);

      try {
        await setToolSafetyModeForTool(toolName, nextOverride);
      } catch (e: any) {
        // Revert on failure.
        setTools((prev) => {
          if (!prev) return prev;
          const revert = prev.slice();
          const j = revert.findIndex((t) => t.name === toolName);
          if (j !== -1) revert[j] = { ...revert[j], override: previousOverride };
          return revert;
        });
        const msg =
          e?.message === TOOL_SAFETY_NATIVE_UNAVAILABLE
            ? "Tool safety isn't available in this build."
            : e?.message ?? String(e);
        Alert.alert("Couldn't change that setting", msg);
      }
    },
    []
  );

  const filtered = useMemo(() => {
    if (!tools) return [];
    const tokens = tokenize(query);
    if (tokens.length === 0) return [];
    return tools.filter((tool) => {
      const hay = buildHaystack(tool);
      return tokens.every((t) => hay.includes(t));
    });
  }, [tools, query]);

  if (unavailable) {
    return (
      <Text style={styles.unavailable} testID="tool-safety-unavailable">
        This feature isn't available in this version of the app.
      </Text>
    );
  }

  if (loading) {
    return (
      <View style={styles.loading} testID="tool-safety-loading">
        <ActivityIndicator color={colors.accent.cyan} />
      </View>
    );
  }

  const totalCount = tools?.length ?? 0;
  const hasQuery = tokenize(query).length > 0;
  const visible = filtered.slice(0, MAX_RESULTS);
  const truncated = filtered.length > MAX_RESULTS;

  return (
    <View style={{ gap: spacing.md }} testID="tool-safety-section">
      <Text style={styles.intro}>
        Baymax has lots of tools. Search for one below and choose how it should behave.
      </Text>
      <Text style={styles.introSmall}>Your choice is saved automatically.</Text>

      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder="Search tools…"
        placeholderTextColor={colors.text.tertiary}
        style={styles.search}
        autoCorrect={false}
        autoCapitalize="none"
        testID="tool-safety-search-input"
      />

      {!hasQuery && (
        <View style={{ gap: 4 }}>
          <Text style={styles.placeholder}>Start typing to find a tool…</Text>
          <Text style={styles.placeholderSmall}>{totalCount} tools available</Text>
        </View>
      )}

      {hasQuery && filtered.length === 0 && (
        <Text style={styles.placeholder}>No tools match "{query.trim()}"</Text>
      )}

      {hasQuery && truncated && (
        <Text style={styles.placeholderSmall}>
          Showing {MAX_RESULTS} of {filtered.length} — refine your search
        </Text>
      )}

      {hasQuery && visible.length > 0 && (
        <View style={{ gap: spacing.sm }}>
          {visible.map((tool) => (
            <ToolRow key={tool.name} tool={tool} onChange={onPickMode} />
          ))}
        </View>
      )}
    </View>
  );
}

export default ToolSafetySection;

function ToolRow({
  tool,
  onChange,
}: {
  tool: ToolDetail;
  onChange: (toolName: string, mode: ToolSafetyMode | null) => void;
}) {
  const riskColor = RISK_COLORS[tool.riskLevel];
  const defaultMode = DEFAULT_MODE_FOR_RISK[tool.riskLevel];
  const hasOverride = tool.override !== null;

  return (
    <View style={styles.row} testID={`tool-safety-row-${tool.name}`}>
      <View style={styles.rowHeader}>
        <Text style={styles.rowTitle} numberOfLines={1}>
          {tool.displayName}
        </Text>
        <View
          style={[
            styles.riskBadge,
            { backgroundColor: `${riskColor}22`, borderColor: riskColor },
          ]}
        >
          <Text style={[styles.riskBadgeText, { color: riskColor }]}>{tool.riskLevel}</Text>
        </View>
      </View>

      {tool.description ? (
        <Text style={styles.rowDescription} numberOfLines={3}>
          {tool.description}
        </Text>
      ) : null}

      {!hasOverride && (
        <Text style={styles.defaultCaption}>
          Default for its group: {MODE_LABEL[defaultMode]}
        </Text>
      )}

      <View style={styles.segmented}>
        {MODE_ORDER.map((m) => {
          const selected = tool.override === m;
          return (
            <Pressable
              key={m}
              onPress={() => onChange(tool.name, m)}
              style={[styles.segment, selected && styles.segmentActive]}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              testID={`tool-safety-mode-${tool.name}-${m}`}
            >
              <Text style={[styles.segmentText, selected && styles.segmentTextActive]}>
                {MODE_LABEL[m]}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {hasOverride && (
        <Pressable
          onPress={() => onChange(tool.name, null)}
          style={styles.clearButton}
          accessibilityRole="button"
          testID={`tool-safety-clear-${tool.name}`}
        >
          <Text style={styles.clearButtonText}>Use default</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  intro: {
    color: colors.text.primary,
    fontSize: 14,
    lineHeight: 20,
    ...typography.body,
  },
  introSmall: {
    color: colors.text.secondary,
    fontSize: 12,
    lineHeight: 17,
    ...typography.body,
  },
  unavailable: {
    color: colors.text.tertiary,
    fontSize: 13,
    ...typography.body,
    fontStyle: "italic",
  },
  loading: {
    paddingVertical: spacing.md,
    alignItems: "center",
  },
  search: {
    backgroundColor: colors.glass.fill,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.glass.borderSubtle,
    paddingHorizontal: 12,
    paddingVertical: 12,
    color: colors.text.primary,
    fontSize: 14,
    ...typography.body,
  },
  placeholder: {
    color: colors.text.secondary,
    fontSize: 13,
    ...typography.body,
  },
  placeholderSmall: {
    color: colors.text.tertiary,
    fontSize: 12,
    ...typography.body,
  },
  row: {
    gap: spacing.xs,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
    backgroundColor: "rgba(26, 18, 6, 0.56)",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(255, 179, 0, 0.20)",
  },
  rowHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  rowTitle: {
    flex: 1,
    color: colors.text.primary,
    fontSize: 15,
    ...typography.bodySemiBold,
  },
  riskBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  riskBadgeText: {
    fontFamily: "JetBrainsMono_500Medium",
    fontSize: 10,
    letterSpacing: 0.8,
  },
  rowDescription: {
    color: colors.text.secondary,
    fontSize: 12,
    lineHeight: 17,
    ...typography.body,
  },
  defaultCaption: {
    color: colors.text.tertiary,
    fontSize: 11,
    ...typography.body,
    fontStyle: "italic",
  },
  segmented: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.xs,
    marginTop: 4,
  },
  segment: {
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.glass.borderSubtle,
    backgroundColor: colors.glass.fill,
  },
  segmentActive: {
    backgroundColor: colors.accent.cyan,
    borderColor: colors.accent.cyan,
  },
  segmentText: {
    color: colors.text.secondary,
    fontSize: 12,
    ...typography.bodyMedium,
  },
  segmentTextActive: {
    color: colors.text.onAccent,
    ...typography.bodySemiBold,
  },
  clearButton: {
    alignSelf: "flex-start",
    paddingVertical: 4,
    paddingHorizontal: 6,
    marginTop: 2,
  },
  clearButtonText: {
    color: colors.accent.cyan,
    fontSize: 12,
    ...typography.bodyMedium,
  },
});
