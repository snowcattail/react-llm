import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  AudioOutlined,
  CloseOutlined,
  PaperClipOutlined,
  SendOutlined,
  StopOutlined,
  UploadOutlined,
} from "@ant-design/icons";
import { message, Modal } from "antd";
import JSZip from "jszip";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import pdfWorker from "pdfjs-dist/build/pdf.worker?url";

import { abortStream } from "@/apis/deepseek";

import "./ChatInput.css";

if (pdfjsLib?.GlobalWorkerOptions) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;
}

const ALLOWED_EXTENSIONS = new Set([
  "txt",
  "md",
  "csv",
  "json",
  "log",
  "pdf",
  "doc",
  "docx",
  "xml",
  "yml",
  "yaml",
  "html",
  "css",
  "scss",
  "less",
  "js",
  "jsx",
  "ts",
  "tsx",
  "vue",
  "py",
  "java",
  "c",
  "cpp",
  "cc",
  "h",
  "hpp",
  "cs",
  "php",
  "rb",
  "go",
  "rs",
  "kt",
  "swift",
  "sql",
  "sh",
]);

const ALLOWED_MIME_TYPES = new Set([
  "text/plain",
  "text/csv",
  "text/markdown",
  "application/json",
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/xml",
  "text/xml",
  "text/html",
  "text/css",
  "text/x-python",
  "text/x-java-source",
  "text/x-c",
  "text/x-c++",
  "text/x-script.python",
  "application/javascript",
  "text/javascript",
]);

const MAX_FILE_SIZE = 8 * 1024 * 1024;
const MAX_TEXT_PREVIEW = 8000;

const formatSize = (size) => {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
};

const truncatePreview = (text = "") => {
  const trimmed = text.trim();
  const body = trimmed.slice(0, MAX_TEXT_PREVIEW);
  const note =
    trimmed.length > MAX_TEXT_PREVIEW
      ? "内容已截断，仅展示前 8000 字符"
      : "";
  return { body, note };
};

const readAsPlainText = (file) =>
  new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = (reader.result ?? "").toString();
      resolve(truncatePreview(result));
    };
    reader.readAsText(file, "utf-8");
  });

const extractDocxText = async (file) => {
  try {
    const arrayBuffer = await file.arrayBuffer();
    const zip = await JSZip.loadAsync(arrayBuffer);
    const documentFile = zip.file("word/document.xml");
    if (!documentFile) {
      return {
        body: "",
        note: "未能解析 DOCX 正文内容，已附带文件信息。",
      };
    }
    const xml = await documentFile.async("string");
    const parser = new DOMParser();
    const doc = parser.parseFromString(xml, "application/xml");
    const paragraphs = Array.from(doc.getElementsByTagName("w:p"));
    const text = paragraphs
      .map((p) =>
        Array.from(p.getElementsByTagName("w:t"))
          .map((node) => node.textContent)
          .join(""),
      )
      .join("\n")
      .replace(/\n{3,}/g, "\n\n");
    if (!text.trim()) {
      return {
        body: "",
        note: "DOCX 文件未检测到可提取的文本内容。",
      };
    }
    return truncatePreview(text);
  } catch (error) {
    console.error("Failed to extract DOCX", error);
    return {
      body: "",
      note: "解析 DOCX 文件时出错，已附带文件元信息。",
    };
  }
};

const extractPdfText = async (file) => {
  try {
    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    const chunks = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const pageText = content.items
        .map((item) => ("str" in item ? item.str : ""))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      if (pageText) {
        chunks.push(pageText);
      }
      if (chunks.join("\n\n").length > MAX_TEXT_PREVIEW * 1.5) {
        break;
      }
    }
    const combined = chunks.join("\n\n");
    if (!combined.trim()) {
      return {
        body: "",
        note: "PDF 文件未检测到可提取的文本内容。",
      };
    }
    return truncatePreview(combined);
  } catch (error) {
    console.error("Failed to extract PDF", error);
    return {
      body: "",
      note: "解析 PDF 文件时出错，已附带文件元信息。",
    };
  }
};

const readFileContent = async (file) => {
  const name = file.name || "";
  const type = file.type || "";

  if (
    type.startsWith("text/") ||
    type.includes("json") ||
    /\.(md|txt|csv|json|log)$/i.test(name)
  ) {
    return readAsPlainText(file);
  }

  if (/\.docx$/i.test(name) || type.includes("officedocument.wordprocessingml")) {
    return extractDocxText(file);
  }

  if (/\.pdf$/i.test(name) || type === "application/pdf") {
    return extractPdfText(file);
  }

  return {
    body: "",
    note: "该文件为非文本格式，已附带元信息供参考。",
  };
};

const isFileTypeAllowed = (file) => {
  const name = file.name || "";
  const extension = name.split(".").pop()?.toLowerCase() || "";
  const type = (file.type || "").toLowerCase();

  if (extension && ALLOWED_EXTENSIONS.has(extension)) {
    return true;
  }

  if (type && ALLOWED_MIME_TYPES.has(type)) {
    return true;
  }

  return false;
};

const createAttachmentId = () => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
};

const ChatInput = ({ msg, onMsgChange, isTyping, onSubmit }) => {
  const textareaRef = useRef(null);
  const fileInputRef = useRef(null);
  const recognitionRef = useRef(null);

  const [attachments, setAttachments] = useState([]);
  const [speechPreview, setSpeechPreview] = useState("");
  const [isRecording, setIsRecording] = useState(false);

  const isSpeechSupported = useMemo(
    () =>
      typeof window !== "undefined" &&
      ("webkitSpeechRecognition" in window || "SpeechRecognition" in window),
    [],
  );

  const acceptAttribute = useMemo(
    () => Array.from(ALLOWED_EXTENSIONS).map((ext) => `.${ext}`).join(","),
    [],
  );

  const placeholder = isSpeechSupported
    ? "输入你的问题，或点击语音输入按钮试试看…"
    : "输入你的问题…";

  const sendDisabled = !msg.trim() && attachments.length === 0;

  const resize = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;

    const minHeight = 120;
    const maxHeight = 240;
    el.style.height = "auto";
    const nextHeight = Math.min(Math.max(el.scrollHeight, minHeight), maxHeight);
    el.style.height = `${nextHeight}px`;
    el.style.overflowY = el.scrollHeight > maxHeight ? "auto" : "hidden";
  }, []);

  useEffect(() => {
    resize();
  }, [resize]);

  useEffect(() => {
    if (!msg.trim()) {
      resize();
    }
  }, [msg, resize]);

  useEffect(() => {
    if (isTyping) {
      stopRecording();
    }
  }, [isTyping]);

  useEffect(
    () => () => {
      stopRecording();
    },
    [],
  );

  const showUnsupportedFileAlert = (file) =>
    new Promise((resolve) => {
      let resolved = false;
      const finish = () => {
        if (resolved) return;
        resolved = true;
        resolve();
      };
      const modal = Modal.warning({
        title: "文件类型不支持",
        content: `${file.name || "该文件"} 的格式暂不支持，请上传文本、文档或常见代码文件。`,
        centered: true,
        maskClosable: true,
        onOk: finish,
        onCancel: finish,
        afterClose: finish,
      });

      if (modal && typeof modal.destroy === "function") {
        modal.update?.({
          onOk: () => {
            modal.destroy();
            finish();
          },
          onCancel: () => {
            modal.destroy();
            finish();
          },
        });
      }
    });

  const handleFileChange = async (event) => {
    const files = Array.from(event.target.files || []);
    if (!files.length) return;

    for (const file of files) {
      if (!isFileTypeAllowed(file)) {
        await showUnsupportedFileAlert(file);
        continue;
      }

      if (file.size > MAX_FILE_SIZE) {
        message.warning(`${file.name} 超过 ${formatSize(MAX_FILE_SIZE)}，已忽略`);
        continue;
      }

      const { body, note } = await readFileContent(file);
      setAttachments((prev) => [
        ...prev,
        {
          id: createAttachmentId(),
          name: file.name,
          size: file.size,
          type: file.type || "unknown",
          body,
          note,
          addedAt: Date.now(),
        },
      ]);
    }

    event.target.value = "";
    await new Promise((resolve) => setTimeout(resolve, 0));
    resize();
  };

  const removeAttachment = (id) => {
    setAttachments((prev) => prev.filter((item) => item.id !== id));
  };

  const triggerFilePicker = () => {
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
      fileInputRef.current.click();
    }
  };

  const handleSubmit = () => {
    if (sendDisabled) return;
    onSubmit?.({
      attachments: attachments.map((item) => ({ ...item })),
    });
    setAttachments([]);
    setSpeechPreview("");
    resize();
  };

  const handleKeyDown = (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();

    if (event.shiftKey) {
      const el = textareaRef.current;
      if (!el) return;
      const { selectionStart, selectionEnd } = el;
      const newValue = `${msg.slice(0, selectionStart)}\n${msg.slice(selectionEnd)}`;
      onMsgChange(newValue);
      requestAnimationFrame(() => {
        el.selectionStart = el.selectionEnd = selectionStart + 1;
        resize();
      });
      return;
    }

    handleSubmit();
  };

  const ensureRecognition = () => {
    if (!isSpeechSupported || recognitionRef.current) return;

    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;
    const instance = new SpeechRecognition();
    instance.lang = "zh-CN";
    instance.interimResults = true;
    instance.continuous = true;

    instance.onresult = (event) => {
      let finalText = "";
      let interimText = "";

      for (const result of event.results) {
        if (result.isFinal) {
          finalText += result[0].transcript;
        } else {
          interimText += result[0].transcript;
        }
      }

      if (finalText) {
        onMsgChange((prev) => `${prev} ${finalText}`.trim());
        requestAnimationFrame(resize);
      }

      setSpeechPreview(interimText);
    };

    instance.onerror = () => {
      stopRecording();
    };

    instance.onend = () => {
      stopRecording();
    };

    recognitionRef.current = instance;
  };

  const startRecording = () => {
    if (!isSpeechSupported || isRecording) return;
    ensureRecognition();
    try {
      recognitionRef.current?.start();
      setIsRecording(true);
      setSpeechPreview("正在听…");
    } catch (error) {
      console.error(error);
      message.error("无法启动语音识别");
      setIsRecording(false);
    }
  };

  const stopRecording = () => {
    if (recognitionRef.current && typeof recognitionRef.current.stop === "function") {
      recognitionRef.current.stop();
    }
    setIsRecording(false);
    setSpeechPreview("");
  };

  const toggleRecording = () => {
    if (isRecording) {
      stopRecording();
    } else {
      startRecording();
    }
  };

  const stopGeneration = () => {
    abortStream();
  };

  return (
    <div className="chat-input-container">
      <div className="input-area">
        <textarea
          ref={textareaRef}
          value={msg}
          onChange={(event) => onMsgChange(event.target.value)}
          className="inputbox"
          placeholder={placeholder}
          onInput={resize}
          onKeyDown={handleKeyDown}
        />

        {attachments.length > 0 ? (
          <div className="attachments">
            {attachments.map((file) => (
              <div key={file.id} className="attachment-chip">
                <PaperClipOutlined className="attachment-icon" />
                <div className="attachment-meta">
                  <span className="attachment-name">{file.name}</span>
                  <span className="attachment-size">{formatSize(file.size)}</span>
                </div>
                <button
                  className="attachment-remove"
                  type="button"
                  onClick={() => removeAttachment(file.id)}
                >
                  <CloseOutlined />
                </button>
              </div>
            ))}
          </div>
        ) : null}

        {speechPreview ? (
          <div className="speech-preview">
            <AudioOutlined />
            <span>{speechPreview}</span>
          </div>
        ) : null}

        <div className="toolbar">
          <button className="toolbar-btn" type="button" onClick={triggerFilePicker}>
            <UploadOutlined />
            <span>上传文件</span>
          </button>
          {isSpeechSupported ? (
            <button
              className={`toolbar-btn ${isRecording ? "recording" : ""}`}
              type="button"
              onClick={toggleRecording}
              disabled={isTyping}
            >
              <AudioOutlined />
              <span>{isRecording ? "停止语音" : "语音输入"}</span>
            </button>
          ) : null}
          <span className="toolbar-hint">Shift + Enter 换行</span>
        </div>
      </div>

      <div className="action-area">
        {!isTyping ? (
          <button
            className="send-button"
            type="button"
            disabled={sendDisabled}
            onClick={handleSubmit}
          >
            <span>发送</span>
            <SendOutlined />
          </button>
        ) : (
          <button className="stop-button" type="button" onClick={stopGeneration}>
            停止
            <StopOutlined className="stop-icon" />
          </button>
        )}
      </div>

      <input
        ref={fileInputRef}
        className="file-input"
        type="file"
        multiple
        accept={acceptAttribute}
        onChange={handleFileChange}
      />
    </div>
  );
};

export default ChatInput;
