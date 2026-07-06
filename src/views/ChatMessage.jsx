import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  CopyOutlined,
  DeleteOutlined,
  EditOutlined,
  CloseOutlined,
  ReloadOutlined,
  SnippetsOutlined,
} from "@ant-design/icons";
import { Select, Tooltip } from "antd";
import hljs from "highlight.js";
import "highlight.js/styles/github.css";
import MarkdownIt from "markdown-it";
import { markdownItTable } from "markdown-it-table";
import { Virtuoso } from "react-virtuoso";

import { abortStream, chatStream } from "@/apis/deepseek";
import AttachmentPreview from "@/components/chat/AttachmentPreview";
import ChatInput from "@/components/chat/ChatInput";
import { useSessionStore } from "@/stores/session";
import assistantAvatar from "@/assets/avatars/assistant.svg";
import userAvatar from "@/assets/avatars/user.svg";

import "./ChatMessage.css";

const CHAT_EVENTS = ["wheel", "touchstart", "mousedown", "keydown"];
const STREAM_BUFFER_DELAY = 40;

const ChatMessage = forwardRef((_, ref) => {
  const {
    session,
    curname,
    reason,
    showreason,
    model,
    modelOptions,
  } = useSessionStore();

  // Get actions from store without subscribing to them
  const store = useSessionStore.getState();
  const {
    setModel,
    sessionpush,
    reasonadd,
    add,
    adddelta,
    getMessagesForModel,
    trimMessagesFrom,
    removeMessageAt,
    selecthistory,
    qiehuan,
    updateTitle,
  } = store;

  const [msg, setMsg] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [showNewMessageIndicator, setShowNewMessageIndicator] = useState(false);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [tempTitle, setTempTitle] = useState("");
  const [scrollElement, setScrollElement] = useState(null);

  const autoScroll = useRef(true);
  const pendingDeltas = useRef("");
  const bufferTimer = useRef(null);
  const isTypingRef = useRef(false);
  const activeStreamIdRef = useRef(0);
  const previousConversationRef = useRef(curname);

  const md = useMemo(() => {
    const renderer = new MarkdownIt({
      highlight: (code, lang) => {
        const validLang = !!(lang && hljs.getLanguage(lang));
        const highlighted = validLang
          ? hljs.highlight(code, { language: lang }).value
          : hljs.highlightAuto(code).value;
        return `<pre><code class="hljs ${validLang ? `language-${lang}` : ""}">${highlighted}</code></pre>`;
      },
      html: true,
      linkify: true,
      breaks: true,
      typographer: true,
      tables: true,
    });
    renderer.use(markdownItTable);
    return renderer;
  }, []);

  const messages = useMemo(() => {
    const currentMessages = session[curname] ?? [];
    return currentMessages.map((item, idx) => ({
      ...item,
      attachments: Array.isArray(item.attachments) ? item.attachments : [],
      _key: `${item.role}-${idx}`,
    }));
  }, [curname, session]);

  const reasoningList = useMemo(
    () => reason[curname] ?? [],
    [curname, reason],
  );

  const reasonVisibility = useMemo(
    () => showreason[curname] ?? [],
    [curname, showreason],
  );

  const shouldUseReasoner = model === "deepseek-reasoner";

  isTypingRef.current = isTyping;

  const renderMarkdown = useCallback(
    (raw) => md.render(raw || ""),
    [md],
  );

  const getChatContainer = useCallback(() => scrollElement, [scrollElement]);

  const forceScrollToBottom = useCallback(async () => {
    const container = getChatContainer();
    if (!container) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
    container.scrollTop = container.scrollHeight;
    requestAnimationFrame(() => {
      container.scrollTo({
        top: container.scrollHeight,
        behavior: "smooth",
      });
    });
  }, [getChatContainer]);

  const scrollToBottom = useCallback(async () => {
    if (!autoScroll.current) return;
    const container = getChatContainer();
    if (!container) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
    container.scrollTop = container.scrollHeight;
  }, [getChatContainer]);

  const scrollToBottomOnClick = async () => {
    autoScroll.current = true;
    setShowNewMessageIndicator(false);
    await scrollToBottom();
  };

  const handleUserInteraction = useCallback(() => {
    autoScroll.current = false;
    if (isTypingRef.current) {
      setShowNewMessageIndicator(true);
    }
  }, []);

  const handleScroll = useCallback(() => {
    const container = getChatContainer();
    if (!container) return;
    const { scrollTop, scrollHeight, clientHeight } = container;
    if (scrollTop + clientHeight < scrollHeight - 10) {
      autoScroll.current = false;
      if (isTypingRef.current) {
        setShowNewMessageIndicator(true);
      }
    } else {
      autoScroll.current = true;
      setShowNewMessageIndicator(false);
    }
  }, [getChatContainer]);

  useEffect(() => {
    const container = scrollElement;
    if (!container) return;
    CHAT_EVENTS.forEach((event) =>
      container.addEventListener(event, handleUserInteraction, { passive: true }),
    );
    container.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      CHAT_EVENTS.forEach((event) =>
        container.removeEventListener(event, handleUserInteraction),
      );
      container.removeEventListener("scroll", handleScroll);
    };
  }, [handleScroll, handleUserInteraction, scrollElement]);

  const flushBuffer = useCallback(() => {
    if (!pendingDeltas.current) return;
    adddelta(pendingDeltas.current);
    pendingDeltas.current = "";
    scrollToBottom();
  }, [adddelta, scrollToBottom]);

  const onDelta = (delta) => {
    pendingDeltas.current += delta;
    if (!bufferTimer.current) {
      bufferTimer.current = setTimeout(() => {
        flushBuffer();
        bufferTimer.current = null;
      }, STREAM_BUFFER_DELAY);
    }
  };

  const handleReasoningDelta = (delta) => {
    if (!shouldUseReasoner) return;
    add(delta);
    scrollToBottom();
  };

  const handleStreamFinished = () => {
    setIsTyping(false);
    flushBuffer();
    setShowNewMessageIndicator(false);
  };

  const stopActiveResponse = useCallback(
    ({ keepBufferedContent = true } = {}) => {
      if (!isTypingRef.current) return;
      activeStreamIdRef.current += 1;
      abortStream();
      setIsTyping(false);
      setShowNewMessageIndicator(false);
      if (bufferTimer.current) {
        clearTimeout(bufferTimer.current);
        bufferTimer.current = null;
      }
      if (keepBufferedContent) {
        flushBuffer();
      } else {
        pendingDeltas.current = "";
      }
    },
    [flushBuffer],
  );

  useEffect(() => {
    if (!isTyping) {
      flushBuffer();
    }
  }, [flushBuffer, isTyping]);

  useEffect(() => {
    addCopyButtons();
  }, [messages]);

  useEffect(() => {
    forceScrollToBottom();
  }, [forceScrollToBottom]);

  useEffect(() => {
    const hasConversationSwitched = previousConversationRef.current !== curname;
    if (hasConversationSwitched) {
      // 切换会话时立即终止旧回复，且不把旧缓冲写入新会话。
      stopActiveResponse({ keepBufferedContent: false });
    }
    previousConversationRef.current = curname;
    autoScroll.current = true;
    setShowNewMessageIndicator(false);
    forceScrollToBottom();
  }, [curname, forceScrollToBottom, stopActiveResponse]);

  useEffect(
    () => () => {
      clearTimeout(bufferTimer.current);
      flushBuffer();
    },
    [flushBuffer],
  );

  const addCopyButtons = () => {
    requestAnimationFrame(() => {
      const codeBlocks = document.querySelectorAll(".content pre");
      codeBlocks.forEach((block) => {
        if (block.querySelector(".copy-btn")) return;
        const button = document.createElement("button");
        button.className = "copy-btn";
        button.innerHTML = "复制";
        button.addEventListener("click", () => {
          const code = block.querySelector("code")?.textContent ?? "";
          navigator.clipboard.writeText(code).then(() => {
            button.textContent = "已复制！";
            setTimeout(() => {
              button.textContent = "复制";
            }, 2000);
          });
        });
        block.appendChild(button);
      });
    });
  };

  const copyMessage = (text) => {
    navigator.clipboard.writeText((text ?? "").trim());
  };

  const copyMessageMarkdown = (text) => {
    navigator.clipboard.writeText(text ?? "");
  };

  const submit = async ({ attachments = [] } = {}) => {
    const trimmed = msg.trim();
    if (!trimmed && !attachments.length) return;

    // 提交新问题时，先中断旧流并落盘已缓冲文本，避免串流污染。
    stopActiveResponse({ keepBufferedContent: true });
    const streamId = activeStreamIdRef.current + 1;
    activeStreamIdRef.current = streamId;

    const placeholder = "";
    sessionpush({
      role: "user",
      content: trimmed,
      attachments,
    });
    if (shouldUseReasoner) {
      reasonadd(placeholder);
      reasonadd(placeholder);
    }
    setMsg("");
    await scrollToBottom();

    sessionpush({ role: "assistant", content: "", attachments: [] });
    setIsTyping(true);
    autoScroll.current = true;

    try {
      const payloadMessages = getMessagesForModel();
      if (payloadMessages.length) {
        payloadMessages.pop();
      }
      await chatStream(
        payloadMessages,
        (delta) => {
          if (activeStreamIdRef.current !== streamId) return;
          onDelta(delta);
        },
        () => {
          if (activeStreamIdRef.current !== streamId) return;
          handleStreamFinished();
        },
        (delta) => {
          if (activeStreamIdRef.current !== streamId) return;
          handleReasoningDelta(delta);
        },
        model,
      );
    } catch (error) {
      if (activeStreamIdRef.current !== streamId) {
        return;
      }
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/e9c2adad-14c3-4d31-8e89-5345ba70dd95', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          location: 'ChatMessage.jsx:308',
          message: 'Chat stream error caught',
          data: {
            error: error?.message || 'Unknown error',
            errorName: error?.name || 'Unknown',
            stack: error?.stack?.substring(0, 500) || 'No stack trace',
            model: model,
            messageCount: payloadMessages?.length || 0
          },
          timestamp: Date.now(),
          sessionId: 'debug-session',
          runId: 'error-debug',
          hypothesisId: 'A'
        })
      }).catch(() => {});
      // #endregion

      setIsTyping(false);
      adddelta("抱歉，回复生成出错");
      setShowNewMessageIndicator(false);
      flushBuffer();
      console.error(error);
    } finally {
      if (activeStreamIdRef.current === streamId) {
        autoScroll.current = true;
      }
    }
  };

  const handleDeleteMessage = (index) => {
    removeMessageAt(index);
  };

  const handleRegenerateMessage = async (index) => {
    const target = messages[index];
    if (!target || target.role !== "assistant" || isTyping) {
      return;
    }

    trimMessagesFrom(index);
    const placeholder = "";
    if (shouldUseReasoner) {
      reasonadd(placeholder);
    }

    sessionpush({ role: "assistant", content: "", attachments: [] });
    setIsTyping(true);
    autoScroll.current = true;
    const streamId = activeStreamIdRef.current + 1;
    activeStreamIdRef.current = streamId;

    try {
      const payloadMessages = getMessagesForModel();
      if (payloadMessages.length) {
        payloadMessages.pop();
      }
      await chatStream(
        payloadMessages,
        (delta) => {
          if (activeStreamIdRef.current !== streamId) return;
          onDelta(delta);
        },
        () => {
          if (activeStreamIdRef.current !== streamId) return;
          handleStreamFinished();
        },
        (delta) => {
          if (activeStreamIdRef.current !== streamId) return;
          handleReasoningDelta(delta);
        },
        model,
      );
    } catch (error) {
      if (activeStreamIdRef.current !== streamId) {
        return;
      }
      setIsTyping(false);
      adddelta("抱歉，重新生成时出错");
      setShowNewMessageIndicator(false);
      flushBuffer();
      console.error(error);
    } finally {
      if (activeStreamIdRef.current === streamId) {
        autoScroll.current = true;
      }
    }
  };

  const avatarForRole = (role) => (role === "user" ? userAvatar : assistantAvatar);

  const startEditing = () => {
    setTempTitle(curname);
    setIsEditingTitle(true);
    requestAnimationFrame(() => {
      const input = document.querySelector(".title-input");
      input?.focus();
    });
  };

  const saveTitle = () => {
    if (tempTitle.trim()) {
      selecthistory(curname);
      updateTitle(tempTitle.trim());
    }
    setIsEditingTitle(false);
  };

  const cancelEditing = () => {
    setIsEditingTitle(false);
    setTempTitle("");
  };

  const toggleReason = (index) => {
    qiehuan(index);
  };

  const reasoningText = (index) => reasoningList[index] ?? "";
  const shouldDisplayReason = (index) => {
    const text = reasoningText(index);
    return text.trim() && (reasonVisibility[index] ?? false);
  };

  useImperativeHandle(ref, () => ({
    selecthistory: (name) => {
      if (name !== curname) {
        stopActiveResponse({ keepBufferedContent: true });
      } else {
        flushBuffer();
      }
      selecthistory(name);
    },
  }), [curname, flushBuffer, selecthistory, stopActiveResponse]);

  return (
    <div className="chat-view">
      <div className="header">
        <div className="header-title">
          {!isEditingTitle ? (
            <>
              {curname}
              <EditOutlined onClick={startEditing} />
            </>
          ) : (
            <>
              <input
                value={tempTitle}
                onChange={(event) => setTempTitle(event.target.value)}
                className="title-input"
                onKeyUp={(event) => {
                  if (event.key === "Enter") saveTitle();
                }}
                onBlur={saveTitle}
              />
              <CloseOutlined onClick={cancelEditing} />
            </>
          )}
        </div>
        <Select
        value={model}
        onChange={setModel}
        size="large"
        className="model-select"
        disabled={isTyping}
        placeholder="选择模型"
        options={modelOptions.map((option) => ({
          label: option.label,
          value: option.value,
        }))}
          popupMatchSelectWidth={false}
      />
      </div>

      <Virtuoso
        className="content"
        data={messages}
        computeItemKey={(index, item) => item._key || `${item.role}-${index}`}
        scrollerRef={setScrollElement}
        itemContent={(index, item) => (
          <div
            className={`message-row ${item.role === "user" ? "is-user" : "is-assistant"}`}
            data-index={index}
          >
            <img
              className="message-avatar"
              src={avatarForRole(item.role)}
              alt={item.role === "user" ? "用户头像" : "AI头像"}
            />
            <div
              className={`message ${item.role === "user" ? "user-message" : "assistant-message"}`}
            >
              <div className="message-header">
                <span className="message-role">
                  {item.role === "user" ? "我" : "DeepSeek"}
                </span>
                <div className="message-actions">
                  <Tooltip title="复制纯文本" placement="top">
                    <button onClick={() => copyMessage(item.content)} className="action-btn">
                      <CopyOutlined />
                    </button>
                  </Tooltip>
                  {item.role === "assistant" ? (
                    <>
                      <Tooltip title="复制全文" placement="top">
                        <button
                          onClick={() => copyMessageMarkdown(item.content)}
                          className="action-btn"
                        >
                          <SnippetsOutlined />
                        </button>
                      </Tooltip>
                      <Tooltip title="重新回复" placement="top">
                        <button
                          onClick={() => handleRegenerateMessage(index)}
                          className="action-btn"
                        >
                          <ReloadOutlined />
                        </button>
                      </Tooltip>
                    </>
                  ) : null}
                  <Tooltip title="删除此消息" placement="top">
                    <button onClick={() => handleDeleteMessage(index)} className="action-btn">
                      <DeleteOutlined />
                    </button>
                  </Tooltip>
                </div>
              </div>

              {reasoningText(index).trim() ? (
                <>
                  <div className="reasoning-header">
                    <span>思考过程</span>
                    <button className="reason-toggle" onClick={() => toggleReason(index)}>
                      {shouldDisplayReason(index) ? "收起" : "展开"}
                    </button>
                  </div>
                  {shouldDisplayReason(index) ? (
                    <div className="reasoning-body">{reasoningText(index)}</div>
                  ) : null}
                </>
              ) : null}

              <div
                className="message-body"
                dangerouslySetInnerHTML={{ __html: renderMarkdown(item.content) }}
              />

              {item.attachments?.length ? (
                <AttachmentPreview attachments={item.attachments} />
              ) : null}
            </div>
          </div>
        )}
      />

      <ChatInput msg={msg} onMsgChange={setMsg} isTyping={isTyping} onSubmit={submit} />

      {showNewMessageIndicator ? (
        <div className="new-message-indicator" onClick={scrollToBottomOnClick}>
          新消息
        </div>
      ) : null}
    </div>
  );
});

ChatMessage.displayName = "ChatMessage";

export default ChatMessage;
