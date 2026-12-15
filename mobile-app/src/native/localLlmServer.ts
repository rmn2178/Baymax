import { NativeModules, NativeEventEmitter } from "react-native";
import { initLlama, LlamaContext } from "llama.rn";
import { logger } from "../logger";
import { offlineSovereignGuard } from "../runtime/offlineVerifier";
import { DEFAULT_LOCAL_MODEL_ID } from "./localModelCatalog";

const { LocalLlmServer } = NativeModules;
const eventEmitter = new NativeEventEmitter(LocalLlmServer);

const LOCAL_PORT = 8888;

let llamaContext: LlamaContext | null = null;
let serverRunning = false;
let serverStarting = false;
let requestSubscription: any = null;
let unregisterUnloadHandler: (() => void) | null = null;

// Serial queue for inference — llama.rn only supports one completion at a time
let inferenceQueue: Promise<void> = Promise.resolve();

export type LocalLlmConfig = {
  modelId?: string;
  modelPath: string;
  gpuLayers: number;
  cpuThreads: number;
  contextLength: number;
  thinkingMode: boolean;
};

export async function startLocalLlmServer(config: LocalLlmConfig): Promise<void> {
  if (serverRunning) {
    logger.info("[LocalLLM] Server already running — restarting with new config");
    await stopLocalLlmServer();
  }
  if (serverStarting) {
    logger.info("[LocalLLM] Server already starting");
    return;
  }
  serverStarting = true;

  const resolvedModelId = config.modelId || DEFAULT_LOCAL_MODEL_ID;
  const lock = await offlineSovereignGuard.acquireSlmTier(resolvedModelId);
  if (!lock.acquired) {
    serverStarting = false;
    throw new Error(lock.reason || "Unable to acquire on-device RAM mutex for SLM");
  }

  // Register 90-second inactivity auto-unload callback to keep idle RAM < 280 MB
  if (unregisterUnloadHandler) unregisterUnloadHandler();
  unregisterUnloadHandler = offlineSovereignGuard.registerUnloadHandler(async (reason) => {
    logger.info(`[LocalLLM] Auto-unloading SLM context (reason=${reason}) to restore <280MB idle RAM`);
    if (llamaContext) {
      await llamaContext.release();
      llamaContext = null;
    }
  });

  // Use the full context length requested — don't cap it
  const localCtx = config.contextLength;
  logger.info(`[LocalLLM] Loading model: ${config.modelPath} (gpu_layers=${config.gpuLayers}, n_ctx=${localCtx})`);
  llamaContext = await initLlama({
    model: config.modelPath,
    n_ctx: localCtx,
    n_gpu_layers: config.gpuLayers,
    n_threads: config.cpuThreads,
    use_mmap: true,
  });
  logger.info("[LocalLLM] Model loaded successfully");

  // Log model capabilities for tool calling support
  const modelInfo = (await (llamaContext.model as any)?.describe?.()) ?? llamaContext.model?.desc ?? null;
  logger.info(`[LocalLLM] Model info: ${JSON.stringify(modelInfo ?? "n/a")}`);

  // Listen for HTTP requests from the native server
  requestSubscription = eventEmitter.addListener("LocalLlmRequest", (event) => {
    offlineSovereignGuard.recordInferenceActivity();
    const { requestId, body, stream } = event;
    // Serialize all inference requests through the queue
    if (stream) {
      inferenceQueue = inferenceQueue
        .then(() => handleStreamingRequest(requestId, body))
        .catch(() => {});
    } else {
      inferenceQueue = inferenceQueue
        .then(() => handleNonStreamingRequest(requestId, body))
        .catch(() => {});
    }
  });

  /** Convert OpenAI-format messages to llama.rn format */
  function convertMessages(messages: any[]): any[] {
    return messages.map((m: any) => {
      const msg: any = { role: m.role };
      if (m.content != null) msg.content = m.content;
      if (m.tool_calls) msg.tool_calls = m.tool_calls;
      if (m.tool_call_id) {
        msg.role = "tool";
        msg.tool_call_id = m.tool_call_id;
        msg.content = m.content ?? "";
      }
      return msg;
    });
  }

  /** Convert OpenAI-format tools to llama.rn format */
  function convertTools(tools: any[] | undefined): any[] | undefined {
    if (!tools || tools.length === 0) return undefined;
    return tools;
  }

  /** Handle streaming SSE request — sends tokens as they're generated */
  async function handleStreamingRequest(requestId: string, body: string) {
    try {
      const parsed = JSON.parse(body || "{}");
      const messages = convertMessages(parsed.messages || []);
      const tools = convertTools(parsed.tools);
      const temperature = parsed.temperature ?? 0.7;
      const maxTokens = parsed.max_tokens ?? 2048;

      if (!llamaContext) {
        LocalLlmServer.streamError(requestId, "Model not loaded");
        return;
      }

      const chatId = `chatcmpl-local-${Date.now()}`;
      logger.info(`[LocalLLM] Streaming inference, messages=${messages.length}, tools=${tools?.length ?? 0}`);

      // Signal direct streaming start — orchestrator reads from LocalStreamBridge
      LocalLlmServer.startDirectStream();

      // Use messages param with jinja for proper chat template + tool support
      const result = await llamaContext.completion(
        {
          messages,
          jinja: true,
          tools,
          n_predict: maxTokens,
          temperature,
          top_k: 20,
          top_p: parsed.top_p ?? 0.95,
          stop: ["<|im_end|>", "<|endoftext|>"],
          emit_partial_completion: true,
        } as Parameters<typeof llamaContext.completion>[0],
        // Token callback — called for each generated token
        (tokenData) => {
          const token = tokenData?.token ?? "";
          if (!token) return;
          // Emit token directly via RN bridge for real-time UI streaming
          LocalLlmServer.emitStreamToken(token);
          const chunk = JSON.stringify({
            id: chatId,
            object: "chat.completion.chunk",
            created: Math.floor(Date.now() / 1000),
            model: "local",
            choices: [{
              index: 0,
              delta: { content: token },
              finish_reason: null,
            }],
          });
          LocalLlmServer.streamChunk(requestId, chunk);
        },
      );

      // Signal direct streaming end
      LocalLlmServer.endDirectStream();

      // Check if the model produced tool_calls in the result
      const resultText = result.text ?? "";
      const toolCalls = (result as any).tool_calls;

      if (toolCalls && toolCalls.length > 0) {
        // Send tool call chunk(s)
        const toolCallChunk = JSON.stringify({
          id: chatId,
          object: "chat.completion.chunk",
          created: Math.floor(Date.now() / 1000),
          model: "local",
          choices: [{
            index: 0,
            delta: {
              role: "assistant",
              content: null,
              tool_calls: toolCalls.map((tc: any, i: number) => ({
                index: i,
                id: tc.id ?? `call_local_${Date.now()}_${i}`,
                type: "function",
                function: {
                  name: tc.function?.name ?? tc.name ?? "",
                  arguments: typeof tc.function?.arguments === "string"
                    ? tc.function.arguments
                    : JSON.stringify(tc.function?.arguments ?? tc.arguments ?? {}),
                },
              })),
            },
            finish_reason: "tool_calls",
          }],
        });
        LocalLlmServer.streamChunk(requestId, toolCallChunk);
      }

      // Send final chunk with finish_reason
      const finalChunk = JSON.stringify({
        id: chatId,
        object: "chat.completion.chunk",
        created: Math.floor(Date.now() / 1000),
        model: "local",
        choices: [{
          index: 0,
          delta: {},
          finish_reason: toolCalls?.length ? "tool_calls" : "stop",
        }],
      });
      LocalLlmServer.streamChunk(requestId, finalChunk);
      LocalLlmServer.streamEnd(requestId);

      logger.info(`[LocalLLM] Streaming complete, tokens=${result.timings?.predicted_n ?? 0}, tool_calls=${toolCalls?.length ?? 0}`);
    } catch (err: any) {
      const errMsg = err?.message || err?.toString() || "unknown error";
      logger.error(`[LocalLLM] Streaming inference error: ${errMsg}`);
      LocalLlmServer.endDirectStream();
      LocalLlmServer.streamError(requestId, errMsg);
    }
  }

  /** Handle non-streaming request — blocks until full response ready */
  async function handleNonStreamingRequest(requestId: string, body: string) {
    try {
      const parsed = JSON.parse(body || "{}");
      const messages = convertMessages(parsed.messages || []);
      const tools = convertTools(parsed.tools);
      const temperature = parsed.temperature ?? 0.7;
      const maxTokens = parsed.max_tokens ?? 2048;

      if (!llamaContext) {
        LocalLlmServer.respondToRequest(requestId, 503,
          JSON.stringify({ error: { message: "Model not loaded" } }));
        return;
      }

      logger.info(`[LocalLLM] Non-streaming inference, messages=${messages.length}, tools=${tools?.length ?? 0}`);

      // Use messages param with jinja for proper chat template + tool support
      const result = await llamaContext.completion({
        messages,
        jinja: true,
        tools,
        n_predict: maxTokens,
        temperature,
        top_k: 20,
        top_p: parsed.top_p ?? 0.95,
        stop: ["<|im_end|>", "<|endoftext|>"],
      });

      const toolCalls = (result as any).tool_calls;
      const responseMsg: any = { role: "assistant", content: result.text };
      if (toolCalls && toolCalls.length > 0) {
        responseMsg.tool_calls = toolCalls.map((tc: any, i: number) => ({
          id: tc.id ?? `call_local_${Date.now()}_${i}`,
          type: "function",
          function: {
            name: tc.function?.name ?? tc.name ?? "",
            arguments: typeof tc.function?.arguments === "string"
              ? tc.function.arguments
              : JSON.stringify(tc.function?.arguments ?? tc.arguments ?? {}),
          },
        }));
      }

      const response = {
        id: `chatcmpl-local-${Date.now()}`,
        object: "chat.completion",
        created: Math.floor(Date.now() / 1000),
        model: "local",
        choices: [{
          index: 0,
          message: responseMsg,
          finish_reason: toolCalls?.length ? "tool_calls" : "stop",
        }],
        usage: {
          prompt_tokens: result.timings?.prompt_n ?? 0,
          completion_tokens: result.timings?.predicted_n ?? 0,
          total_tokens: (result.timings?.prompt_n ?? 0) + (result.timings?.predicted_n ?? 0),
        },
      };

      LocalLlmServer.respondToRequest(requestId, 200, JSON.stringify(response));
      logger.info(`[LocalLLM] Response sent, tokens=${result.timings?.predicted_n ?? 0}, tool_calls=${toolCalls?.length ?? 0}`);
    } catch (err: any) {
      const errMsg = err?.message || err?.toString() || "unknown error";
      const errStack = err?.stack || "";
      logger.error(`[LocalLLM] Inference error: ${errMsg}`);
      logger.error(`[LocalLLM] Stack: ${errStack}`);
      LocalLlmServer.respondToRequest(requestId, 500,
        JSON.stringify({ error: { message: errMsg } }));
    }
  }

  // Start the native HTTP server
  await LocalLlmServer.start(LOCAL_PORT);
  serverRunning = true;
  serverStarting = false;
  logger.info(`[LocalLLM] Server started on http://127.0.0.1:${LOCAL_PORT}`);
}

export async function stopLocalLlmServer(): Promise<void> {
  if (unregisterUnloadHandler) {
    unregisterUnloadHandler();
    unregisterUnloadHandler = null;
  }
  if (requestSubscription) {
    requestSubscription.remove();
    requestSubscription = null;
  }
  if (serverRunning) {
    await LocalLlmServer.stop();
    serverRunning = false;
  }
  if (llamaContext) {
    await llamaContext.release();
    llamaContext = null;
  }
  await offlineSovereignGuard.forceUnloadToResidentSpine("server_stopped");
  logger.info("[LocalLLM] Server stopped");
}

export function isLocalLlmRunning(): boolean {
  return serverRunning && llamaContext !== null;
}

export const LOCAL_LLM_URL = `http://127.0.0.1:${LOCAL_PORT}`;
