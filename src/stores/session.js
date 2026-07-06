import { create } from "zustand";
import { persist } from "zustand/middleware";

const DEFAULT_SESSION_NAME = "新对话";

const MODEL_OPTIONS = Object.freeze([
  {
    label: "DeepSeek Reasoner（推理增强）",
    value: "deepseek-reasoner",
  },
  {
    label: "DeepSeek Chat（快速对话）",
    value: "deepseek-chat",
  },
]);

const formatFileSize = (size) => {
  if (size < 1024) return `${size}B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)}KB`;
  return `${(size / (1024 * 1024)).toFixed(1)}MB`;
};

const describeAttachment = (attachment) => {
  if (!attachment) return "";
  const { name, size, type, body, note } = attachment;
  const header = [`文件名: ${name}`, `大小: ${formatFileSize(size)}`];
  if (type) {
    header.push(`类型: ${type}`);
  }

  const bodyText = body
    ? `内容预览:\n${(body || "").slice(0, 4000)}`
    : note || "未提供内容";

  return `${header.join(" | ")}\n${bodyText}`;
};

const generateConversationName = (sessionMap = {}) => {
  const base = DEFAULT_SESSION_NAME;
  if (!sessionMap[base]) {
    return base;
  }

  let index = 1;
  let candidate = `${base} ${index}`;
  while (sessionMap[candidate]) {
    index += 1;
    candidate = `${base} ${index}`;
  }
  return candidate;
};

export const useSessionStore = create(
  persist(
    (set, get) => ({
      session: { [DEFAULT_SESSION_NAME]: [] },
      curname: DEFAULT_SESSION_NAME,
      time: {},
      reason: { [DEFAULT_SESSION_NAME]: [] },
      showreason: { [DEFAULT_SESSION_NAME]: [] },
      visibility: { [DEFAULT_SESSION_NAME]: false },
      pendingConversation: DEFAULT_SESSION_NAME,
      model: MODEL_OPTIONS[0].value,
      modelOptions: MODEL_OPTIONS,

      ensureConversation: (name = get().curname, { makeVisibleIfNew = true } = {}) => {
        const state = get();
        const existed = Boolean(state.session[name]);
        let session = state.session;
        let reason = state.reason;
        let showreason = state.showreason;
        let visibility = state.visibility;
        let time = state.time;
        let pendingConversation = state.pendingConversation;
        let changed = false;

        if (!existed) {
          session = { ...session, [name]: [] };
          changed = true;
        }
        if (!reason[name]) {
          reason = { ...reason, [name]: [] };
          changed = true;
        }
        if (!showreason[name]) {
          showreason = { ...showreason, [name]: [] };
          changed = true;
        }
        if (time[name] === undefined) {
          time = { ...time, [name]: existed ? Date.now() : 0 };
          changed = true;
        }
        if (visibility[name] === undefined) {
          visibility = {
            ...visibility,
            [name]: existed ? (session[name]?.length ?? 0) > 0 : false,
          };
          changed = true;
        }
        if (!existed) {
          const visible = makeVisibleIfNew ? true : false;
          visibility = { ...visibility, [name]: visible };
          changed = true;
          if (!makeVisibleIfNew) {
            pendingConversation = name;
          }
        }

        if (changed) {
          set({ session, reason, showreason, visibility, time, pendingConversation });
        }
      },

      setModel: (value) => {
        const exists = MODEL_OPTIONS.some((option) => option.value === value);
        if (exists) {
          set({ model: value });
        }
      },

      toggleReasonVisibility: (index) => {
        const key = get().curname;
        get().ensureConversation(key);
        set((state) => {
          const current = [...(state.showreason[key] ?? [])];
          if (current[index] === undefined) {
            current[index] = true;
          }
          current[index] = !current[index];
          return { showreason: { ...state.showreason, [key]: current } };
        });
      },
      qiehuan: (index) => get().toggleReasonVisibility(index),

      sessionpush: (msg) => {
        const key = get().curname;
        get().ensureConversation(key);
        const normalized = {
          role: msg.role,
          content: msg.content ?? "",
          attachments: Array.isArray(msg.attachments) ? msg.attachments : [],
        };
        set((state) => {
          const messages = [...(state.session[key] ?? [])];
          messages.push(normalized);
          const pendingConversation =
            state.pendingConversation === key ? null : state.pendingConversation;
          return {
            session: { ...state.session, [key]: messages },
            time: { ...state.time, [key]: Date.now() },
            visibility: { ...state.visibility, [key]: true },
            pendingConversation,
          };
        });
      },

      reasonadd: (reasonmsg) => {
        const key = get().curname;
        get().ensureConversation(key);
        set((state) => {
          const list = [...(state.reason[key] ?? [])];
          const visibility = [...(state.showreason[key] ?? [])];
          list.push(reasonmsg);
          visibility.push(true);
          return {
            reason: { ...state.reason, [key]: list },
            showreason: { ...state.showreason, [key]: visibility },
          };
        });
      },

      getAllSessions: () => {
        const state = get();
        const names = Object.keys(state.session);
        return names.filter((name) => {
          const flag = state.visibility[name];
          if (flag === undefined) {
            return (state.session[name]?.length ?? 0) > 0;
          }
          return flag !== false;
        });
      },

      clear: () => {
        const name = generateConversationName({});
        set({
          session: { [name]: [] },
          curname: name,
          time: { [name]: 0 },
          reason: { [name]: [] },
          showreason: { [name]: [] },
          visibility: { [name]: false },
          pendingConversation: name,
        });
      },

      updateTitle: (newTitle) => {
        const trimmed = newTitle?.trim();
        if (!trimmed) return;
        get().ensureConversation();
        set((state) => {
          const current = state.curname;
          if (trimmed === current) {
            return {};
          }

          if (state.session[trimmed]) {
            return {
              curname: trimmed,
              visibility: { ...state.visibility, [trimmed]: true },
              pendingConversation:
                state.pendingConversation === trimmed ? null : state.pendingConversation,
            };
          }

          const session = { ...state.session };
          const reason = { ...state.reason };
          const showreason = { ...state.showreason };
          const time = { ...state.time };
          const visibility = { ...state.visibility };

          session[trimmed] = session[current] ?? [];
          reason[trimmed] = reason[current] ?? [];
          showreason[trimmed] = showreason[current] ?? [];
          if (time[current]) {
            time[trimmed] = time[current];
          }

          visibility[trimmed] = true;

          delete session[current];
          delete reason[current];
          delete showreason[current];
          delete time[current];
          delete visibility[current];

          return {
            session,
            reason,
            showreason,
            time,
            visibility,
            curname: trimmed,
            pendingConversation: null,
          };
        });
      },

      deletehistory: (name) => {
        set((state) => {
          if (!state.session[name]) {
            return {};
          }
          const session = { ...state.session };
          const time = { ...state.time };
          const reason = { ...state.reason };
          const showreason = { ...state.showreason };
          const visibility = { ...state.visibility };

          delete session[name];
          delete time[name];
          delete reason[name];
          delete showreason[name];
          delete visibility[name];

          let curname = state.curname;
          let pendingConversation =
            state.pendingConversation === name ? null : state.pendingConversation;

          if (name === state.curname) {
            const remaining = Object.keys(session);
            const fallback = remaining
              .map((key) => ({ key, updatedAt: time[key] ?? 0 }))
              .sort((a, b) => b.updatedAt - a.updatedAt)[0]?.key;

            if (fallback) {
              curname = fallback;
            } else {
              const fallbackName = generateConversationName(session);
              session[fallbackName] = [];
              reason[fallbackName] = [];
              showreason[fallbackName] = [];
              time[fallbackName] = 0;
              visibility[fallbackName] = false;
              pendingConversation = fallbackName;
              curname = fallbackName;
            }
          }

          return {
            session,
            time,
            reason,
            showreason,
            visibility,
            curname,
            pendingConversation,
          };
        });
      },

      selecthistory: (name) => {
        if (!name || name === get().curname) {
          return;
        }
        get().ensureConversation(name);
        set({ curname: name });
      },

      getcurmsgs: () => {
        get().ensureConversation();
        const state = get();
        const currentMessages = state.session[state.curname] ?? [];

        return currentMessages.map((item, idx) => ({
          ...item,
          attachments: Array.isArray(item.attachments) ? item.attachments : [],
          _key: `${item.role}-${idx}`,
        }));
      },

      newchat: () => {
        const state = get();
        if (
          state.pendingConversation &&
          state.session[state.pendingConversation] &&
          (state.session[state.pendingConversation]?.length ?? 0) === 0
        ) {
          const name = state.pendingConversation;
          get().ensureConversation(name, { makeVisibleIfNew: false });
          set({ curname: name });
          return { created: false, name };
        }

        const name = generateConversationName(state.session);
        set((prev) => ({
          session: { ...prev.session, [name]: [] },
          reason: { ...prev.reason, [name]: [] },
          showreason: { ...prev.showreason, [name]: [] },
          time: { ...prev.time, [name]: 0 },
          visibility: { ...prev.visibility, [name]: false },
          pendingConversation: name,
          curname: name,
        }));
        return { created: true, name };
      },

      adddelta: (delta) => {
        const key = get().curname;
        set((state) => {
          const messages = [...(state.session[key] ?? [])];
          if (!messages.length) {
            return {};
          }
          const last = messages[messages.length - 1] || { content: "" };
          messages[messages.length - 1] = {
            ...last,
            content: `${last.content ?? ""}${delta}`,
          };
          return {
            session: { ...state.session, [key]: messages },
          };
        });
      },

      add: (delta) => {
        const key = get().curname;
        get().ensureConversation(key);
        set((state) => {
          const reasoningList = [...(state.reason[key] ?? [])];
          if (!reasoningList.length) {
            return {};
          }
          reasoningList[reasoningList.length - 1] = `${
            reasoningList[reasoningList.length - 1] ?? ""
          }${delta}`;
          return {
            reason: { ...state.reason, [key]: reasoningList },
          };
        });
      },

      getMessagesForModel: () => {
        get().ensureConversation();
        const state = get();
        const key = state.curname;

        return (state.session[key] ?? []).map((item) => {
          const attachmentsText =
            item.attachments && item.attachments.length
              ? `\n\n附件:\n${item.attachments
                  .map((attachment) => describeAttachment(attachment))
                  .join("\n\n")}`
              : "";

          const content = `${item.content ?? ""}${attachmentsText}`.trim();

          return {
            role: item.role,
            content: content || "(空消息)",
          };
        });
      },

      removeMessageAt: (index) => {
        const key = get().curname;
        get().ensureConversation(key);
        set((state) => {
          const messages = [...(state.session[key] ?? [])];
          if (!messages.length || index < 0 || index >= messages.length) {
            return {};
          }
          messages.splice(index, 1);
          const reason = [...(state.reason[key] ?? [])];
          const showreason = [...(state.showreason[key] ?? [])];
          reason.splice(index, 1);
          showreason.splice(index, 1);

          const time = {
            ...state.time,
            [key]: messages.length ? state.time[key] ?? Date.now() : 0,
          };

          return {
            session: { ...state.session, [key]: messages },
            reason: { ...state.reason, [key]: reason },
            showreason: { ...state.showreason, [key]: showreason },
            time,
          };
        });
      },

      trimMessagesFrom: (startIndex) => {
        const key = get().curname;
        get().ensureConversation(key);
        set((state) => {
          const messages = [...(state.session[key] ?? [])];
          if (!messages || startIndex < 0 || startIndex >= messages.length) {
            return {};
          }
          return {
            session: { ...state.session, [key]: messages.slice(0, startIndex) },
            reason: {
              ...state.reason,
              [key]: (state.reason[key] ?? []).slice(0, startIndex),
            },
            showreason: {
              ...state.showreason,
              [key]: (state.showreason[key] ?? []).slice(0, startIndex),
            },
          };
        });
      },
    }),
    {
      name: "session-store",
      partialize: (state) => ({
        session: state.session,
        curname: state.curname,
        time: state.time,
        reason: state.reason,
        showreason: state.showreason,
        visibility: state.visibility,
        pendingConversation: state.pendingConversation,
        model: state.model,
      }),
    },
  ),
);

export { DEFAULT_SESSION_NAME };
