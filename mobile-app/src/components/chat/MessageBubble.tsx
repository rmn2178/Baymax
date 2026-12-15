import React, { useMemo, useCallback, useState, useEffect, useRef } from "react";
import { View, StyleSheet, Linking, Text, Image, Pressable, Dimensions } from "react-native";
import * as Clipboard from "expo-clipboard";
import { BlurView } from "expo-blur";
import { Ionicons } from "@expo/vector-icons";
import Markdown from "react-native-markdown-display";
import MarkdownIt from "markdown-it";

import { colors } from "../../theme/colors";
import { typography } from "../../theme/typography";
import { radius } from "../../theme/spacing";

/** Map tool names to appropriate Ionicons + color.
 *  Always returns the tool-specific icon; tints green/red based on done/failed state. */
function getToolIcon(toolName: string, isDone: boolean, isFailed: boolean): { icon: string; color: string } {
  const name = toolName.toLowerCase().replace(/[^a-z_]/g, "");
  // Pick icon by tool name
  let icon = "flash-outline";
  let baseColor = "#FFB300";
  if (name.includes("date") || name.includes("time") || name.includes("clock")) { icon = "time"; baseColor = "#FFB300"; }
  else if (name.includes("battery") || name.includes("power")) { icon = "battery-half"; baseColor = "#7BEA6B"; }
  else if (name.includes("camera") || name.includes("photo")) { icon = "camera"; baseColor = "#E8A85D"; }
  else if (name.includes("screenshot")) { icon = "phone-portrait"; baseColor = "#E8A85D"; }
  else if (name.includes("location") || name.includes("gps") || name.includes("map")) { icon = "location"; baseColor = "#E85D7B"; }
  else if (name.includes("weather")) { icon = "cloud"; baseColor = "#FFB300"; }
  else if (name.includes("calendar") || name.includes("event")) { icon = "calendar"; baseColor = "#B85DE8"; }
  else if (name.includes("contact")) { icon = "people"; baseColor = "#00E5FF"; }
  else if (name.includes("sms") || name.includes("message")) { icon = "chatbubble"; baseColor = "#5DE88B"; }
  else if (name.includes("call") || name.includes("phone")) { icon = "call"; baseColor = "#5DE88B"; }
  else if (name.includes("email") || name.includes("mail")) { icon = "mail"; baseColor = "#E8D45D"; }
  else if (name.includes("alarm") || name.includes("timer") || name.includes("remind")) { icon = "alarm"; baseColor = "#E8A85D"; }
  else if (name.includes("wifi") || name.includes("network")) { icon = "wifi"; baseColor = "#00E5FF"; }
  else if (name.includes("bluetooth")) { icon = "bluetooth"; baseColor = "#FF8C00"; }
  else if (name.includes("volume") || name.includes("sound") || name.includes("music")) { icon = "volume-medium"; baseColor = "#B85DE8"; }
  else if (name.includes("bright")) { icon = "sunny"; baseColor = "#E8E05D"; }
  else if (name.includes("flash")) { icon = "flashlight"; baseColor = "#E8E05D"; }
  else if (name.includes("vibrat")) { icon = "phone-portrait"; baseColor = "#A0A0A0"; }
  else if (name.includes("clipboard")) { icon = "clipboard"; baseColor = "#D6BC8A"; }
  else if (name.includes("file") || name.includes("document") || name.includes("pdf")) { icon = "document"; baseColor = "#D6BC8A"; }
  else if (name.includes("download")) { icon = "download"; baseColor = "#00E5FF"; }
  else if (name.includes("search") || name.includes("web_search") || name.includes("brave")) { icon = "search"; baseColor = "#FFB300"; }
  else if (name.includes("browser") || name.includes("web") || name.includes("url") || name.includes("scrape") || name.includes("fetch")) { icon = "globe"; baseColor = "#FFB300"; }
  else if (name.includes("app") || name.includes("launch") || name.includes("intent")) { icon = "apps"; baseColor = "#B8B8B8"; }
  else if (name.includes("shell") || name.includes("code") || name.includes("exec")) { icon = "terminal"; baseColor = "#7BEA6B"; }
  else if (name.includes("calculator") || name.includes("math")) { icon = "calculator"; baseColor = "#E8D45D"; }
  else if (name.includes("translate")) { icon = "language"; baseColor = "#00E5FF"; }
  else if (name.includes("qr") || name.includes("barcode") || name.includes("scan")) { icon = "qr-code"; baseColor = "#E8A85D"; }
  else if (name.includes("nfc")) { icon = "radio"; baseColor = "#FF8C00"; }
  else if (name.includes("sensor") || name.includes("system") || name.includes("info") || name.includes("storage")) { icon = "hardware-chip"; baseColor = "#D6BC8A"; }
  else if (name.includes("share") || name.includes("social") || name.includes("telegram") || name.includes("whatsapp") || name.includes("twitter") || name.includes("instagram")) { icon = "share-social"; baseColor = "#5DE88B"; }
  else if (name.includes("notif")) { icon = "notifications"; baseColor = "#E8A85D"; }
  else if (name.includes("setting") || name.includes("config")) { icon = "settings"; baseColor = "#A0A0A0"; }
  else if (name.includes("image") || name.includes("gallery") || name.includes("media") || name.includes("ocr")) { icon = "image"; baseColor = "#E8A85D"; }
  else if (name.includes("summar")) { icon = "reader"; baseColor = "#B85DE8"; }
  else if (name.includes("cron") || name.includes("schedule")) { icon = "timer"; baseColor = "#E8D45D"; }
  else if (name.includes("geofence")) { icon = "navigate"; baseColor = "#E85D7B"; }
  else if (name.includes("rss") || name.includes("feed")) { icon = "newspaper"; baseColor = "#E8A85D"; }
  else if (name.includes("uninstall") || name.includes("delete") || name.includes("clear")) { icon = "trash"; baseColor = "#FF3B30"; }
  else if (name.includes("rotat")) { icon = "sync"; baseColor = "#D6BC8A"; }
  else if (name.includes("write") || name.includes("create") || name.includes("compose")) { icon = "create"; baseColor = "#00E5FF"; }
  else if (name.includes("read") || name.includes("list")) { icon = "list"; baseColor = "#D6BC8A"; }

  // Use filled variant when done, outline when running
  const iconName = isDone ? icon : `${icon}-outline`;
  // Tint: green when success, red when failed, base color when running
  const color = isFailed ? "#FF3B30" : isDone ? "#50D0A0" : baseColor;
  return { icon: iconName, color };
}

/** Sanitize content-parts arrays like [{'type':'text','text':'...'}] into plain text.
 *  Handles recursive nesting: [{'type':'text','text':"[{'type':'text','text':'actual'}]"}] */
const CONTENT_PARTS_RE = /^\s*\[\s*\{.*['"]type['"]\s*:\s*['"]text['"]/;
function sanitizeContent(text: string | undefined): string {
  if (!text) return "";
  const trimmed = text.trim();
  if (!trimmed.startsWith("[") || !CONTENT_PARTS_RE.test(trimmed)) return text;
  try {
    const normalized = trimmed.replace(/'/g, '"');
    const arr = JSON.parse(normalized) as Array<{ type?: string; text?: string }>;
    const texts = arr
      .filter((p) => p.type === "text" && p.text)
      .map((p) => {
        // Recursively sanitize nested content-parts
        const inner = p.text!.trim();
        if (inner.startsWith("[") && CONTENT_PARTS_RE.test(inner)) {
          return sanitizeContent(inner);
        }
        return p.text!;
      })
      .filter((t) => t.length > 0);
    return texts.length > 0 ? texts.join("\n") : "";
  } catch {
    return text;
  }
}

/** Strip raw API error JSON and format user-friendly */
function sanitizeErrorContent(text: string): string {
  // Match {"error":{"message":"...","code":NNN}} patterns
  const match = text.match(/\{["']error["']\s*:\s*\{["']message["']\s*:\s*["']([^"']+)["']/);
  if (match) {
    const code = text.match(/["']code["']\s*:\s*(\d+)/);
    const codeStr = code ? ` (${code[1]})` : "";
    return `API Error${codeStr}: ${match[1]}`;
  }
  return text;
}

export type MessageRole = "user" | "assistant" | "thinking" | "tool_call" | "system";

export type Message = {
  id: string;
  role: MessageRole;
  content: string;
  timestamp: number;
  isStreaming?: boolean;
  isError?: boolean;
  /** Image URIs attached to this message (user photos, agent outputs). */
  imageUris?: string[];
  /** Content type for differentiated rendering */
  contentType?: "text" | "thinking" | "tool_call" | "tool_result";
  /** Elapsed thinking time in seconds (set when thinking completes) */
  thinkingElapsedSeconds?: number;
  /** Timestamp when thinking started (for live timer during streaming) */
  thinkingStartedAt?: number;
};

type Props = {
  message: Message;
  index: number;
};

const MARKDOWN_PARSER = new MarkdownIt({
  breaks: true,
  linkify: true,
  typographer: true,
}).disable(["table"]);

/** Live elapsed-time header for thinking bubbles */
function ThinkingHeader({ isStreaming, startedAt, elapsedSeconds }: {
  isStreaming: boolean;
  startedAt?: number;
  elapsedSeconds?: number;
}) {
  const [elapsed, setElapsed] = useState(() =>
    startedAt ? Math.round((Date.now() - startedAt) / 1000) : (elapsedSeconds ?? 0)
  );
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (isStreaming && startedAt) {
      // Tick every second while thinking is streaming
      setElapsed(Math.round((Date.now() - startedAt) / 1000));
      intervalRef.current = setInterval(() => {
        setElapsed(Math.round((Date.now() - startedAt) / 1000));
      }, 1000);
      return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
    } else {
      // Thinking finished — use final elapsed
      if (intervalRef.current) clearInterval(intervalRef.current);
      if (elapsedSeconds != null) setElapsed(elapsedSeconds);
    }
  }, [isStreaming, startedAt, elapsedSeconds]);

  const label = isStreaming
    ? `Thinking${elapsed > 0 ? ` ${elapsed}s` : ""}`
    : `Thought for ${elapsed}s`;

  return (
    <View style={thinkingHeaderStyles.row}>
      <Text style={thinkingHeaderStyles.icon}>🧠</Text>
      <Text style={thinkingHeaderStyles.label}>{label}</Text>
    </View>
  );
}

const thinkingHeaderStyles = StyleSheet.create({
  row: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 6,
    marginBottom: 2,
  },
  icon: { fontSize: 13 },
  label: {
    color: colors.text.secondary,
    fontFamily: typography.mono.fontFamily,
    fontSize: 12,
    letterSpacing: 0.5,
    textTransform: "uppercase" as const,
  },
});

export function MessageBubble({ message, index }: Props) {
  const isUser = message.role === "user";
  const isSystem = message.role === "system";
  const isThinking = message.contentType === "thinking" || message.role === "thinking";
  const isToolCall = message.contentType === "tool_call" || message.contentType === "tool_result" || message.role === "tool_call";
  const [copied, setCopied] = useState(false);

  // Sanitize content: strip control tokens, raw JSON arrays, API errors, think tags
  const displayContent = useMemo(() => {
    let content = message.content || "";
    // Strip model control tokens (Qwen, Kimi, DeepSeek, Llama style)
    content = content.replace(/<\|(?:tool_call_end|tool_calls_section_end|tool_sep|im_end|im_start|endoftext|eot_id|end_of_turn|end|pad|unk|assistant|user|system)\|>/g, "");
    // Strip Qwen-style XML tool call blocks leaked as raw text
    content = content.replace(/<tool_call>[\s\S]*?<\/tool_call>/g, "");
    // Sanitize content-parts arrays
    content = sanitizeContent(content);
    // If still looks like content-parts garbage after sanitization, nuke it
    if (/^\s*\[?\s*\{?\s*['"]type['"]\s*:\s*['"]text['"]/.test(content.trim())) {
      content = "";
    }
    // Strip think tags from non-thinking messages
    if (!isThinking) {
      content = content.replace(/<\/?think>/g, "").trim();
    }
    // Clean up raw API error JSON in error messages
    if (message.isError || content.includes('"error"') || content.includes("'error'")) {
      content = sanitizeErrorContent(content);
    }
    return content.trim();
  }, [message.content, message.isError, isThinking]);

  const handleLongPress = useCallback(() => {
    if (displayContent) {
      Clipboard.setStringAsync(displayContent);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  }, [message.content]);

  const markdownStyles = useMemo(
    () => ({
      body: {
        color: colors.text.primary,
        fontFamily: typography.body.fontFamily,
        fontSize: 15,
        lineHeight: 22,
      },
      paragraph: { marginTop: 0, marginBottom: 8 },
      heading1: {
        fontFamily: typography.display.fontFamily,
        fontSize: 22,
        lineHeight: 28,
        marginBottom: 8,
        letterSpacing: 1,
      },
      heading2: {
        fontFamily: typography.display.fontFamily,
        fontSize: 18,
        lineHeight: 24,
        marginBottom: 8,
        letterSpacing: 0.5,
      },
      heading3: {
        fontFamily: typography.bodySemiBold.fontFamily,
        fontSize: 16,
        lineHeight: 22,
        marginBottom: 6,
      },
      strong: { fontFamily: typography.bodySemiBold.fontFamily },
      em: { fontStyle: "italic" as const },
      code_inline: {
        fontFamily: typography.mono.fontFamily,
        backgroundColor: "rgba(255, 255, 255, 0.08)",
        paddingHorizontal: 5,
        paddingVertical: 2,
        borderRadius: 4,
        fontSize: 13,
      },
      fence: {
        fontFamily: typography.mono.fontFamily,
        backgroundColor: "rgba(255, 255, 255, 0.06)",
        borderWidth: 1,
        borderColor: "rgba(255, 255, 255, 0.10)",
        borderRadius: radius.md,
        paddingHorizontal: 12,
        paddingVertical: 10,
        fontSize: 13,
      },
      code_block: {
        fontFamily: typography.mono.fontFamily,
        backgroundColor: "rgba(255, 255, 255, 0.06)",
        borderWidth: 1,
        borderColor: "rgba(255, 255, 255, 0.10)",
        borderRadius: radius.md,
        paddingHorizontal: 12,
        paddingVertical: 10,
        fontSize: 13,
      },
      link: { color: colors.accent.cyan, textDecorationLine: "underline" as const },
    }),
    [],
  );

  const hasImages = message.imageUris && message.imageUris.length > 0;
  const maxImageWidth = Dimensions.get("window").width * 0.65;

  const bubbleContent = (
    <View
      testID={
        message.isError ? "chat-error-message"
        : isThinking ? "chat-bubble-thinking"
        : isToolCall ? "chat-bubble-tool"
        : isUser ? "chat-bubble-user"
        : "chat-bubble-agent"
      }
      style={[
        styles.bubble,
        isUser ? styles.userBubble
          : isSystem ? styles.systemBubble
          : isThinking ? styles.thinkingBubble
          : isToolCall ? styles.toolCallBubble
          : styles.assistantBubble,
        hasImages && styles.imageBubble,
      ]}
    >
      <BlurView
        intensity={isUser ? 8 : isThinking || isToolCall ? 6 : 12}
        tint="dark"
        style={styles.blurFill}
      />
      <View style={styles.bubbleContent}>
        {/* Thinking header with live timer */}
        {isThinking && (
          <ThinkingHeader
            isStreaming={!!message.isStreaming}
            startedAt={message.thinkingStartedAt}
            elapsedSeconds={message.thinkingElapsedSeconds}
          />
        )}
        {/* Tool call header */}
        {isToolCall && (() => {
          const toolName = (message.content?.split('\n')[0] ?? "").replace(/^[⚡✓✗]\s*/, "").replace(/\s*failed$/, "").trim() || "Tool";
          const isDone = message.contentType === "tool_result";
          const isFailed = !!(message.content?.includes("failed") || message.content?.startsWith("✗"));
          const { icon, color } = getToolIcon(toolName, isDone, isFailed);
          return (
            <View style={styles.metaRow}>
              <Ionicons name={icon as any} size={16} color={color} />
              <Text style={[styles.metaLabel, { color }]}>
                {toolName}
              </Text>
            </View>
          );
        })()}
        {/* Render attached images */}
        {hasImages && (
          <View style={styles.imageContainer}>
            {message.imageUris!.map((uri, idx) => (
              <Pressable
                key={`img-${idx}`}
                testID={`chat-image-${idx}`}
                onPress={() => {
                  // Could open a full-screen image viewer
                }}
              >
                <Image
                  source={{ uri: uri.startsWith("/") ? `file://${uri}` : uri }}
                  style={[styles.attachedImage, { width: maxImageWidth, height: maxImageWidth * 0.75 }]}
                  resizeMode="cover"
                />
              </Pressable>
            ))}
          </View>
        )}
        {/* Render text content */}
        {displayContent ? (
          isToolCall ? (() => {
            // Tool call: first line = name (in header), rest = params/result
            const lines = displayContent.split('\n');
            const bodyText = lines.slice(1).join('\n').trim();
            return bodyText ? (
              <Text style={styles.toolCallBody}>{bodyText}</Text>
            ) : null;
          })() :
          isThinking ? (
            <Text style={styles.thinkingText}>{displayContent.replace(/<\/?think>/g, "").trim()}</Text>
          ) : message.isStreaming && !isUser ? (
            <Text style={styles.streamingText}>{displayContent || "..."}</Text>
          ) : (
            <Markdown
              markdownit={MARKDOWN_PARSER}
              style={markdownStyles}
              onLinkPress={(url) => {
                void Linking.openURL(url);
                return false;
              }}
            >
              {displayContent}
            </Markdown>
          )
        ) : null}
      </View>
    </View>
  );

  return (
    <Pressable onLongPress={handleLongPress} delayLongPress={400}>
      {bubbleContent}
      {copied && (
        <Text style={styles.copiedToast}>Copied</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bubble: {
    maxWidth: "80%",
    borderRadius: 16,
    borderWidth: 1,
    overflow: "hidden",
  },
  blurFill: {
    ...StyleSheet.absoluteFillObject,
  },
  bubbleContent: {
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  streamingText: {
    color: colors.text.primary,
    fontFamily: typography.body.fontFamily,
    fontSize: 15,
    lineHeight: 22,
  },
  userBubble: {
    alignSelf: "flex-end",
    backgroundColor: "rgba(90, 70, 30, 0.12)",
    borderColor: "rgba(90, 70, 30, 0.15)",
    borderTopRightRadius: 4,
  },
  assistantBubble: {
    alignSelf: "flex-start",
    backgroundColor: "rgba(26, 18, 6, 0.46)",
    borderColor: "rgba(255, 179, 0, 0.20)",
    borderTopLeftRadius: 4,
  },
  systemBubble: {
    alignSelf: "flex-start",
    backgroundColor: "rgba(255, 179, 0, 0.14)",
    borderColor: "rgba(255, 179, 0, 0.34)",
    borderTopLeftRadius: 4,
    maxWidth: "90%",
  },
  thinkingBubble: {
    alignSelf: "flex-start",
    backgroundColor: "rgba(90, 58, 138, 0.25)",
    borderColor: "rgba(120, 80, 180, 0.40)",
    borderTopLeftRadius: 4,
    borderWidth: 1,
  },
  toolCallBubble: {
    alignSelf: "flex-start",
    backgroundColor: "rgba(255, 179, 0, 0.16)",
    borderColor: "rgba(255, 179, 0, 0.34)",
    borderTopLeftRadius: 4,
    paddingVertical: 4,
    paddingHorizontal: 8,
    marginBottom: 4,
  },
  metaRow: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 6,
    marginBottom: 2,
  },
  metaIcon: {
    fontSize: 13,
  },
  metaLabel: {
    color: colors.text.secondary,
    fontFamily: typography.mono.fontFamily,
    fontSize: 12,
    letterSpacing: 0.5,
    textTransform: "uppercase" as const,
  },
  metaLabelSuccess: {
    color: colors.semantic?.success || "#50D0A0",
  },
  toolCallBody: {
    color: "rgba(255, 209, 102, 0.75)",
    fontFamily: typography.mono.fontFamily,
    fontSize: 11,
    lineHeight: 16,
    marginTop: 4,
  },
  thinkingText: {
    color: "rgba(200, 180, 255, 0.92)",
    fontFamily: typography.body.fontFamily,
    fontSize: 14,
    lineHeight: 20,
    fontStyle: "italic" as const,
  },
  copiedToast: {
    position: "absolute" as const,
    bottom: -18,
    alignSelf: "center" as const,
    color: "rgba(80, 208, 160, 0.9)",
    fontFamily: typography.mono.fontFamily,
    fontSize: 10,
    letterSpacing: 0.5,
  },
  imageBubble: {
    maxWidth: "85%",
  },
  imageContainer: {
    gap: 6,
    marginBottom: 4,
  },
  attachedImage: {
    borderRadius: 12,
    backgroundColor: "rgba(255, 255, 255, 0.05)",
  },
});
