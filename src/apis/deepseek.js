import { message } from "antd";

import { DEEPSEEK_API_KEY } from "@/config/deepseekKey";

const API_BASE_URL = "https://api.deepseek.com/v1";
let currentAbortController = null;

// 🌊 流式对话（核心函数）
/**
 * 调用 DeepSeek 接口获取流式响应。
 * @param {Array} messages 上下文消息数组
 * @param {Function} onChunk 内容增量回调
 * @param {Function} onDone 完成回调
 * @param {Function} onReasoning 推理内容回调
 */
export async function chatStream(
  messages,
  onChunk,
  onDone,
  onReasoning,
  model = "deepseek-reasoner",
) {
  const emitTokens = (tokens, callback) => {
    if (!callback || tokens === undefined || tokens === null) {
      return;
    }
    if (Array.isArray(tokens)) {
      tokens.forEach((token) => callback(token));
    } else {
      callback(tokens);
    }
  };

  const apiKey = (DEEPSEEK_API_KEY ?? "").trim();
  currentAbortController = new AbortController();
  const signal = currentAbortController.signal;

  const emitDoneOnce = (() => {
    let done = false;
    return () => {
      if (done) return;
      done = true;
      onDone?.();
    };
  })();

  try {
    const response = await fetch(`${API_BASE_URL}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      },
      body: JSON.stringify({
        model: model || "deepseek-reasoner",
        messages,
        stream: true,
      }),
      signal,
    });

    if (!response.ok) {
      const text = await response.text();
      let errorMessage = `请求失败（${response.status}）`;
      try {
        const payload = JSON.parse(text);
        errorMessage = payload?.error?.message || errorMessage;
      } catch {
        if (text) errorMessage = text;
      }
      message.error(errorMessage);
      throw new Error(errorMessage);
    }

    if (!response.body) {
      throw new Error("当前浏览器不支持流式响应");
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (!data) continue;
        if (data === "[DONE]") {
          emitDoneOnce();
          return;
        }

        let payload;
        try {
          payload = JSON.parse(data);
        } catch {
          // 局部损坏/非 JSON 片段，直接跳过，避免中断整个流。
          continue;
        }

        const delta = payload?.choices?.[0]?.delta?.content;
        if (delta) {
          emitTokens(delta, onChunk);
        }

        const reasoning = payload?.choices?.[0]?.delta?.reasoning_content;
        if (reasoning) {
          emitTokens(reasoning, onReasoning);
        }
      }
    }
  } catch (error) {
    if (error?.name === "AbortError") {
      emitDoneOnce();
      return;
    }
    throw error;
  } finally {
    currentAbortController = null;
    emitDoneOnce();
  }
}
export function abortStream() {
  if (currentAbortController) {
    currentAbortController.abort();
    currentAbortController = null;
  }
}
