import React, { useEffect, useRef, useState } from "react";

import { CloseOutlined, MenuOutlined } from "@ant-design/icons";

import ConversationSidebar from "@/components/chat/ConversationSidebar";
import ChatMessage from "@/views/ChatMessage";
import { useSessionStore } from "@/stores/session";
import { useThemeStore } from "@/stores/theme";

import "./App.css";

const MOBILE_BREAKPOINT = 1024;

const App = () => {
  const chatPanelRef = useRef(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);

  const curname = useSessionStore((state) => state.curname);
  const initializeTheme = useThemeStore((state) => state.initialize);
  const cleanupTheme = useThemeStore((state) => state.cleanup);

  const currentConversationTitle = curname || "DeepSeek 对话";

  useEffect(() => {
    initializeTheme();
    const updateViewportMode = () => {
      const mobile = window.innerWidth <= MOBILE_BREAKPOINT;
      setIsMobile(mobile);
      if (!mobile) {
        setIsSidebarOpen(false);
      }
    };

    updateViewportMode();
    window.addEventListener("resize", updateViewportMode, { passive: true });
    return () => {
      cleanupTheme();
      window.removeEventListener("resize", updateViewportMode);
    };
  }, [cleanupTheme, initializeTheme]);

  const handleHistorySelect = (conversation) => {
    chatPanelRef.current?.selecthistory?.(conversation);
    if (isMobile) {
      setIsSidebarOpen(false);
    }
  };

  const toggleSidebar = () => {
    if (!isMobile) return;
    setIsSidebarOpen((prev) => !prev);
  };

  const closeSidebar = () => {
    if (!isMobile) return;
    setIsSidebarOpen(false);
  };

  return (
    <div className={`app-shell ${isSidebarOpen ? "is-sidebar-open" : ""}`}>
      <header className="mobile-header">
        <button
          className="mobile-header__action"
          type="button"
          onClick={toggleSidebar}
          aria-label="切换会话列表"
        >
          {isSidebarOpen ? <CloseOutlined /> : <MenuOutlined />}
        </button>
        <div className="mobile-header__title" title={currentConversationTitle}>
          {currentConversationTitle}
        </div>
      </header>
      <div className="box">
        <div className={`sideleft ${isSidebarOpen ? "is-mobile-active" : ""}`}>
          <ConversationSidebar onSelectConversation={handleHistorySelect} />
        </div>
        <div className="sideright">
          <ChatMessage ref={chatPanelRef} />
        </div>
      </div>
      {isMobile && isSidebarOpen ? (
        <div className="mobile-overlay" onClick={closeSidebar} />
      ) : null}
    </div>
  );
};

export default App;
