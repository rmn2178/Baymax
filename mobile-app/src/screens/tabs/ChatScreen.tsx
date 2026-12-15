/**
 * ChatScreen - transparent chat overlay on the neural swarm.
 *
 * The swarm background is dimmed/receded (via RootNavigator opacity).
 * Chat bubbles float on top with glass-like translucency.
 * All elements feel managed by the swarm - glass panels, no solid fills.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View, FlatList, Text, Platform, StyleSheet, Alert, Pressable, Keyboard, Modal, ScrollView, DeviceEventEmitter } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  withSequence,
  Easing,
} from "react-native-reanimated";
import { BlurView } from "expo-blur";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as ImagePicker from "expo-image-picker";

import { colors } from "../../theme/colors";
import { typography } from "../../theme/typography";
import { spacing } from "../../theme/spacing";
import { MessageBubble, type Message } from "../../components/chat/MessageBubble";
import { ChatInputBar } from "../../components/chat/ChatInputBar";
import { ThoughtGroup } from "../../components/chat/ThoughtGroup";
import {
  groupMessagesForDisplay,
  type DisplayItem,
  type ThoughtGroupData,
} from "../../utils/messageGrouping";
import { runAgentTurnStream } from "../../runtime/session";
import { stopAgent, quickLlmCall, clearSessionApprovals, startNewConversation } from "../../native/baymaxAgent";
import { swarmDirector } from "../../swarm/SwarmDirector";
import { swarmStore } from "../../swarm/SwarmController";
import { useVoiceRecording } from "../../hooks/useVoiceRecording";
import { loadAgentConfig } from "../../state/baymax";
import {
  getConversationIndex,
  getConversationMessages,
  saveConversationMessages,
  createConversation,
  deleteConversation,
  migrateLegacyChat,
  syncToLegacyKey,
  markConversationRead,
  getTotalUnreadCount,
  setActiveConversationId,
  CHAT_STORAGE_UPDATED_EVENT,
  type ConversationMeta,
  type ConversationMessage,
} from "../../utils/chatHistoryStorage";

const STORAGE_KEY = "baymax:chat:messages:v1";
const DEBOUNCE_MS = 300;

/** Format raw error messages into user-friendly chat messages */
function formatChatError(raw: string): string {
  if (raw.includes("Missing Authentication") || raw.includes("401")) {
    return "🔑 **Authentication failed**\n\nYour API key may be missing or invalid.\n\n**How to fix:** Go to Config → check your API Key and Provider settings.";
  }
  if (raw.includes("BadRequestError") || raw.includes("400")) {
    return "⚠️ **Request error**\n\nThe AI service couldn't process the last message.\n\n**How to fix:** Try starting a **New Chat** (tap ✏️ top right). If it persists, try a different model.";
  }
  if (raw.includes("429") || raw.includes("rate limit") || raw.includes("RATE_LIMIT")) {
    return "⏳ **Rate limited**\n\nToo many requests. Please wait a moment and try again.";
  }
  if (raw.includes("402") || raw.includes("insufficient_quota")) {
    return "💳 **Quota exhausted**\n\nYour API plan has run out of credits. Check your provider's billing dashboard.";
  }
  if (raw.includes("500") || raw.includes("502") || raw.includes("503") || raw.includes("Internal Server Error")) {
    return "🔧 **Service temporarily unavailable**\n\nThe AI service is having issues. Please try again in a minute.";
  }
  if (raw.includes("No response from the AI") || raw.includes("model may be loading")) {
    return "⏱️ **No response received**\n\nThe AI model may still be loading or the connection was lost.\n\n**How to fix:** Wait a moment and try again, or check your Config settings.";
  }
  if (raw.includes("stopped responding")) {
    return "⏱️ **Model stopped responding**\n\nThe AI model stopped sending data mid-response.\n\n**How to fix:** Try sending your message again. If it persists, try a different model.";
  }
  if (raw.includes("timeout") || raw.includes("Timeout") || raw.includes("TIMEOUT")) {
    return "⏱️ **Request timed out**\n\nCheck your internet connection and try again.";
  }
  if (raw.includes("AGENT_NOT_RUNNING") || raw.includes("not started")) {
    return "⚙️ **Agent not running**\n\nThe AI agent isn't started yet. Go to Config → set up a Provider and tap Apply.";
  }
  if (raw.includes("No provider")) {
    return "⚙️ **No AI provider configured**\n\nGo to Config → set a Provider and API Key, then tap Apply.";
  }
  // Strip raw JSON from error
  if (raw.includes("{\"error\"")) {
    const match = raw.match(/"message"\s*:\s*"([^"]+)"/);
    if (match) return `😕 **Error:** ${match[1]}\n\nTry starting a New Chat or check your Config settings.`;
  }
  return `😕 Something went wrong: ${raw.slice(0, 150)}\n\nTry starting a **New Chat** or check your Config.`;
}

/**
 * Generate a short, descriptive chat title via LLM.
 * Returns the generated title so caller can update UI state.
 */
async function generateChatTitle(convId: string, userMsg: string, assistantReply: string): Promise<string | null> {
  console.log("[chat-title] generating for:", userMsg.slice(0, 40));
  try {
    // Try LLM first (returns "" for local models)
    const context = assistantReply
      ? `User: ${userMsg.slice(0, 150)}\nAssistant: ${assistantReply.slice(0, 150)}`
      : `User: ${userMsg.slice(0, 200)}`;
    const prompt = `Generate a short title (3-6 words) for this chat:\n\n${context}`;
    const title = await quickLlmCall(prompt, "Reply with ONLY a short chat title. No quotes, no period.");
    console.log("[chat-title] LLM returned:", JSON.stringify(title));
    const cleaned = title.trim().replace(/^["']+|["']+$/g, "").replace(/\.$/,"").slice(0, 60);
    if (cleaned.length >= 3 && cleaned !== "New Chat") {
      const { updateConversationMeta: updateMeta } = await import("../../utils/chatHistoryStorage");
      await updateMeta(convId, { title: cleaned });
      console.log("[chat-title] set LLM title:", cleaned);
      return cleaned;
    }
  } catch (e: any) {
    console.log("[chat-title] LLM error:", e?.message);
  }

  // Fallback: extract meaningful words from user message
  try {
    const words = userMsg.replace(/[^\w\s']/g, "").trim().split(/\s+/).filter(w => w.length > 2);
    const fallback = words.slice(0, 6).join(" ");
    if (fallback.length >= 3) {
      const titleText = fallback.charAt(0).toUpperCase() + fallback.slice(1);
      const { updateConversationMeta: updateMeta } = await import("../../utils/chatHistoryStorage");
      await updateMeta(convId, { title: titleText });
      console.log("[chat-title] set fallback title:", titleText);
      return titleText;
    }
  } catch { /* ignore */ }
  return null;
}

/** Stable separator - avoid anonymous arrow in FlatList prop */
function ItemSeparator() {
  return <View style={{ height: spacing.sm }} />;
}

type ChatStoragePayload = {
  sessionId: string | null;
  messages: Message[];
};

function ThinkingIndicator() {
  const dot1 = useSharedValue(0.3);
  const dot2 = useSharedValue(0.3);
  const dot3 = useSharedValue(0.3);

  useEffect(() => {
    dot1.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 400, easing: Easing.inOut(Easing.ease) }),
        withTiming(0.3, { duration: 400, easing: Easing.inOut(Easing.ease) })
      ), -1, false
    );
    const t1 = setTimeout(() => {
      dot2.value = withRepeat(
        withSequence(
          withTiming(1, { duration: 400, easing: Easing.inOut(Easing.ease) }),
          withTiming(0.3, { duration: 400, easing: Easing.inOut(Easing.ease) })
        ), -1, false
      );
    }, 150);
    const t2 = setTimeout(() => {
      dot3.value = withRepeat(
        withSequence(
          withTiming(1, { duration: 400, easing: Easing.inOut(Easing.ease) }),
          withTiming(0.3, { duration: 400, easing: Easing.inOut(Easing.ease) })
        ), -1, false
      );
    }, 300);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, []);

  const d1 = useAnimatedStyle(() => ({ opacity: dot1.value, transform: [{ scale: 0.8 + dot1.value * 0.4 }] }));
  const d2 = useAnimatedStyle(() => ({ opacity: dot2.value, transform: [{ scale: 0.8 + dot2.value * 0.4 }] }));
  const d3 = useAnimatedStyle(() => ({ opacity: dot3.value, transform: [{ scale: 0.8 + dot3.value * 0.4 }] }));

  return (
    <View style={thinkingStyles.container} testID="chat-typing-indicator">
      <View style={thinkingStyles.bubble}>
        <Animated.View style={[thinkingStyles.dot, d1]} />
        <Animated.View style={[thinkingStyles.dot, d2]} />
        <Animated.View style={[thinkingStyles.dot, d3]} />
      </View>
    </View>
  );
}

const thinkingStyles = StyleSheet.create({
  container: { alignSelf: "flex-start", paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
  bubble: {
    flexDirection: "row", gap: 6, paddingVertical: 14, paddingHorizontal: 18,
    borderRadius: 18, borderTopLeftRadius: 4,
    backgroundColor: "rgba(255, 179, 0, 0.08)",
    borderWidth: 0.5, borderColor: "rgba(255, 140, 0, 0.12)",
  },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accent.violet },
});

export function ChatScreen({ isActive }: { isActive?: boolean }) {
  const insets = useSafeAreaInsets();
  const [messages, setMessages] = useState<Message[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [isThinking, setIsThinking] = useState(false);
  const isThinkingRef = useRef(false);
  const [attachedImages, setAttachedImages] = useState<string[]>([]);

  // ── Multi-conversation state ──
  const [showChatList, setShowChatList] = useState(false);
  const [conversations, setConversations] = useState<ConversationMeta[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const activeConvRef = useRef<string | null>(null);
  const [unreadTotal, setUnreadTotal] = useState(0);
  // Tool approval prompts are rendered by the global <ToolApprovalModal/>
  // mounted in RootNavigator and backed by `toolApprovalStore`. See C1/M8.
  // Track keyboard to remove dock clearance when keyboard is visible (dock hides itself).
  // With adjustPan, Keyboard events fire reliably (unlike adjustResize on MIUI).
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  useEffect(() => {
    const showSub = Keyboard.addListener("keyboardDidShow", () => setKeyboardVisible(true));
    const hideSub = Keyboard.addListener("keyboardDidHide", () => setKeyboardVisible(false));
    return () => { showSub.remove(); hideSub.remove(); };
  }, []);
  const flatListRef = useRef<FlatList>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sessionRef = useRef<string | null>(null);
  const activeToolCallIdRef = useRef<string | null>(null);
  const activeToolResultIdRef = useRef<string | null>(null);

  const hasStreamingMessagesRef = useRef(false);

  const scheduleScrollToBottomIfStreaming = useCallback((delay = 0) => {
    if (!hasStreamingMessagesRef.current) return;
    setTimeout(() => {
      if (hasStreamingMessagesRef.current) {
        flatListRef.current?.scrollToEnd({ animated: false });
      }
    }, delay);
  }, []);

  // ── Mic-to-text for chat input ──
  const [isRecording, setIsRecording] = useState(false);
  const [voiceProvider, setVoiceProvider] = useState<"android" | "deepgram" | "whisper">("android");
  const [deepgramKey, setDeepgramKey] = useState("");
  const voiceConfigLoaded = useRef(false);

  // Load voice config once
  useEffect(() => {
    if (voiceConfigLoaded.current) return;
    voiceConfigLoaded.current = true;
    loadAgentConfig().then((cfg) => {
      const provider = cfg.voiceProvider ?? "android";
      if (provider === "deepgram" || provider === "android" || provider === "whisper") {
        setVoiceProvider(provider);
      }
      setDeepgramKey(cfg.sttApiKey || cfg.deepgramApiKey || "");
    }).catch(() => {});
  }, []);

  const voice = useVoiceRecording({
    voiceProvider,
    deepgramApiKey: deepgramKey,
  });

  // Watch for final transcript → put in draft
  const prevTranscriptRef = useRef("");
  useEffect(() => {
    if (isRecording && voice.transcript && voice.transcript !== prevTranscriptRef.current) {
      prevTranscriptRef.current = voice.transcript;
      setDraft((prev) => {
        const trimmed = prev.trim();
        return trimmed ? `${trimmed} ${voice.transcript}` : voice.transcript;
      });
    }
  }, [voice.transcript, isRecording]);

  // When STT goes idle after recording, stop recording mode
  useEffect(() => {
    if (isRecording && voice.state === "idle" && voice.transcript) {
      setIsRecording(false);
    }
  }, [voice.state, voice.transcript, isRecording]);

  const handleMicPress = useCallback(async () => {
    try {
      if (isRecording) {
        // Stop recording
        const text = await voice.stop();
        setIsRecording(false);
        if (text.trim()) {
          setDraft((prev) => {
            const trimmed = prev.trim();
            return trimmed ? `${trimmed} ${text.trim()}` : text.trim();
          });
        }
      } else {
        // Start recording
        prevTranscriptRef.current = "";
        setIsRecording(true);
        const ok = await voice.start();
        if (!ok) {
          setIsRecording(false);
        }
      }
    } catch {
      setIsRecording(false);
    }
  }, [isRecording, voice]);

  useEffect(() => {
    setActiveConversationId(activeConvId).catch(() => {});
  }, [activeConvId]);

  useEffect(() => {
    const sub = DeviceEventEmitter.addListener(CHAT_STORAGE_UPDATED_EVENT, async () => {
      const [idx, uc] = await Promise.all([
        getConversationIndex(),
        getTotalUnreadCount(),
      ]).catch(() => [null, null] as const);
      if (idx) setConversations(idx);
      if (typeof uc === "number") setUnreadTotal(uc);
      if (activeConvRef.current) {
        // Guard: don't reload from storage while the agent is actively streaming.
        // Saved messages have isStreaming:false which would overwrite live state,
        // making thought blocks prematurely collapse or vanish mid-stream.
        if (!isThinkingRef.current) {
          const payload = await getConversationMessages(activeConvRef.current).catch(() => null);
          if (payload) {
            setMessages(payload.messages.map((m) => ({ ...m, isStreaming: false }) as Message));
          }
        }
      }
    });
    return () => sub.remove();
  }, []);

  // Load messages (multi-conversation aware)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // Migrate legacy single-chat if needed
        const migratedId = await migrateLegacyChat();

        // Load conversation index
        const index = await getConversationIndex();
        if (cancelled) return;
        setConversations(index);

        // If we have conversations, load the most recent one
        let convToLoad = migratedId || (index.length > 0 ? index[0].id : null);
        if (convToLoad) {
          const payload = await getConversationMessages(convToLoad);
          if (!cancelled) {
            setMessages(payload.messages.map((m) => ({ ...m, isStreaming: false }) as Message));
            setSessionId(payload.sessionId || null);
            sessionRef.current = payload.sessionId || null;
            setActiveConvId(convToLoad);
            activeConvRef.current = convToLoad;
            await markConversationRead(convToLoad);
          }
        } else {
          // No conversations - try legacy key
          const raw = await AsyncStorage.getItem(STORAGE_KEY);
          if (cancelled) return;
          if (raw) {
            const parsed = JSON.parse(raw) as Message[] | ChatStoragePayload;
            if (Array.isArray(parsed)) {
              setMessages(parsed.map((m) => ({ ...m, isStreaming: false })));
            } else if (parsed && Array.isArray(parsed.messages)) {
              setMessages(parsed.messages.map((m) => ({ ...m, isStreaming: false })));
              setSessionId(parsed.sessionId || null);
              sessionRef.current = parsed.sessionId || null;
            }
          }
        }

        const uc = await getTotalUnreadCount();
        if (!cancelled) setUnreadTotal(uc);
      } catch { /* ignore */ }
      if (!cancelled) setLoaded(true);
    })();
    return () => { cancelled = true; };
  }, []);

  // Reload messages when tab becomes active (picks up voice-originated messages)
  useEffect(() => {
    if (!isActive || !loaded) return;
    (async () => {
      try {
        const convId = activeConvRef.current;
        if (convId) {
          const payload = await getConversationMessages(convId);
          setMessages((prev) => {
            if (prev.length === payload.messages.length && prev.length > 0 &&
                prev[prev.length - 1].id === payload.messages[payload.messages.length - 1].id) {
              return prev;
            }
            return payload.messages.map((m) => ({ ...m, isStreaming: false }) as Message);
          });
        }
        const uc = await getTotalUnreadCount();
        setUnreadTotal(uc);
      } catch { /* ignore */ }
    })();
  }, [isActive, loaded]);

  const saveMessages = useCallback((msgs: Message[], nextSessionId?: string | null) => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      const sid = nextSessionId ?? sessionRef.current;
      const convId = activeConvRef.current;
      if (convId) {
        void saveConversationMessages(convId, sid, msgs as ConversationMessage[]);
      }
      // Also sync to legacy key for VoiceScreen compat
      void syncToLegacyKey(sid, msgs as ConversationMessage[]);
    }, DEBOUNCE_MS);
  }, []);

  useEffect(() => () => { if (saveTimerRef.current) clearTimeout(saveTimerRef.current); }, []);

  // ---- Trigger/proactive event listener ----
  // Captures agent messages from background triggers (incoming call, SMS, etc.)
  // that were NOT initiated by a user chat message.
  // Uses isThinkingRef (not isThinking state) to avoid stale closures & re-subscriptions.
  useEffect(() => {
    const { subscribeToAgentEvents } = require("../../native/baymaxAgent");
    let triggerBuffer = "";
    let triggerMsgId = "";
    let triggerTimeout: ReturnType<typeof setTimeout> | null = null;

    const unsub = subscribeToAgentEvents((event: any) => {
      // Only handle trigger-initiated events when we're NOT in a user-initiated turn.
      // Use ref to get current value - avoids stale closure race condition.
      if (isThinkingRef.current) return;

      // Also skip events that belong to the current user session - these are
      // already handled by runAgentTurnStream. Only process truly unsolicited events.
      if (event.sessionId && event.sessionId === sessionRef.current) return;

      if (event.type === "agent_chunk" && event.text) {
        const contentType = event.contentType || "text";
        // Skip empty or whitespace-only content
        const textContent = (event.text || "").trim();
        if (!textContent) return;

        if (contentType === "tool_call" || contentType === "tool_result") {
          const toolMsgId = `m_${Date.now()}_trigger_tool_${Math.random().toString(36).slice(2, 8)}`;
          hasStreamingMessagesRef.current = true;
          setMessages((prev) => {
            const toolMsg: Message = {
              id: toolMsgId,
              role: "tool_call",
              content: textContent,
              timestamp: Date.now(),
              contentType,
            };
            const next = [...prev, toolMsg];
            saveMessages(next, sessionRef.current);
            return next;
          });
          scheduleScrollToBottomIfStreaming(100);
          return;
        }

        // Accumulate text chunks for the trigger response
        if (!triggerMsgId) {
          triggerMsgId = `m_${Date.now()}_trigger_${Math.random().toString(36).slice(2, 8)}`;
          hasStreamingMessagesRef.current = true;
          const triggerUserMsg: Message = {
            id: `m_${Date.now()}_trigger_sys`,
            role: "system" as any,
            content: "🔔 System trigger activated",
            timestamp: Date.now() - 1,
          };
          setMessages((prev) => {
            const placeholder: Message = {
              id: triggerMsgId,
              role: "assistant",
              content: textContent,
              timestamp: Date.now(),
              isStreaming: true,
            };
            const next = [...prev, triggerUserMsg, placeholder];
            saveMessages(next, sessionRef.current);
            return next;
          });
        } else {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === triggerMsgId ? { ...m, content: textContent, isStreaming: true } : m
            )
          );
        }
        triggerBuffer = textContent;

        if (triggerTimeout) clearTimeout(triggerTimeout);
        triggerTimeout = setTimeout(() => {
          hasStreamingMessagesRef.current = false;
          setMessages((prev) => {
            const next = prev.map((m) =>
              m.id === triggerMsgId ? { ...m, isStreaming: false } : m
            );
            saveMessages(next, sessionRef.current);
            return next;
          });
          triggerMsgId = "";
          triggerBuffer = "";
        }, 3000);
      }

      if (event.type === "agent_complete" && triggerMsgId) {
        if (triggerTimeout) clearTimeout(triggerTimeout);
        hasStreamingMessagesRef.current = false;
        setMessages((prev) => {
          const next = prev.map((m) =>
            m.id === triggerMsgId ? { ...m, content: event.text || triggerBuffer, isStreaming: false } : m
          );
          saveMessages(next, sessionRef.current);
          return next;
        });
        triggerMsgId = "";
        triggerBuffer = "";
      }

      // Handle images from triggers
      if (event.imageAttachments && event.imageAttachments.length > 0 && !isThinkingRef.current) {
        const imageMsg: Message = {
          id: `m_${Date.now()}_trigger_img`,
          role: "assistant",
          content: "",
          timestamp: Date.now(),
          imageUris: event.imageAttachments.map((p: string) => (p.startsWith("/") ? `file://${p}` : p)),
        };
        setMessages((prev) => {
          const next = [...prev, imageMsg];
          saveMessages(next, sessionRef.current);
          return next;
        });
        scheduleScrollToBottomIfStreaming(100);
      }
    });

    return () => {
      if (triggerTimeout) clearTimeout(triggerTimeout);
      unsub();
    };
  }, [saveMessages]); // Removed isThinking dependency - use ref instead

  // ---- Image Picker Handlers ----

  const handlePickImage = useCallback(async () => {
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== "granted") {
        Alert.alert("Permission needed", "Please grant gallery access to attach images.");
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsMultipleSelection: true,
        selectionLimit: 4,
        quality: 0.8,
      });
      if (!result.canceled && result.assets.length > 0) {
        setAttachedImages((prev) => [...prev, ...result.assets.map((a) => a.uri)].slice(0, 4));
      }
    } catch (e) {
      console.warn("Image picker error:", e);
    }
  }, []);

  const handleTakePhoto = useCallback(async () => {
    try {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== "granted") {
        Alert.alert("Permission needed", "Please grant camera access to take photos.");
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        quality: 0.8,
      });
      if (!result.canceled && result.assets.length > 0) {
        setAttachedImages((prev) => [...prev, result.assets[0].uri].slice(0, 4));
      }
    } catch (e) {
      console.warn("Camera error:", e);
    }
  }, []);

  const handleRemoveImage = useCallback((index: number) => {
    setAttachedImages((prev) => prev.filter((_, i) => i !== index));
  }, []);

  // ---- Send Handler ----

  const finalizeStreamingToolMessages = useCallback((items: Message[]) => {
    const toolIds = new Set([activeToolCallIdRef.current, activeToolResultIdRef.current].filter(Boolean) as string[]);
    if (toolIds.size === 0) return items;

    let changed = false;
    const next = items.map((message) => {
      if (toolIds.has(message.id) && message.isStreaming) {
        changed = true;
        return { ...message, isStreaming: false };
      }
      return message;
    });

    activeToolCallIdRef.current = null;
    activeToolResultIdRef.current = null;
    return changed ? next : items;
  }, []);

  const handleSend = useCallback(async () => {
    const trimmed = draft.trim();
    const hasImages = attachedImages.length > 0;
    // Use ref (not state) to prevent double-send from rapid Enter key presses.
    // State updates are batched and may not be visible to the second call
    // within the same event loop tick.
    if ((!trimmed && !hasImages) || isThinkingRef.current) return;
    // Lock immediately - prevents any concurrent call from passing the guard above
    isThinkingRef.current = true;

    let convIndex: ConversationMeta[] = [];
    try {
      // Auto-create conversation if none active
      if (!activeConvRef.current) {
        const conv = await createConversation("New Chat");
        setActiveConvId(conv.id);
        activeConvRef.current = conv.id;
      }

      // Check if this conversation needs a title
      convIndex = await getConversationIndex();
    } catch {
      isThinkingRef.current = false;
      return;
    }
    const currentConv = convIndex.find(c => c.id === activeConvRef.current);
    const needsTitle = !!trimmed && (!currentConv || currentConv.title === "New Chat" || currentConv.title.startsWith("Chat ") || currentConv.messageCount === 0);
    console.log("[chat] needsTitle:", needsTitle, "title:", currentConv?.title, "msgCount:", currentConv?.messageCount);
    if (needsTitle && activeConvRef.current) {
      const convIdForTitle = activeConvRef.current;
      generateChatTitle(convIdForTitle, trimmed, "").then((t) => {
        if (t) getConversationIndex().then(setConversations).catch(() => {});
      }).catch(() => {});
    }

    const now = Date.now();
    const userMsg: Message = {
      id: `m_${now}_${Math.random().toString(36).slice(2, 8)}`,
      role: "user",
      content: trimmed,
      timestamp: now,
      imageUris: hasImages ? [...attachedImages] : undefined,
    };
    const assistantId = `m_${now + 1}_${Math.random().toString(36).slice(2, 8)}`;
    let activeAssistantId = assistantId;
    const createAssistantPlaceholder = (): Message => ({
      id: `m_${Date.now()}_assistant_${Math.random().toString(36).slice(2, 8)}`,
      role: "assistant",
      content: "",
      timestamp: Date.now(),
      isStreaming: true,
    });
    const assistantPlaceholder: Message = {
      id: assistantId, role: "assistant", content: "", timestamp: now + 1, isStreaming: true,
    };

    // Capture images before clearing
    const imagesToSend = hasImages ? [...attachedImages] : undefined;

    setDraft("");
    setAttachedImages([]);
    hasStreamingMessagesRef.current = true;
    setMessages((prev) => {
      const next = [...prev, userMsg, assistantPlaceholder];
      saveMessages(next, sessionRef.current);
      return next;
    });
    scheduleScrollToBottomIfStreaming(100);

    setIsThinking(true);
    isThinkingRef.current = true;
    if (trimmed) swarmDirector.analyzeTranscript(trimmed);
    swarmStore.setState("processing");

    // Track the currently-streaming intermediate blocks for this turn
    let activeThinkingId: string | null = null;
    let thinkingStartTime = 0;
    activeToolCallIdRef.current = null;
    activeToolResultIdRef.current = null;

    const finalizeActiveThinking = (items: Message[]) => {
      if (!activeThinkingId) return items;

      const elapsedSec = thinkingStartTime > 0 ? Math.round((Date.now() - thinkingStartTime) / 1000) : undefined;
      let changed = false;
      const next = items.map((message) => {
        if (message.id === activeThinkingId && message.isStreaming) {
          changed = true;
          return { ...message, isStreaming: false, thinkingElapsedSeconds: elapsedSec };
        }
        return message;
      });

      if (changed) {
        activeThinkingId = null;
        thinkingStartTime = 0;
      }

      return changed ? next : items;
    };

    const ensureAssistantContinuationPlaceholder = (items: Message[]) => {
      const assistantIdx = items.findIndex((message) => message.id === activeAssistantId);
      if (assistantIdx < 0) {
        const placeholder = createAssistantPlaceholder();
        activeAssistantId = placeholder.id;
        return [...items, placeholder];
      }

      const assistantMessage = items[assistantIdx];
      const assistantIsVisible = !!assistantMessage.content?.trim() || !!assistantMessage.imageUris?.length;
      if (!assistantIsVisible) return items;

      const placeholder = createAssistantPlaceholder();
      activeAssistantId = placeholder.id;
      // Keep the partial assistant message as isStreaming:true so the grouping
      // logic sees nextVisibleAssistantStreaming=true and does NOT collapse the
      // preceding thought group prematurely. finalizeAllStreaming() at turn-end
      // will mark it done together with everything else.
      return [
        ...items.slice(0, assistantIdx),
        { ...assistantMessage, isStreaming: true },
        placeholder,
        ...items.slice(assistantIdx + 1),
      ];
    };

    /** Mark every remaining streaming message as done. Called once at the very
     *  end of a turn (success or error) to ensure nothing is left in streaming
     *  state, including partial assistant messages created mid-turn.
     *  For thinking messages, computes thinkingElapsedSeconds from thinkingStartedAt
     *  so that finalized blocks show "Thought for Xs" instead of just "Thinking". */
    const finalizeAllStreaming = (items: Message[]): Message[] =>
      items.map((m) => {
        if (!m.isStreaming) return m;
        if ((m.role === "thinking" || m.contentType === "thinking") && m.thinkingStartedAt && !m.thinkingElapsedSeconds) {
          const elapsed = Math.max(1, Math.round((Date.now() - m.thinkingStartedAt) / 1000));
          return { ...m, isStreaming: false, thinkingElapsedSeconds: elapsed };
        }
        return { ...m, isStreaming: false };
      });

    try {
      console.log("[chat] runAgentTurnStream starting, prompt:", trimmed);
      const { assistantText, sessionId: resolvedSessionId } = await runAgentTurnStream({
        userPrompt: trimmed || "(user sent image(s) - please describe what you see)",
        sessionId: sessionRef.current || undefined,
        imageUris: imagesToSend,
        onSession: (sid) => { sessionRef.current = sid; setSessionId(sid); },
        onDelta: (partial) => {
          if (!partial || partial === "(empty response)") return;
          setMessages((prev) => {
            // Do NOT call finalizeActiveThinking here — some models (e.g. Anthropic
            // extended thinking) emit a final full-thinking chunk AFTER the first text
            // delta arrives. Finalizing here resets activeThinkingId to null, which
            // causes that late chunk to create a second duplicate thinking block.
            // Thinking is finalized by onToolCallStream (tool-use pattern) or at
            // turn-end by finalizeAllStreaming instead.
            const next = finalizeStreamingToolMessages(
              prev.map((m) => m.id === activeAssistantId ? { ...m, content: partial, isStreaming: true } : m)
            );
            saveMessages(next, sessionRef.current);
            return next;
          });
          scheduleScrollToBottomIfStreaming(50);
        },
        onThinking: (partialThinking) => {
          setMessages((prev) => {
            let next = finalizeStreamingToolMessages(prev);

            if (!activeThinkingId) {
              thinkingStartTime = Date.now();
              activeThinkingId = `m_${Date.now()}_thinking_${Math.random().toString(36).slice(2, 8)}`;
              const thinkingMsg: Message = {
                id: activeThinkingId,
                role: "thinking",
                content: partialThinking,
                timestamp: Date.now(),
                isStreaming: true,
                contentType: "thinking",
                thinkingStartedAt: thinkingStartTime,
              };
              // Do NOT call ensureAssistantContinuationPlaceholder here.
              // If thinking arrives after onDelta has already given content to the
              // assistant (interleaved thinking/text from some models), calling it
              // would split the assistant message: the partial text becomes a
              // separate visible message and the late thinking block ends up in a
              // new group — producing the duplicate "Thought for Xs" the user sees.
              // Instead, insert directly before activeAssistantId regardless of
              // whether it already has content.  The grouping logic will keep the
              // thinking block in the same intermediate group as everything before
              // the assistant's visible content.
              const idx = next.findIndex((m) => m.id === activeAssistantId);
              next = idx >= 0
                ? [...next.slice(0, idx), thinkingMsg, ...next.slice(idx)]
                : [...next, thinkingMsg];
            } else {
              next = next.map((m) => m.id === activeThinkingId ? { ...m, content: partialThinking, isStreaming: true } : m);
            }

            saveMessages(next, sessionRef.current);
            return next;
          });
          scheduleScrollToBottomIfStreaming(50);
        },
        onToolCallStream: (text, contentType) => {
          setMessages((prev) => {
            let next = finalizeActiveThinking([...prev]);

            const insertBeforeAssistant = (message: Message) => {
              next = ensureAssistantContinuationPlaceholder(next);
              const assistantIdx = next.findIndex((m) => m.id === activeAssistantId);
              if (assistantIdx >= 0) {
                next.splice(assistantIdx, 0, message);
              } else {
                next.push(message);
              }
            };

            const updateExisting = (id: string | null, updater: (message: Message) => Message) => {
              if (!id) return false;
              const idx = next.findIndex((m) => m.id === id);
              if (idx < 0) return false;
              next[idx] = updater(next[idx]);
              return true;
            };

            if (contentType === "tool_call") {
              if (activeToolResultIdRef.current) {
                updateExisting(activeToolResultIdRef.current, (message) => ({ ...message, isStreaming: false }));
                activeToolResultIdRef.current = null;
                activeToolCallIdRef.current = null;
              }

              // Detect new tool vs. streaming update for the same tool
              if (activeToolCallIdRef.current) {
                const existingIdx = next.findIndex((m) => m.id === activeToolCallIdRef.current);
                if (existingIdx >= 0) {
                  const existingFirstLine = (next[existingIdx].content || "").split("\n")[0].replace(/^[⚡✓✗]\s*/, "").trim();
                  const newFirstLine = (text || "").split("\n")[0].replace(/^[⚡✓✗]\s*/, "").trim();
                  if (existingFirstLine && newFirstLine && existingFirstLine !== newFirstLine) {
                    // Different tool → finalize old, create new below
                    next[existingIdx] = { ...next[existingIdx], isStreaming: false };
                    activeToolCallIdRef.current = null;
                  }
                }
              }

              const updatedExisting = updateExisting(activeToolCallIdRef.current, (message) => ({
                ...message,
                content: text,
                contentType: "tool_call",
                isStreaming: true,
              }));

              if (!updatedExisting) {
                const toolMsgId = `m_${Date.now()}_tool_${Math.random().toString(36).slice(2, 8)}`;
                activeToolCallIdRef.current = toolMsgId;
                insertBeforeAssistant({
                  id: toolMsgId,
                  role: "tool_call",
                  content: text,
                  timestamp: Date.now(),
                  contentType: "tool_call",
                  isStreaming: true,
                });
              }
            } else {
              if (activeToolCallIdRef.current) {
                updateExisting(activeToolCallIdRef.current, (message) => ({ ...message, isStreaming: false }));
                activeToolCallIdRef.current = null;
              }

              const updatedExisting = updateExisting(activeToolResultIdRef.current, (message) => ({
                ...message,
                content: text,
                contentType: "tool_result",
                isStreaming: true,
              }));

              if (!updatedExisting) {
                const toolMsgId = `m_${Date.now()}_tool_${Math.random().toString(36).slice(2, 8)}`;
                activeToolResultIdRef.current = toolMsgId;
                insertBeforeAssistant({
                  id: toolMsgId,
                  role: "tool_call",
                  content: text,
                  timestamp: Date.now(),
                  contentType: "tool_result",
                  isStreaming: true,
                });
              }
            }

            saveMessages(next, sessionRef.current);
            return next;
          });
          scheduleScrollToBottomIfStreaming(50);
        },
        onAgentImages: (imagePaths) => {
          // Agent sent images (from camera tool, screenshot, etc.) - insert as a new message
          const imageMsg: Message = {
            id: `m_${Date.now()}_img_${Math.random().toString(36).slice(2, 8)}`,
            role: "assistant",
            content: "",
            timestamp: Date.now(),
            imageUris: imagePaths.map((p) => (p.startsWith("/") ? `file://${p}` : p)),
          };
          setMessages((prev) => {
            const nextWithContinuation = ensureAssistantContinuationPlaceholder([...prev]);
            // Insert image message before the current streaming assistant placeholder
            const idx = nextWithContinuation.findIndex((m) => m.id === activeAssistantId);
            if (idx >= 0) {
              const next = [...nextWithContinuation.slice(0, idx), imageMsg, ...nextWithContinuation.slice(idx)];
              saveMessages(next, sessionRef.current);
              return next;
            }
            const next = [...nextWithContinuation, imageMsg];
            saveMessages(next, sessionRef.current);
            return next;
          })
          scheduleScrollToBottomIfStreaming(100);
        },
      });

      if (resolvedSessionId) { sessionRef.current = resolvedSessionId; setSessionId(resolvedSessionId); }

      // Finalize all mid-turn streaming state in one pass, then set final content.
      const isEmptyResponse = !assistantText || assistantText.trim() === "" || assistantText === "(empty response)";
      hasStreamingMessagesRef.current = false;
      setMessages((prev) => {
        // finalizeAllStreaming covers partial assistant messages that were kept as
        // isStreaming:true by ensureAssistantContinuationPlaceholder mid-turn.
        const finalized = finalizeAllStreaming(
          finalizeStreamingToolMessages(finalizeActiveThinking(prev))
        );
        const next = isEmptyResponse
          ? finalized.filter((m) => m.id !== activeAssistantId)
          : finalized.map((m) => {
              if (m.id !== activeAssistantId) return m;
              return { ...m, content: m.content || assistantText };
            });
        saveMessages(next, resolvedSessionId ?? sessionRef.current);
        return next;
      });

      swarmDirector.analyzeAgentResponse(assistantText);
      swarmStore.setState("idle");

      // Retry title generation with the assistant response (helps local models)
      if (needsTitle && activeConvRef.current) {
        generateChatTitle(activeConvRef.current, trimmed, assistantText).then((t) => {
          if (t) getConversationIndex().then(setConversations).catch(() => {});
        }).catch(() => {});
      }
    } catch (e: any) {
      console.error("[chat] runAgentTurnStream ERROR:", e?.message || e);
      const errorMsg = formatChatError(e?.message || "Unknown error");
      hasStreamingMessagesRef.current = false;
      setMessages((prev) => {
        const next = finalizeAllStreaming(
          finalizeStreamingToolMessages(finalizeActiveThinking(prev.map((m) => {
            if (m.id === activeAssistantId) {
              return { ...m, content: errorMsg, isStreaming: false, isError: true };
            }
            return m;
          })))
        );
        saveMessages(next, sessionRef.current);
        return next;
      });
    } finally {
      isThinkingRef.current = false;
      setIsThinking(false);
      if (swarmStore.state.state === "processing") swarmStore.setState("idle");
    }
  }, [draft, attachedImages, saveMessages, finalizeStreamingToolMessages, scheduleScrollToBottomIfStreaming]);

  useEffect(() => {
    hasStreamingMessagesRef.current = messages.some((message) => !!message.isStreaming);
  }, [messages]);

  const showThinking = useMemo(() => {
    if (!isThinking) return false;
    const lastA = [...messages].reverse().find((m) => m.role === "assistant");
    return !lastA || !lastA.content;
  }, [isThinking, messages]);

  // ── Performance: only render last 10 messages, with "Load earlier" ──
  const VISIBLE_LIMIT = 10;
  const [showAll, setShowAll] = useState(false);
  // Reset showAll when messages are cleared (new chat)
  useEffect(() => { if (messages.length === 0) setShowAll(false); }, [messages.length]);

  const allDisplayItems = useMemo(() => groupMessagesForDisplay(messages), [messages]);


  const displayItems = useMemo(() => {
    return showAll || allDisplayItems.length <= VISIBLE_LIMIT
      ? allDisplayItems
      : allDisplayItems.slice(-VISIBLE_LIMIT);
  }, [allDisplayItems, showAll]);





  const hasHiddenMessages = !showAll && allDisplayItems.length > VISIBLE_LIMIT;

  const renderItem = useCallback(
    ({ item, index }: { item: DisplayItem; index: number }) => {
      if (item.type === "thought_group") {
        return <ThoughtGroup group={item as ThoughtGroupData} />;
      }
      return <MessageBubble message={item.message} index={index} />;
    },
    [],
  );

  const keyExtractor = useCallback((item: DisplayItem) => {
    if (item.type === "thought_group") return item.id;
    return item.message.id;
  }, []);

  return (
    <View
      style={styles.screen}
      testID="chat-screen"
    >
      <View style={styles.flex}>

        {/* Glass header - transparent, blurred */}
        <BlurView
          intensity={30}
          tint="dark"
          style={[styles.header, { paddingTop: insets.top + spacing.sm }]}
        >
          <View style={styles.headerInner}>
            {/* Chat history button (left) */}
            <Pressable
              testID="chat-history-button"
              onPress={() => {
                setShowChatList(true);
                getConversationIndex().then((idx) => setConversations(idx)).catch(() => {});
                getTotalUnreadCount().then((uc) => setUnreadTotal(uc)).catch(() => {});
              }}
              style={styles.chatHistoryButton}
              hitSlop={8}
            >
              <Ionicons name="chatbubbles-outline" size={18} color={"#FFB300"} />
              <Text style={styles.chatHistoryButtonText}>
                {unreadTotal > 0 ? `Conversations (${unreadTotal > 99 ? "99+" : unreadTotal})` : "Conversations"}
              </Text>
              {unreadTotal > 0 && (
                <View style={styles.unreadBadge}>
                  <Text style={styles.unreadBadgeText}>{unreadTotal > 9 ? "9+" : unreadTotal}</Text>
                </View>
              )}
            </Pressable>
            <Text style={styles.headerTitle}>Chat</Text>
            <View style={styles.headerActions}>
              {/* Swarm pulse dot */}
              <View style={[styles.swarmDot, isThinking && styles.swarmDotActive]} />
              {/* New chat button */}
              <Pressable
                testID="new-chat-button"
                onPress={async () => {
                  try {
                    const conv = await createConversation();
                    setActiveConvId(conv.id);
                    activeConvRef.current = conv.id;
                    setMessages([]);
                    setDraft("");
                    // Reset the NATIVE default session so the orchestrator
                    // doesn't feed the new chat the prior transcript. This also
                    // drops ASK_ONCE_PER_SESSION approvals so MEDIUM-risk tools
                    // re-prompt. Must happen before we null sessionRef so the
                    // next send starts from a clean native slate.
                    await startNewConversation().catch(() => "");
                    // Belt-and-suspenders: also clear any stale approval grant
                    // keyed under the old JS-side session id.
                    if (sessionRef.current) {
                      clearSessionApprovals(sessionRef.current).catch(() => {});
                    }
                    sessionRef.current = null;
                    setSessionId(null);
                    isThinkingRef.current = false;
                    setIsThinking(false);
                    setAttachedImages([]);
                    // Refresh index
                    const idx = await getConversationIndex();
                    setConversations(idx);
                  } catch {
                    Alert.alert("Error", "Could not start a new conversation.");
                  }
                }}
                style={styles.newChatButton}
                hitSlop={8}
              >
                <Ionicons name="create-outline" size={20} color={"#FFB300"} />
              </Pressable>
            </View>
          </View>
          <View style={styles.headerLine} />
        </BlurView>

        {/* Messages - only last 10 rendered for performance */}
        <FlatList
          ref={flatListRef}
          data={displayItems}
          renderItem={renderItem as any}
          keyExtractor={keyExtractor as any}
          contentContainerStyle={[
            styles.listContent,
            displayItems.length === 0 && styles.listContentEmpty,
          ]}
          ListEmptyComponent={null}
          ListHeaderComponent={hasHiddenMessages ? (
            <Pressable
              testID="load-earlier-messages"
              onPress={() => setShowAll(true)}
              style={styles.loadEarlierButton}
            >
              <Text style={styles.loadEarlierText}>
                ↑ Load {allDisplayItems.length - VISIBLE_LIMIT} earlier items
              </Text>
            </Pressable>
          ) : null}
          ListFooterComponent={showThinking ? <ThinkingIndicator /> : null}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          onContentSizeChange={() => {
            scheduleScrollToBottomIfStreaming();
          }}
          onLayout={() => {
            if (displayItems.length > 0) {
              scheduleScrollToBottomIfStreaming(50);
            }
          }}
          ItemSeparatorComponent={ItemSeparator}

          style={{ flex: 1 }}
        />

        {/* Input bar - sits at the bottom of the flex container.
            No paddingBottom on the container itself - the dock overlaps as absolute.
            A spacer View below handles dock clearance only when keyboard is NOT shown. */}
        <View style={[
          styles.inputContainer,
          { marginBottom: keyboardVisible ? 0 : Math.max(8, insets.bottom) + 68 },
        ]}>
          <ChatInputBar
            value={isRecording ? (voice.interimText || "Listening...") : draft}
            onChangeText={isRecording ? () => {} : setDraft}
            onSend={handleSend}
            onStop={() => {
              isThinkingRef.current = false;
              setIsThinking(false);
              swarmStore.setState("idle");
              // Mark streaming messages as stopped
              hasStreamingMessagesRef.current = false;
              setMessages((prev) => finalizeStreamingToolMessages(prev.map((m) =>
                m.isStreaming ? { ...m, isStreaming: false, content: m.content || "[Stopped]" } : m
              )));
              stopAgent().catch(() => {});
            }}
            onMicPress={handleMicPress}
            onPickImage={handlePickImage}
            onTakePhoto={handleTakePhoto}
            attachedImages={attachedImages}
            onRemoveImage={handleRemoveImage}
            editable={!isRecording}
            isThinking={isThinking}
            isRecording={isRecording}
          />
        </View>
      </View>

      {/* ── Chat History Modal ── */}
      <Modal
        visible={showChatList}
        transparent
        animationType="slide"
        onRequestClose={() => setShowChatList(false)}
      >
        <Pressable
          style={chatListStyles.overlay}
          onPress={() => setShowChatList(false)}
        >
          <Pressable style={[chatListStyles.drawer, { paddingTop: insets.top + 16 }]} onPress={() => {}}>
            <View style={chatListStyles.header}>
              <Text style={chatListStyles.title}>Conversations</Text>
              <Pressable
                onPress={async () => {
                  try {
                    const conv = await createConversation();
                    setActiveConvId(conv.id);
                    activeConvRef.current = conv.id;
                    setMessages([]);
                    // Reset native default session so the orchestrator doesn't
                    // feed the new chat the prior transcript + clear session
                    // tool approvals (ASK_ONCE_PER_SESSION must re-prompt).
                    await startNewConversation().catch(() => "");
                    if (sessionRef.current) {
                      clearSessionApprovals(sessionRef.current).catch(() => {});
                    }
                    sessionRef.current = null;
                    setSessionId(null);
                    const idx = await getConversationIndex();
                    setConversations(idx);
                    setShowChatList(false);
                  } catch {
                    Alert.alert("Error", "Could not create conversation.");
                  }
                }}
                style={chatListStyles.newButton}
              >
                <Ionicons name="add-circle-outline" size={22} color={"#FFB300"} />
                <Text style={chatListStyles.newButtonText}>New Chat</Text>
              </Pressable>
            </View>
            <ScrollView style={chatListStyles.list}>
              {conversations.length === 0 && (
                <View style={chatListStyles.empty}>
                  <Ionicons name="chatbubble-ellipses-outline" size={40} color="rgba(255,255,255,0.2)" />
                  <Text style={chatListStyles.emptyText}>No conversations yet</Text>
                </View>
              )}
              {conversations.map((conv) => (
                <Pressable
                  key={conv.id}
                  testID={`conv-item-${conv.id}`}
                  onPress={async () => {
                    if (conv.id === activeConvRef.current) {
                      setShowChatList(false);
                      return;
                    }
                    try {
                      const payload = await getConversationMessages(conv.id);
                      setMessages(payload.messages.map((m) => ({ ...m, isStreaming: false }) as Message));
                      setSessionId(payload.sessionId || null);
                      sessionRef.current = payload.sessionId || null;
                      setActiveConvId(conv.id);
                      activeConvRef.current = conv.id;
                      await markConversationRead(conv.id);
                      await syncToLegacyKey(payload.sessionId, payload.messages);
                      setShowChatList(false);
                      const uc = await getTotalUnreadCount();
                      setUnreadTotal(uc);
                    } catch {
                      Alert.alert("Error", "Could not load conversation.");
                    }
                  }}
                  onLongPress={() => {
                    Alert.alert("Delete Chat", `Delete "${conv.title}"?`, [
                      { text: "Cancel", style: "cancel" },
                      {
                        text: "Delete",
                        style: "destructive",
                        onPress: async () => {
                          try {
                            await deleteConversation(conv.id);
                            const idx = await getConversationIndex();
                            setConversations(idx);
                            if (conv.id === activeConvRef.current) {
                              setMessages([]);
                              sessionRef.current = null;
                              setActiveConvId(null);
                              activeConvRef.current = null;
                            }
                          } catch {
                            Alert.alert("Error", "Could not delete conversation.");
                          }
                        },
                      },
                    ]);
                  }}
                  style={[
                    chatListStyles.convItem,
                    conv.id === activeConvId && chatListStyles.convItemActive,
                  ]}
                >
                  <View style={chatListStyles.convInfo}>
                    <Text
                      style={[
                        chatListStyles.convTitle,
                        (conv.unread || 0) > 0 && chatListStyles.convTitleUnread,
                      ]}
                      numberOfLines={1}
                    >
                      {conv.title}
                    </Text>
                    <Text
                      style={[
                        chatListStyles.convPreview,
                        (conv.unread || 0) > 0 && chatListStyles.convPreviewUnread,
                      ]}
                      numberOfLines={1}
                    >
                      {conv.lastMessage || "No messages"}
                    </Text>
                  </View>
                  <View style={chatListStyles.convMeta}>
                    <Text style={chatListStyles.convTime}>
                      {new Date(conv.updatedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                    </Text>
                    {(conv.unread || 0) > 0 && (
                      <View style={chatListStyles.convUnread}>
                        <Text style={chatListStyles.convUnreadText}>{conv.unread}</Text>
                      </View>
                    )}
                    <Text style={chatListStyles.convCount}>{conv.messageCount} msgs</Text>
                  </View>
                </Pressable>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const chatListStyles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.6)",
  },
  drawer: {
    flex: 1,
    maxWidth: 360,
    backgroundColor: "#0A0E14",
    borderRightWidth: 1,
    borderRightColor: "rgba(255, 179, 0, 0.24)",
    paddingHorizontal: 16,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingBottom: 16,
    borderBottomWidth: 0.5,
    borderBottomColor: "rgba(255, 179, 0, 0.14)",
  },
  title: {
    color: "rgba(255, 255, 255, 0.85)",
    fontFamily: "Orbitron_700Bold",
    fontSize: 16,
    letterSpacing: 1.5,
  },
  newButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 16,
    backgroundColor: "rgba(255, 179, 0, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(255, 179, 0, 0.34)",
  },
  newButtonText: {
    color: "#FFB300",
    fontFamily: "JetBrainsMono_500Medium",
    fontSize: 12,
  },
  list: {
    flex: 1,
    marginTop: 8,
  },
  empty: {
    alignItems: "center",
    paddingTop: 60,
    gap: 12,
  },
  emptyText: {
    color: "rgba(255, 255, 255, 0.3)",
    fontFamily: "Exo2_400Regular",
    fontSize: 14,
  },
  convItem: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: 12,
    marginBottom: 4,
    borderWidth: 1,
    borderColor: "transparent",
  },
  convItemActive: {
    backgroundColor: "rgba(255, 179, 0, 0.12)",
    borderColor: "rgba(255, 179, 0, 0.34)",
  },
  convInfo: {
    flex: 1,
    marginRight: 12,
    gap: 4,
  },
  convTitle: {
    color: "rgba(255, 255, 255, 0.8)",
    fontFamily: "Exo2_600SemiBold",
    fontSize: 14,
  },
  convTitleUnread: {
    color: "rgba(255, 255, 255, 0.98)",
  },
  convPreview: {
    color: "rgba(255, 255, 255, 0.35)",
    fontFamily: "Exo2_400Regular",
    fontSize: 12,
  },
  convPreviewUnread: {
    color: "rgba(255, 255, 255, 0.7)",
  },
  convMeta: {
    alignItems: "flex-end",
    gap: 4,
  },
  convTime: {
    color: "rgba(255, 255, 255, 0.3)",
    fontFamily: "JetBrainsMono_400Regular",
    fontSize: 10,
  },
  convUnread: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: "#FFB300",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 5,
  },
  convUnreadText: {
    color: "#000",
    fontFamily: "JetBrainsMono_700Bold",
    fontSize: 10,
  },
  convCount: {
    color: "rgba(255, 255, 255, 0.2)",
    fontFamily: "JetBrainsMono_400Regular",
    fontSize: 9,
  },
});

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "transparent",
  },
  flex: { flex: 1 },
  header: {
    backgroundColor: "rgba(15, 30, 45, 0.55)",
    borderBottomWidth: 0,
  },
  headerInner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
  },
  headerTitle: {
    color: "rgba(255, 255, 255, 0.7)",
    fontFamily: "Orbitron_700Bold",
    fontSize: 18,
    letterSpacing: 2,
  },
  swarmDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: "rgba(26, 92, 106, 0.3)",
    borderWidth: 1,
    borderColor: "rgba(255, 179, 0, 0.14)",
  },
  swarmDotActive: {
    backgroundColor: "rgba(90, 58, 138, 0.4)",
    borderColor: "rgba(90, 58, 138, 0.3)",
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  chatHistoryButton: {
    minHeight: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 6,
    paddingHorizontal: 10,
    backgroundColor: "rgba(255, 179, 0, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(255, 179, 0, 0.34)",
    position: "relative",
  },
  chatHistoryButtonText: {
    color: "#FFB300",
    fontSize: 12,
    fontFamily: typography.bodySemiBold.fontFamily,
  },
  unreadBadge: {
    position: "absolute",
    top: -4,
    right: -4,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: "#FFB300",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 3,
  },
  unreadBadgeText: {
    color: "#000",
    fontFamily: "JetBrainsMono_700Bold",
    fontSize: 9,
  },
  newChatButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255, 179, 0, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(255, 179, 0, 0.34)",
  },
  headerLine: {
    height: 0.5,
    backgroundColor: "rgba(26, 92, 106, 0.08)",
  },
  listContent: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  listContentEmpty: {
    flex: 1,
    justifyContent: "center",
  },
  emptyContainer: {
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  emptyText: {
    color: "rgba(255, 255, 255, 0.3)",
    fontFamily: "Exo2_400Regular",
    fontSize: 16,
    letterSpacing: 1,
  },
  inputContainer: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xs,
    paddingBottom: spacing.xs,
  },
  loadEarlierButton: {
    alignSelf: "center",
    paddingHorizontal: 16,
    paddingVertical: 8,
    marginBottom: spacing.sm,
    borderRadius: 16,
    backgroundColor: "rgba(255, 179, 0, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(255, 179, 0, 0.34)",
  },
  loadEarlierText: {
    color: "#FFB300",
    fontFamily: "JetBrainsMono_500Medium",
    fontSize: 12,
    letterSpacing: 0.5,
  },
});
