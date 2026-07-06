import React, { useMemo, useRef, useState, useCallback } from "react";

import {
  CloseOutlined,
  DeleteOutlined,
  EditOutlined,
  MessageOutlined,
  MoonOutlined,
  PlusOutlined,
  SearchOutlined,
  SunOutlined,
} from "@ant-design/icons";
import { Input, message, Modal } from "antd";

import { useSessionStore } from "@/stores/session";
import { useThemeStore } from "@/stores/theme";

import "./ConversationSidebar.css";

const formatTime = (timestamp) => {
  if (!timestamp) return "未开始";
  const diff = Date.now() - timestamp;
  const minute = 60 * 1000;
  const hour = 60 * minute;
  const day = 24 * hour;

  if (diff < minute) return "刚刚";
  if (diff < hour) return `${Math.floor(diff / minute)} 分钟前`;
  if (diff < day) return `${Math.floor(diff / hour)} 小时前`;
  return new Date(timestamp).toLocaleString();
};

const ConversationSidebar = ({ onSelectConversation }) => {
  const listRef = useRef(null);
  const [keyword, setKeyword] = useState("");

  const {
    session,
    time,
    curname,
  } = useSessionStore();

  // Get actions from store without subscribing to them
  const store = useSessionStore.getState();
  const {
    getAllSessions,
    newchat,
    clear,
    deletehistory,
    selecthistory,
    updateTitle,
  } = store;

  const mode = useThemeStore((state) => state.mode);
  const toggleMode = useThemeStore((state) => state.toggleMode);
  const isDark = mode === "dark";

  const conversations = useMemo(() => {
    const names = getAllSessions();
    return names.map((name) => {
      const messages = session[name] ?? [];
      const lastMessage = messages[messages.length - 1];
      const updatedAt = time[name] ?? 0;

      const attachmentNames = Array.isArray(lastMessage?.attachments)
        ? lastMessage.attachments.map((item) => item.name).join("、")
        : "";

      const previewText = lastMessage?.content?.trim()
        ? lastMessage.content.replace(/\s+/g, " ")
        : attachmentNames
          ? `附件: ${attachmentNames}`
          : "空对话";

      return {
        name,
        updatedAt,
        preview: previewText.slice(0, 50),
      };
    });
  }, [getAllSessions, session, time]);

  const filteredConversations = useMemo(() => {
    const query = keyword.trim().toLowerCase();

    return conversations
      .map((conversation) => ({
        ...conversation,
        timeLabel: formatTime(conversation.updatedAt),
      }))
      .filter(
        (conversation) =>
          !query ||
          conversation.name.toLowerCase().includes(query) ||
          conversation.preview.toLowerCase().includes(query),
      )
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }, [conversations, keyword]);

  const handleNewChat = async () => {
    const { created } = newchat();
    setKeyword("");
    if (listRef.current) {
      listRef.current.scrollTop = 0;
    }
    if (created) {
      message.success("已创建新对话");
    } else {
      message.info("已切换到等待输入的新对话");
    }
  };

  const handleClearHistory = () => {
    if (!getAllSessions().length) return;

    Modal.confirm({
      title: "清空历史",
      content: "确认清空全部对话记录吗？",
      okText: "清空",
      cancelText: "取消",
      centered: true,
      onOk: () => {
        clear();
        setKeyword("");
        message.success("已清空历史对话");
      },
    });
  };

  const handleDelete = (name) => {
    deletehistory(name);
    message.success("对话已删除");
  };

  const handleSelect = (name) => {
    selecthistory(name);
    onSelectConversation?.(name);
  };

  const handleRename = (name) => {
    let value = name;
    const save = () => {
      const trimmed = value.trim();
      if (!trimmed) {
        message.warning("标题不能为空");
        return Promise.reject();
      }
      if (trimmed === name) {
        return null;
      }
      selecthistory(name);
      updateTitle(trimmed);
      message.success("标题已更新");
      return null;
    };

    const modal = Modal.confirm({
      title: "重命名对话",
      okText: "保存",
      cancelText: "取消",
      centered: true,
      content: (
        <Input
          defaultValue={name}
          autoFocus
          onChange={(event) => {
            value = event.target.value;
          }}
          onPressEnter={(event) => {
            event?.preventDefault();
            Promise.resolve(save())
              .then(() => modal.destroy())
              .catch(() => {});
          }}
        />
      ),
      onOk: () => Promise.resolve(save()),
    });
  };

  return (
    <aside className="sidebar">
      <header className="sidebar-header">
        <div className="brand-row">
          <div className="brand">
            <span className="brand__title">DeepSeek</span>
            <span className="brand__subtitle">智能对话助手</span>
          </div>
          <button className="theme-toggle" type="button" onClick={toggleMode}>
            <span className="theme-toggle__icon">
              {isDark ? <SunOutlined /> : <MoonOutlined />}
            </span>
            <span>{isDark ? "日间模式" : "夜间模式"}</span>
          </button>
        </div>
        <button type="button" className="new-chat-btn" onClick={handleNewChat}>
          <PlusOutlined />
          <span>新建对话</span>
        </button>
      </header>

      <div className="sidebar-tools">
        <Input
          value={keyword}
          onChange={(event) => setKeyword(event.target.value)}
          placeholder="搜索历史对话"
          allowClear
          prefix={<SearchOutlined />}
          className="search-input"
        />
        <div className="sidebar-stats">
          <span>共 {filteredConversations.length} 个对话</span>
          <button className="clear-btn" type="button" onClick={handleClearHistory}>
            <DeleteOutlined />
            清空
          </button>
        </div>
      </div>

      <div className="conversation-list" ref={listRef}>
        {filteredConversations.map((conversation) => (
          <div
            key={conversation.name}
            className={`conversation-item ${
              conversation.name === curname ? "active" : ""
            }`}
            onClick={() => handleSelect(conversation.name)}
          >
            <div className="conversation-item__main">
              <div className="conversation-item__title">{conversation.name}</div>
              <time className="conversation-item__time">{conversation.timeLabel}</time>
            </div>
            <div className="conversation-item__preview">{conversation.preview}</div>
            <div className="conversation-item__actions" onClick={(event) => event.stopPropagation()}>
              <button
                className="rename-btn"
                type="button"
                onClick={() => handleRename(conversation.name)}
                aria-label="重命名"
              >
                <EditOutlined />
              </button>
              <button
                className="delete-btn"
                type="button"
                onClick={() => handleDelete(conversation.name)}
                aria-label="删除"
              >
                <CloseOutlined />
              </button>
            </div>
          </div>
        ))}

        {!filteredConversations.length ? (
          <div className="empty-state">
            <MessageOutlined className="empty-state__icon" />
            <p>暂无历史记录，点击“新建对话”开始吧！</p>
          </div>
        ) : null}
      </div>
    </aside>
  );
};

export default ConversationSidebar;
