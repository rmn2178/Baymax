import React, { useState, useCallback, useMemo } from "react";
import {
  View,
  Text,
  TextInput,
  Pressable,
  ScrollView,
  Platform,
  UIManager,
  StyleSheet,
  type ViewStyle,
  type StyleProp,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { colors } from "../../theme/colors";
import { typography } from "../../theme/typography";
import { spacing } from "../../theme/spacing";

if (
  Platform.OS === "android" &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

type Option = {
  label: string;
  value: string;
};

type Props = {
  label?: string;
  value: string;
  options: Option[];
  onValueChange: (value: string) => void;
  placeholder?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

const SEARCH_THRESHOLD = 8;

export function GlassDropdown({
  label,
  value,
  options,
  onValueChange,
  placeholder = "Select...",
  style,
  testID,
}: Props) {
  const [expanded, setExpanded] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const selectedOption = options.find((o) => o.value === value);
  const displayText = selectedOption?.label ?? placeholder;

  const filteredOptions = useMemo(() => {
    if (!searchQuery.trim()) return options;
    const q = searchQuery.toLowerCase();
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        o.value.toLowerCase().includes(q),
    );
  }, [options, searchQuery]);

  const handleToggle = useCallback(() => {
    setExpanded((prev) => {
      if (prev) setSearchQuery("");
      return !prev;
    });
  }, []);

  const handleSelect = useCallback(
    (optionValue: string) => {
      // Fire callback first, then close — avoids layout thrash eating the tap
      onValueChange(optionValue);
      setExpanded(false);
      setSearchQuery("");
    },
    [onValueChange],
  );

  const showSearch = options.length > SEARCH_THRESHOLD;

  return (
    <View style={[styles.container, style]}>
      {label && <Text style={styles.label}>{label}</Text>}

      {/* Trigger pill */}
      <Pressable
        onPress={handleToggle}
        style={({ pressed }) => [styles.pill, pressed && styles.pillPressed]}
        testID={testID}
      >
        <Text
          style={[styles.pillText, !selectedOption && styles.placeholderText]}
          numberOfLines={1}
        >
          {displayText}
        </Text>
        <Ionicons
          name={expanded ? "chevron-up" : "chevron-down"}
          size={16}
          color={colors.text.secondary}
        />
      </Pressable>

      {/* Options list — rendered inline, NOT in a FlatList, no LayoutAnimation */}
      {expanded && (
        <View style={styles.optionsList}>
          {showSearch && (
            <View style={styles.searchContainer}>
              <Ionicons
                name="search"
                size={16}
                color={colors.text.tertiary}
                style={styles.searchIcon}
              />
              <TextInput
                style={styles.searchInput}
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search..."
                placeholderTextColor={colors.text.tertiary}
                autoCapitalize="none"
                autoCorrect={false}
                testID="model-search-input"
              />
              {searchQuery.length > 0 && (
                <Pressable onPress={() => setSearchQuery("")} hitSlop={8}>
                  <Ionicons
                    name="close-circle"
                    size={16}
                    color={colors.text.tertiary}
                  />
                </Pressable>
              )}
            </View>
          )}

          <ScrollView
            style={styles.scrollView}
            bounces={false}
            nestedScrollEnabled={true}
            keyboardShouldPersistTaps="always"
            showsVerticalScrollIndicator={filteredOptions.length > 6}
          >
            {filteredOptions.map((item) => {
              const isSelected = item.value === value;
              return (
                <Pressable
                  key={item.value}
                  onPress={() => handleSelect(item.value)}
                  // Use android_ripple for reliable tap detection on Android
                  android_ripple={{ color: "rgba(255, 179, 0, 0.10)", borderless: false }}
                  style={({ pressed }) => [
                    styles.optionItem,
                    isSelected && styles.optionItemSelected,
                    pressed && styles.optionItemPressed,
                  ]}
                >
                  <Text
                    style={[
                      styles.optionText,
                      isSelected && styles.optionTextSelected,
                    ]}
                    numberOfLines={2}
                  >
                    {item.label}
                  </Text>
                  {isSelected && (
                    <Ionicons name="checkmark" size={16} color={colors.accent.cyan} />
                  )}
                </Pressable>
              );
            })}
            {filteredOptions.length === 0 && (
              <Text style={styles.noResults}>No results</Text>
            )}
          </ScrollView>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginBottom: spacing.sm,
  },
  label: {
    color: colors.text.secondary,
    fontSize: 12,
    fontFamily: typography.bodySemiBold.fontFamily,
    marginBottom: spacing.xs,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "rgba(10, 14, 20, 0.72)",
    borderWidth: 1,
    borderColor: "rgba(255, 179, 0, 0.34)",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  pillPressed: {
    backgroundColor: "rgba(255, 179, 0, 0.08)",
    borderColor: "rgba(255, 179, 0, 0.34)",
  },
  pillText: {
    color: colors.text.primary,
    fontSize: 15,
    fontFamily: typography.body.fontFamily,
    flex: 1,
    marginRight: spacing.sm,
  },
  placeholderText: {
    color: colors.text.tertiary,
  },
  optionsList: {
    marginTop: 4,
    backgroundColor: "rgba(5, 7, 11, 0.97)",
    borderWidth: 1,
    borderColor: "rgba(255, 179, 0, 0.24)",
    borderRadius: 12,
    // No overflow:hidden — it clips touch targets on Android
  },
  searchContainer: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255, 179, 0, 0.26)",
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    color: colors.text.primary,
    fontSize: 14,
    fontFamily: typography.body.fontFamily,
    paddingVertical: 4,
  },
  scrollView: {
    maxHeight: 380,
  },
  optionItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255,255,255,0.05)",
  },
  optionItemSelected: {
    backgroundColor: "rgba(255, 179, 0, 0.10)",
  },
  optionItemPressed: {
    backgroundColor: "rgba(255, 179, 0, 0.06)",
  },
  optionText: {
    color: colors.text.primary,
    fontSize: 15,
    fontFamily: typography.body.fontFamily,
    flex: 1,
    marginRight: 8,
  },
  optionTextSelected: {
    color: colors.accent.cyan,
  },
  noResults: {
    color: colors.text.tertiary,
    fontSize: 14,
    fontFamily: typography.body.fontFamily,
    textAlign: "center",
    paddingVertical: 16,
  },
});
