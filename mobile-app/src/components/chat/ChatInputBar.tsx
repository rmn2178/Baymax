import React, { useState, useCallback } from "react";
import { View, TextInput, Pressable, StyleSheet, Image, ScrollView, type NativeSyntheticEvent, type TextInputContentSizeChangeEventData } from "react-native";
import { BlurView } from "expo-blur";
import { Ionicons } from "@expo/vector-icons";

import { colors } from "../../theme/colors";
import { typography } from "../../theme/typography";
import { spacing, radius } from "../../theme/spacing";

type Props = {
  value: string;
  onChangeText: (text: string) => void;
  onSend: () => void;
  onStop?: () => void;
  onMicPress?: () => void;
  onPickImage?: () => void;
  onTakePhoto?: () => void;
  onPickFile?: () => void;
  /** Currently attached image URIs (shown as thumbnails above the input). */
  attachedImages?: string[];
  onRemoveImage?: (index: number) => void;
  editable?: boolean;
  isThinking?: boolean;
  isRecording?: boolean;
};

export function ChatInputBar({
  value,
  onChangeText,
  onSend,
  onStop,
  onMicPress,
  onPickImage,
  onTakePhoto,
  onPickFile,
  attachedImages,
  onRemoveImage,
  editable = true,
  isThinking = false,
  isRecording = false,
}: Props) {
  const hasText = value.trim().length > 0;
  const hasAttachments = attachedImages && attachedImages.length > 0;
  const canSend = (hasText || hasAttachments) && !isThinking;

  // Auto-expand: track content height, cap at 5 rows (~120px)
  const MIN_INPUT_HEIGHT = 40;
  const MAX_INPUT_HEIGHT = 120; // ~5 rows at 15px font + padding
  const [inputHeight, setInputHeight] = useState(MIN_INPUT_HEIGHT);

  const handleContentSizeChange = useCallback(
    (e: NativeSyntheticEvent<TextInputContentSizeChangeEventData>) => {
      const contentHeight = e.nativeEvent.contentSize.height;
      setInputHeight(Math.min(Math.max(contentHeight, MIN_INPUT_HEIGHT), MAX_INPUT_HEIGHT));
    },
    [],
  );

  const handleChangeText = (text: string) => {
    onChangeText(text);
    // Reset height when text is cleared
    if (!text) setInputHeight(MIN_INPUT_HEIGHT);
  };


  return (
    <BlurView intensity={28} tint="dark" style={styles.container}>
      {/* Image attachment preview strip */}
      {hasAttachments && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.attachmentStrip}
          contentContainerStyle={styles.attachmentStripContent}
        >
          {attachedImages!.map((uri, idx) => (
            <View key={`att-${idx}`} style={styles.thumbnailContainer}>
              <Image
                source={{ uri: uri.startsWith("/") ? `file://${uri}` : uri }}
                style={styles.thumbnail}
                resizeMode="cover"
              />
              <Pressable
                testID={`remove-image-${idx}`}
                onPress={() => onRemoveImage?.(idx)}
                style={styles.thumbnailRemove}
              >
                <Ionicons name="close-circle" size={20} color="rgba(255, 59, 48, 0.92)" />
              </Pressable>
            </View>
          ))}
        </ScrollView>
      )}
      <View style={styles.inner}>
        {/* Attachment action buttons */}
        <View style={styles.attachActions}>
          {onPickImage && (
            <Pressable
              testID="chat-pick-image"
              onPress={onPickImage}
              disabled={isThinking}
              style={styles.attachButton}
            >
              <Ionicons name="image-outline" size={22} color={colors.accent.cyan} />
            </Pressable>
          )}
          {onTakePhoto && (
            <Pressable
              testID="chat-take-photo"
              onPress={onTakePhoto}
              disabled={isThinking}
              style={styles.attachButton}
            >
              <Ionicons name="camera-outline" size={22} color={colors.accent.cyan} />
            </Pressable>
          )}
          {onPickFile && (
            <Pressable
              testID="chat-pick-file"
              onPress={onPickFile}
              disabled={isThinking}
              style={styles.attachButton}
            >
              <Ionicons name="document-outline" size={20} color={colors.accent.cyan} />
            </Pressable>
          )}
        </View>
        <TextInput
          testID="chat-input"
          value={value}
          onChangeText={handleChangeText}
          onSubmitEditing={onSend}
          onContentSizeChange={handleContentSizeChange}
          returnKeyType="send"
          blurOnSubmit={false}
          multiline
          submitBehavior="submit"
          placeholder={isThinking ? "Baymax is thinking..." : "Message Baymax..."}
          placeholderTextColor={
            isThinking ? colors.accent.violet : colors.text.tertiary
          }
          editable={editable && !isThinking}
          maxLength={8000}
          style={[styles.input, { height: inputHeight }]}
        />
        {isRecording ? (
          <Pressable
            testID="chat-mic-stop-button"
            onPress={onMicPress}
            style={styles.recordingButton}
          >
            <Ionicons
              name="stop-circle"
              size={24}
              color="#FF3B30"
            />
          </Pressable>
        ) : isThinking && onStop ? (
          <Pressable
            testID="chat-stop-button"
            onPress={onStop}
            style={styles.stopButton}
          >
            <Ionicons
              name="stop"
              size={18}
              color="#FF3B30"
            />
          </Pressable>
        ) : canSend ? (
          <Pressable
            testID="chat-send-button"
            onPress={onSend}
            disabled={isThinking}
            style={styles.sendButton}
          >
            <Ionicons
              name="arrow-up"
              size={20}
              color={colors.base.spaceBlack}
            />
          </Pressable>
        ) : (
          <Pressable
            testID="chat-mic-button"
            onPress={onMicPress}
            style={styles.micButton}
          >
            <Ionicons
              name="mic-outline"
              size={22}
              color={colors.accent.cyan}
            />
          </Pressable>
        )}
      </View>
    </BlurView>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: radius.xl,
    overflow: "hidden",
    backgroundColor: colors.glass.fill,
    borderWidth: 1,
    borderColor: colors.glass.border,
  },
  attachmentStrip: {
    maxHeight: 72,
    borderBottomWidth: 0.5,
    borderBottomColor: "rgba(255, 179, 0, 0.12)",
  },
  attachmentStripContent: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    gap: 8,
  },
  thumbnailContainer: {
    position: "relative",
  },
  thumbnail: {
    width: 56,
    height: 56,
    borderRadius: 10,
    backgroundColor: "rgba(255, 255, 255, 0.09)",
  },
  thumbnailRemove: {
    position: "absolute",
    top: -6,
    right: -6,
    backgroundColor: "rgba(0, 0, 0, 0.6)",
    borderRadius: 10,
  },
  inner: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    gap: 4,
  },
  attachActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  attachButton: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 16,
  },
  input: {
    flex: 1,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    color: colors.text.primary,
    fontFamily: typography.body.fontFamily,
    fontSize: 15,
    backgroundColor: "transparent",
    textAlignVertical: "top",
  },
  sendButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.accent.cyan,
  },
  stopButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255, 59, 48, 0.16)",
    borderWidth: 1,
    borderColor: "rgba(255, 59, 48, 0.34)",
  },
  micButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255, 179, 0, 0.15)",
    borderWidth: 1,
    borderColor: "rgba(255, 179, 0, 0.24)",
  },
  recordingButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255, 59, 48, 0.16)",
    borderWidth: 1,
    borderColor: "rgba(255, 59, 48, 0.34)",
  },
});
