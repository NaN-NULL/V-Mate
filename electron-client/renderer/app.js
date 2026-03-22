const SAMPLE_RATE = 24000;
const MIN_BUFFER_SECONDS = 0.35;
const MIN_BUFFER_SAMPLES = Math.floor(SAMPLE_RATE * MIN_BUFFER_SECONDS);
const MODEL_OPTIONS = ["qwen3.5-35b-a3b@iq4_nl", "qwen3.5-27b@q4_k_m"];
const AVATAR_GRADIENTS = [
  "linear-gradient(135deg, #5ec7b0, #2f8f7a)",
  "linear-gradient(135deg, #8f7dff, #5964ff)",
  "linear-gradient(135deg, #ffb35c, #ff7c4d)",
  "linear-gradient(135deg, #5cc6ff, #4f8dff)",
  "linear-gradient(135deg, #ff8db3, #ff6d8f)",
  "linear-gradient(135deg, #d7a5ff, #8e74ff)"
];

const state = {
  defaults: { endpoint: "" },
  globalSettings: { endpoint: "" },
  chats: [],
  activeChatId: null,
  searchQuery: "",
  pendingTypingNode: null,
  audioContext: null,
  pcmNode: null,
  playbackSocket: null,
  playbackQueue: [],
  totalQueuedSamples: 0,
  isAudioBuffering: true,
  playbackToken: 0,
  activeSettingsTab: "profile",
  activeGlobalSettingsTab: "connection"
};

const refs = {};

function cacheElements() {
  refs.chatSearch = document.getElementById("chatSearch");
  refs.newChatButton = document.getElementById("newChatButton");
  refs.chatList = document.getElementById("chatList");
  refs.currentChatAvatar = document.getElementById("currentChatAvatar");
  refs.currentChatTitle = document.getElementById("currentChatTitle");
  refs.currentChatMeta = document.getElementById("currentChatMeta");
  refs.currentChatBadge = document.getElementById("currentChatBadge");
  refs.summaryTitle = document.getElementById("summaryTitle");
  refs.summaryCopy = document.getElementById("summaryCopy");
  refs.summaryModel = document.getElementById("summaryModel");
  refs.sessionStatus = document.getElementById("sessionStatus");
  refs.statusBadge = document.getElementById("statusBadge");
  refs.messageList = document.getElementById("messageList");
  refs.userInput = document.getElementById("userInput");
  refs.composer = document.getElementById("composer");
  refs.sendButton = document.getElementById("sendButton");
  refs.messageTemplate = document.getElementById("messageTemplate");
  refs.chatItemTemplate = document.getElementById("chatItemTemplate");

  refs.chatSettingsButton = document.getElementById("chatSettingsButton");
  refs.settingsModal = document.getElementById("settingsModal");
  refs.settingsBackdrop = document.getElementById("settingsBackdrop");
  refs.closeSettings = document.getElementById("closeSettings");
  refs.settingsTabs = Array.from(document.querySelectorAll(".settings-tab[data-tab]"));
  refs.settingsPanes = Array.from(document.querySelectorAll(".settings-pane[data-pane]"));

  refs.globalSettingsButton = document.getElementById("globalSettingsButton");
  refs.globalSettingsModal = document.getElementById("globalSettingsModal");
  refs.globalSettingsBackdrop = document.getElementById("globalSettingsBackdrop");
  refs.closeGlobalSettings = document.getElementById("closeGlobalSettings");
  refs.globalSettingsTabs = Array.from(document.querySelectorAll(".global-settings-tab"));
  refs.globalSettingsPanes = Array.from(document.querySelectorAll(".global-settings-pane"));

  refs.chatTitleInput = document.getElementById("chatTitleInput");
  refs.avatarUploadPreview = document.getElementById("avatarUploadPreview");
  refs.avatarFileInput = document.getElementById("avatarFileInput");
  refs.avatarUploadButton = document.getElementById("avatarUploadButton");
  refs.avatarClearButton = document.getElementById("avatarClearButton");
  refs.endpoint = document.getElementById("endpoint");
  refs.model = document.getElementById("model");
  refs.systemPrompt = document.getElementById("systemPrompt");
  refs.maxTokens = document.getElementById("maxTokens");
  refs.contextLength = document.getElementById("contextLength");
  refs.store = document.getElementById("store");
  refs.resetSession = document.getElementById("resetSession");
  refs.deleteChatButton = document.getElementById("deleteChatButton");
}

function generateId() {
  return `chat_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeModel(model) {
  return MODEL_OPTIONS.includes(model) ? model : MODEL_OPTIONS[0];
}

function inferAvatarLabel(title, fallback = "V") {
  const trimmed = String(title || "").trim();
  return trimmed ? trimmed.charAt(0).toUpperCase() : fallback;
}

function getAvatarGradient(seedText) {
  const text = String(seedText || "V");
  let hash = 0;
  for (const char of text) {
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  }
  return AVATAR_GRADIENTS[hash % AVATAR_GRADIENTS.length];
}

function applyAvatarStyle(element, avatarValue, avatarImage = "") {
  element.classList.toggle("has-image", Boolean(avatarImage));
  element.replaceChildren();

  if (avatarImage) {
    const image = document.createElement("img");
    image.className = "avatar-media";
    image.src = avatarImage;
    image.alt = "角色头像";
    element.appendChild(image);
    element.style.background = "#111";
    return;
  }

  element.textContent = avatarValue || "V";
  element.style.background = getAvatarGradient(avatarValue);
}

function applyChatAvatar(element, chat) {
  applyAvatarStyle(element, chat?.avatar || inferAvatarLabel(chat?.title), chat?.avatarImage || "");
}

function createChat(overrides = {}) {
  const title = overrides.title || `新角色 ${state.chats.length + 1}`;
  return {
    id: overrides.id || generateId(),
    title,
    avatar: overrides.avatar || inferAvatarLabel(title),
    avatarImage: overrides.avatarImage || "",
    model: normalizeModel(overrides.model),
    systemPrompt: overrides.systemPrompt || "",
    maxTokens: overrides.maxTokens || "",
    contextLength: overrides.contextLength || "",
    store: overrides.store !== false,
    previousResponseId: overrides.previousResponseId || null,
    messages: Array.isArray(overrides.messages) ? overrides.messages : [],
    updatedAt: overrides.updatedAt || Date.now()
  };
}

function getChatById(chatId) {
  return state.chats.find((chat) => chat.id === chatId) || null;
}

function getActiveChat() {
  return getChatById(state.activeChatId);
}

function saveState() {
  localStorage.setItem("vmate_global_settings", JSON.stringify(state.globalSettings));
  localStorage.setItem("vmate_chats", JSON.stringify(state.chats));
  localStorage.setItem("vmate_active_chat_id", JSON.stringify(state.activeChatId));
}

function loadState(defaults) {
  state.defaults = defaults || { endpoint: "" };

  const storedGlobal = safeJsonParse("vmate_global_settings", {});
  state.globalSettings.endpoint = storedGlobal.endpoint || defaults.endpoint || "";

  const storedChats = safeJsonParse("vmate_chats", []);
  state.chats = Array.isArray(storedChats) && storedChats.length > 0
    ? storedChats.map((chat) => createChat(chat))
    : [
        createChat({
          title: "V-Mate",
          avatar: "V",
          model: MODEL_OPTIONS[0],
          systemPrompt: "你是一个友好、清晰、自然的聊天伙伴。"
        })
      ];

  const storedActiveChatId = safeJsonParse("vmate_active_chat_id", null);
  state.activeChatId = state.chats.some((chat) => chat.id === storedActiveChatId)
    ? storedActiveChatId
    : state.chats[0].id;
}

function safeJsonParse(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function updateStatus(mode, text) {
  refs.statusBadge.className = `status-badge ${mode}`;
  refs.statusBadge.textContent = text;
}

function autoGrow(textarea) {
  textarea.style.height = "auto";
  textarea.style.height = `${Math.min(textarea.scrollHeight, 280)}px`;
}

function formatTimestamp(timestamp) {
  if (!timestamp) {
    return "";
  }

  const date = new Date(timestamp);
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();

  if (sameDay) {
    return date.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
  }

  const diff = Math.floor((now - date) / 86400000);
  if (diff > 0 && diff < 7) {
    return ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"][date.getDay()];
  }

  return `${date.getMonth() + 1}/${date.getDate()}`;
}

function getChatPreview(chat) {
  const lastMessage = chat.messages[chat.messages.length - 1];
  if (lastMessage?.content) {
    return lastMessage.role === "assistant"
      ? `${chat.title}: ${lastMessage.content.replace(/\s+/g, " ")}`
      : `我: ${lastMessage.content.replace(/\s+/g, " ")}`;
  }
  if (chat.systemPrompt.trim()) {
    return "已配置系统提示词";
  }
  return "点击开始聊天";
}

function renderChatList() {
  refs.chatList.innerHTML = "";
  const keyword = state.searchQuery.trim().toLowerCase();
  const filteredChats = state.chats
    .slice()
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .filter((chat) => {
      if (!keyword) {
        return true;
      }
      return [chat.title, getChatPreview(chat), chat.model]
        .join(" ")
        .toLowerCase()
        .includes(keyword);
    });

  if (filteredChats.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-list";
    empty.textContent = "没有找到匹配的聊天。试试新的角色名称，或者点击右上角加号创建一个新角色。";
    refs.chatList.appendChild(empty);
    return;
  }

  filteredChats.forEach((chat) => {
    const fragment = refs.chatItemTemplate.content.cloneNode(true);
    const button = fragment.querySelector(".chat-item");
    const avatar = fragment.querySelector(".chat-item-avatar");
    const title = fragment.querySelector(".chat-item-title");
    const time = fragment.querySelector(".chat-item-time");
    const preview = fragment.querySelector(".chat-item-preview");

    button.dataset.chatId = chat.id;
    button.classList.toggle("is-active", chat.id === state.activeChatId);
    applyChatAvatar(avatar, chat);
    title.textContent = chat.title;
    time.textContent = formatTimestamp(chat.updatedAt);
    preview.textContent = getChatPreview(chat);

    refs.chatList.appendChild(fragment);
  });
}

function createMessageNode(message, chat) {
  const fragment = refs.messageTemplate.content.cloneNode(true);
  const node = fragment.querySelector(".message");
  const avatar = fragment.querySelector(".message-avatar");
  const meta = fragment.querySelector(".message-meta");
  const bubble = fragment.querySelector(".message-bubble");

  node.classList.add(message.role);
  if (message.extraClass) {
    node.classList.add(message.extraClass);
  }

  if (message.role === "user") {
    avatar.textContent = "我";
    avatar.style.background = "linear-gradient(135deg, #4a4a4a, #666)";
    meta.textContent = "You";
  } else {
    applyChatAvatar(avatar, chat);
    meta.textContent = chat.title;
  }

  bubble.textContent = message.content;
  refs.messageList.appendChild(fragment);
  return refs.messageList.lastElementChild;
}

function renderMessages() {
  const chat = getActiveChat();
  refs.messageList.innerHTML = "";

  if (!chat) {
    return;
  }

  if (chat.messages.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "这个聊天还没有消息。你可以给它设置一个独立提示词，然后开始对话。";
    refs.messageList.appendChild(empty);
    return;
  }

  chat.messages.forEach((message) => {
    createMessageNode(message, chat);
  });
  refs.messageList.scrollTop = refs.messageList.scrollHeight;
}

function getKeySettingsSummary(chat) {
  const items = [
    `模型：${chat.model || "未设置"}`,
    `会话记忆：${chat.store ? "开启" : "关闭"}`,
    `上下文状态：${chat.previousResponseId ? "连续会话" : "新会话"}`
  ];

  if (chat.maxTokens) {
    items.push(`最大输出：${chat.maxTokens}`);
  }
  if (chat.contextLength) {
    items.push(`上下文长度：${chat.contextLength}`);
  }

  return items;
}

function refreshHeader() {
  const chat = getActiveChat();
  if (!chat) {
    return;
  }

  const keySettings = getKeySettingsSummary(chat);

  applyChatAvatar(refs.currentChatAvatar, chat);
  refs.currentChatTitle.textContent = chat.title;
  refs.currentChatMeta.textContent = keySettings.join(" · ");
  refs.currentChatBadge.textContent = chat.messages.length > 0 ? `${chat.messages.length} 条消息` : "未发送消息";
  refs.summaryTitle.textContent = `${chat.title} 的关键设置`;
  refs.summaryCopy.textContent = keySettings.join("，");
  refs.summaryModel.textContent = chat.model || MODEL_OPTIONS[0];
  refs.sessionStatus.textContent = chat.previousResponseId ? "连续会话" : "新会话";
}

function syncSettingsForm() {
  const chat = getActiveChat();
  if (!chat) {
    return;
  }

  refs.chatTitleInput.value = chat.title;
  refs.model.value = normalizeModel(chat.model);
  refs.systemPrompt.value = chat.systemPrompt;
  refs.maxTokens.value = chat.maxTokens;
  refs.contextLength.value = chat.contextLength;
  refs.store.checked = chat.store;
  refs.endpoint.value = state.globalSettings.endpoint;
  applyChatAvatar(refs.avatarUploadPreview, chat);
}

function renderAll() {
  renderChatList();
  refreshHeader();
  renderMessages();
  syncSettingsForm();
}

function setActiveChat(chatId) {
  if (!state.chats.some((chat) => chat.id === chatId)) {
    return;
  }
  state.activeChatId = chatId;
  saveState();
  renderAll();
}

function createNewChat() {
  const chat = createChat();
  state.chats.unshift(chat);
  state.activeChatId = chat.id;
  saveState();
  renderAll();
  openSessionSettings("profile");
}

function appendMessageToChat(chatId, message) {
  const chat = getChatById(chatId);
  if (!chat) {
    return;
  }
  chat.messages.push({
    role: message.role,
    content: message.content,
    timestamp: message.timestamp || Date.now()
  });
  chat.updatedAt = Date.now();
  saveState();
}

function appendMessageToActiveChat(message) {
  appendMessageToChat(state.activeChatId, message);
}

function updateModalBodyState() {
  const hasOpenModal = !refs.settingsModal.hidden || !refs.globalSettingsModal.hidden;
  document.body.style.overflow = hasOpenModal ? "hidden" : "";
}

function openSessionSettings(tabName = state.activeSettingsTab) {
  setActiveSettingsTab(tabName);
  refs.settingsModal.hidden = false;
  updateModalBodyState();
}

function closeSessionSettings() {
  refs.settingsModal.hidden = true;
  updateModalBodyState();
}

function setActiveSettingsTab(tabName) {
  state.activeSettingsTab = tabName;
  refs.settingsTabs.forEach((tab) => {
    tab.classList.toggle("is-active", tab.dataset.tab === tabName);
  });
  refs.settingsPanes.forEach((pane) => {
    pane.classList.toggle("is-active", pane.dataset.pane === tabName);
  });
}

function openGlobalSettings(tabName = state.activeGlobalSettingsTab) {
  setActiveGlobalSettingsTab(tabName);
  refs.globalSettingsModal.hidden = false;
  updateModalBodyState();
}

function closeGlobalSettings() {
  refs.globalSettingsModal.hidden = true;
  updateModalBodyState();
}

function setActiveGlobalSettingsTab(tabName) {
  state.activeGlobalSettingsTab = tabName;
  refs.globalSettingsTabs.forEach((tab) => {
    tab.classList.toggle("is-active", tab.dataset.globalTab === tabName);
  });
  refs.globalSettingsPanes.forEach((pane) => {
    pane.classList.toggle("is-active", pane.dataset.globalPane === tabName);
  });
}

function updateActiveChat(patch) {
  const chat = getActiveChat();
  if (!chat) {
    return;
  }
  Object.assign(chat, patch, { updatedAt: Date.now() });
  saveState();
  renderAll();
}

function persistFromForm(field) {
  const chat = getActiveChat();
  if (!chat) {
    return;
  }

  switch (field) {
    case "title": {
      const title = refs.chatTitleInput.value.trim() || "未命名角色";
      updateActiveChat({ title, avatar: chat.avatarImage ? chat.avatar : inferAvatarLabel(title, chat.avatar || "V") });
      break;
    }
    case "model":
      updateActiveChat({ model: normalizeModel(refs.model.value) });
      break;
    case "systemPrompt":
      updateActiveChat({ systemPrompt: refs.systemPrompt.value });
      break;
    case "maxTokens":
      updateActiveChat({ maxTokens: refs.maxTokens.value.trim() });
      break;
    case "contextLength":
      updateActiveChat({ contextLength: refs.contextLength.value.trim() });
      break;
    case "store":
      updateActiveChat({ store: refs.store.checked });
      break;
    case "endpoint":
      state.globalSettings.endpoint = refs.endpoint.value.trim();
      saveState();
      break;
    default:
      break;
  }
}

function readAvatarFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(new Error("头像读取失败"));
    reader.readAsDataURL(file);
  });
}

async function handleAvatarSelected(event) {
  const file = event.target.files?.[0];
  if (!file) {
    return;
  }

  try {
    const avatarImage = await readAvatarFile(file);
    updateActiveChat({ avatarImage });
  } catch (error) {
    appendMessageToActiveChat({ role: "assistant", content: `头像上传失败：${error.message}` });
    renderAll();
    updateStatus("error", "Avatar Error");
  } finally {
    refs.avatarFileInput.value = "";
  }
}

function clearAvatar() {
  const chat = getActiveChat();
  if (!chat) {
    return;
  }
  updateActiveChat({ avatarImage: "", avatar: inferAvatarLabel(chat.title, chat.avatar || "V") });
}

function buildPayload(chat) {
  if (!chat) {
    throw new Error("请先创建一个聊天。");
  }

  const payload = {
    model: normalizeModel(chat.model.trim()),
    input: refs.userInput.value.trim(),
    store: chat.store
  };

  if (!state.globalSettings.endpoint) {
    throw new Error("请先在公共配置中填写聊天接口地址。");
  }
  if (!payload.model) {
    throw new Error("请先为当前聊天选择模型。");
  }
  if (!payload.input) {
    throw new Error("请输入要发送的消息。");
  }
  if (chat.systemPrompt.trim() && (!payload.store || !chat.previousResponseId)) {
    payload.system_prompt = chat.systemPrompt.trim();
  }
  if (chat.maxTokens.trim()) {
    payload.max_output_tokens = Number(chat.maxTokens.trim());
  }
  if (chat.contextLength.trim()) {
    payload.context_length = Number(chat.contextLength.trim());
  }
  if (payload.store && chat.previousResponseId) {
    payload.previous_response_id = chat.previousResponseId;
  }

  return payload;
}

function parseLocalizedContent(rawContent) {
  if (typeof rawContent !== "string") {
    return null;
  }

  try {
    const parsed = JSON.parse(rawContent);
    const chinese = typeof parsed?.chinese === "string" ? parsed.chinese.trim() : "";
    const japanese = typeof parsed?.japanese === "string" ? parsed.japanese.trim() : "";
    if (!chinese && !japanese) {
      return null;
    }
    return { chinese: chinese || null, japanese: japanese || null };
  } catch {
    return null;
  }
}

function extractAssistantContent(responseData) {
  const rawContent = responseData?.response?.output?.[0]?.content;
  const localized = parseLocalizedContent(rawContent);

  if (localized) {
    return {
      displayText: localized.chinese || localized.japanese || rawContent,
      ttsText: localized.japanese || null
    };
  }

  if (typeof rawContent === "string" && rawContent.trim()) {
    return { displayText: rawContent, ttsText: null };
  }

  const fallbackText = responseData?.response?.output_text || responseData?.response?.text;
  if (typeof fallbackText === "string" && fallbackText.trim()) {
    return { displayText: fallbackText, ttsText: null };
  }

  return {
    displayText: JSON.stringify(responseData?.response, null, 2),
    ttsText: null
  };
}

function extractResponseId(responseData) {
  const upstream = responseData?.response;
  return upstream?.response_id || upstream?.id || upstream?.data?.response_id || null;
}

function buildTtsEndpoint(chatEndpoint) {
  const url = new URL(chatEndpoint);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = "/tts";
  url.search = "";
  url.hash = "";
  return url.toString();
}

async function ensureAudioReady() {
  if (!state.audioContext) {
    state.audioContext = new AudioContext({ sampleRate: SAMPLE_RATE });
    const workletUrl = new URL("./pcm-processor.js", window.location.href);
    await state.audioContext.audioWorklet.addModule(workletUrl.href);
    state.pcmNode = new AudioWorkletNode(state.audioContext, "pcm-processor");
    state.pcmNode.port.postMessage({ type: "init", sampleRate: SAMPLE_RATE });
    state.pcmNode.connect(state.audioContext.destination);
  }

  if (state.audioContext.state === "suspended") {
    await state.audioContext.resume();
  }
}

function clearPlaybackQueue() {
  state.playbackQueue = [];
  state.totalQueuedSamples = 0;
  state.isAudioBuffering = true;
}

function flushQueueToWorklet(forceAll = false) {
  if (!state.pcmNode) {
    return;
  }

  while (state.playbackQueue.length > 0) {
    const chunk = state.playbackQueue.shift();
    state.totalQueuedSamples -= chunk.length;
    state.pcmNode.port.postMessage({ type: "chunk", data: chunk });

    if (!forceAll && state.totalQueuedSamples > SAMPLE_RATE * 0.2) {
      break;
    }
  }
}

function stopCurrentPlayback({ closeSocket = true } = {}) {
  state.playbackToken += 1;

  if (closeSocket && state.playbackSocket) {
    try {
      state.playbackSocket.close();
    } catch {
      // ignore close errors
    }
  }

  state.playbackSocket = null;
  clearPlaybackQueue();

  if (state.pcmNode) {
    state.pcmNode.port.postMessage({ type: "stop" });
  }
}

async function streamTts(text, chatEndpoint, playbackToken) {
  await ensureAudioReady();
  clearPlaybackQueue();

  const ttsEndpoint = buildTtsEndpoint(chatEndpoint);
  const socket = new WebSocket(ttsEndpoint);
  state.playbackSocket = socket;
  socket.binaryType = "arraybuffer";

  return new Promise((resolve, reject) => {
    let settled = false;

    const finish = (callback) => {
      if (settled) {
        return;
      }
      settled = true;
      callback();
    };

    socket.onopen = () => {
      if (playbackToken !== state.playbackToken) {
        finish(resolve);
        socket.close();
        return;
      }
      updateStatus("loading", "Speaking");
      socket.send(JSON.stringify({ text }));
    };

    socket.onmessage = (event) => {
      if (playbackToken !== state.playbackToken) {
        return;
      }

      if (typeof event.data === "string") {
        if (event.data === "END") {
          flushQueueToWorklet(true);
          finish(resolve);
          return;
        }

        if (event.data.startsWith("ERROR:")) {
          finish(() => reject(new Error(event.data.slice(6) || "TTS service error")));
        }
        return;
      }

      const chunk = new Int16Array(event.data);
      if (chunk.length === 0) {
        return;
      }

      state.playbackQueue.push(chunk);
      state.totalQueuedSamples += chunk.length;

      if (state.isAudioBuffering && state.totalQueuedSamples >= MIN_BUFFER_SAMPLES) {
        state.isAudioBuffering = false;
      }

      if (!state.isAudioBuffering) {
        flushQueueToWorklet(false);
      }
    };

    socket.onerror = () => {
      finish(() => reject(new Error(`无法连接到 TTS WebSocket 服务：${ttsEndpoint}`)));
    };

    socket.onclose = () => {
      if (playbackToken !== state.playbackToken) {
        finish(resolve);
        return;
      }

      state.playbackSocket = null;
      if (!settled) {
        flushQueueToWorklet(true);
        finish(resolve);
      }
    };
  });
}

async function playAssistantSpeech(text, chatEndpoint, sourceChatId) {
  if (!text) {
    return;
  }

  stopCurrentPlayback();
  const playbackToken = state.playbackToken;

  try {
    await streamTts(text, chatEndpoint, playbackToken);
    if (playbackToken === state.playbackToken) {
      updateStatus("success", "Synced");
    }
  } catch (error) {
    if (playbackToken === state.playbackToken) {
      updateStatus("error", "TTS Error");
      appendMessageToChat(sourceChatId, { role: "assistant", content: `语音播放失败：${error.message}` });
      renderAll();
    }
  } finally {
    if (playbackToken === state.playbackToken) {
      state.playbackSocket = null;
      clearPlaybackQueue();
    }
  }
}

function showTyping() {
  hideTyping();
  const chat = getActiveChat();
  if (!chat) {
    return;
  }
  state.pendingTypingNode = createMessageNode({ role: "assistant", content: "正在等待模型返回结果...", extraClass: "typing" }, chat);
  state.pendingTypingNode.classList.add("typing");
  refs.messageList.scrollTop = refs.messageList.scrollHeight;
}

function hideTyping() {
  if (state.pendingTypingNode) {
    state.pendingTypingNode.remove();
    state.pendingTypingNode = null;
  }
}

async function submitMessage(event) {
  event.preventDefault();

  const sourceChat = getActiveChat();
  if (!sourceChat) {
    return;
  }

  try {
    const payload = buildPayload(sourceChat);
    const sourceChatId = sourceChat.id;

    appendMessageToChat(sourceChatId, { role: "user", content: payload.input });
    refs.userInput.value = "";
    autoGrow(refs.userInput);
    renderAll();
    updateStatus("loading", "Loading");
    refs.sendButton.disabled = true;
    showTyping();

    await ensureAudioReady();
    const responseData = await window.vmate.sendChat(state.globalSettings.endpoint, payload);
    hideTyping();

    const assistantContent = extractAssistantContent(responseData);
    appendMessageToChat(sourceChatId, { role: "assistant", content: assistantContent.displayText });

    const targetChat = getChatById(sourceChatId);
    if (targetChat) {
      targetChat.previousResponseId = payload.store ? extractResponseId(responseData) : null;
      targetChat.updatedAt = Date.now();
      saveState();
    }

    renderAll();
    updateStatus("success", "Synced");

    if (assistantContent.ttsText) {
      void playAssistantSpeech(assistantContent.ttsText, state.globalSettings.endpoint, sourceChatId);
    }
  } catch (error) {
    hideTyping();
    appendMessageToChat(sourceChat.id, { role: "assistant", content: `请求失败：${error.message}` });
    renderAll();
    updateStatus("error", "Error");
  } finally {
    refs.sendButton.disabled = false;
  }
}

function resetSession() {
  const chat = getActiveChat();
  if (!chat) {
    return;
  }
  chat.previousResponseId = null;
  stopCurrentPlayback();
  chat.updatedAt = Date.now();
  appendMessageToChat(chat.id, { role: "assistant", content: "当前聊天的会话已重置。下一条消息会作为新的对话开始。" });
  saveState();
  renderAll();
  updateStatus("idle", "Idle");
}

function deleteActiveChat() {
  const chat = getActiveChat();
  if (!chat) {
    return;
  }

  const confirmed = window.confirm(`确认删除聊天“${chat.title}”吗？此操作不可撤销。`);
  if (!confirmed) {
    return;
  }

  stopCurrentPlayback();
  const currentIndex = state.chats.findIndex((item) => item.id === chat.id);
  state.chats = state.chats.filter((item) => item.id !== chat.id);

  if (state.chats.length === 0) {
    const replacement = createChat();
    state.chats = [replacement];
    state.activeChatId = replacement.id;
  } else {
    const nextChat = state.chats[Math.max(0, currentIndex - 1)] || state.chats[0];
    state.activeChatId = nextChat.id;
  }

  saveState();
  renderAll();
  closeSessionSettings();
  updateStatus("idle", "Idle");
}

function handleMessageWheel(event) {
  if (event.target.closest("textarea, input, select")) {
    return;
  }

  if (refs.messageList.scrollHeight <= refs.messageList.clientHeight) {
    return;
  }

  event.preventDefault();
  refs.messageList.scrollTop += event.deltaY;
}

function bindEvents() {
  refs.chatSearch.addEventListener("input", () => {
    state.searchQuery = refs.chatSearch.value;
    renderChatList();
  });

  refs.newChatButton.addEventListener("click", createNewChat);
  refs.chatList.addEventListener("click", (event) => {
    const item = event.target.closest(".chat-item");
    if (!item) {
      return;
    }
    setActiveChat(item.dataset.chatId);
  });

  refs.chatSettingsButton.addEventListener("click", () => openSessionSettings(state.activeSettingsTab));
  refs.closeSettings.addEventListener("click", closeSessionSettings);
  refs.settingsBackdrop.addEventListener("click", closeSessionSettings);
  refs.settingsTabs.forEach((tab) => {
    tab.addEventListener("click", () => setActiveSettingsTab(tab.dataset.tab));
  });

  refs.globalSettingsButton.addEventListener("click", () => openGlobalSettings(state.activeGlobalSettingsTab));
  refs.closeGlobalSettings.addEventListener("click", closeGlobalSettings);
  refs.globalSettingsBackdrop.addEventListener("click", closeGlobalSettings);
  refs.globalSettingsTabs.forEach((tab) => {
    tab.addEventListener("click", () => setActiveGlobalSettingsTab(tab.dataset.globalTab));
  });

  refs.chatTitleInput.addEventListener("input", () => persistFromForm("title"));
  refs.model.addEventListener("change", () => persistFromForm("model"));
  refs.systemPrompt.addEventListener("change", () => persistFromForm("systemPrompt"));
  refs.maxTokens.addEventListener("change", () => persistFromForm("maxTokens"));
  refs.contextLength.addEventListener("change", () => persistFromForm("contextLength"));
  refs.store.addEventListener("change", () => persistFromForm("store"));
  refs.endpoint.addEventListener("change", () => persistFromForm("endpoint"));
  refs.avatarUploadButton.addEventListener("click", () => refs.avatarFileInput.click());
  refs.avatarFileInput.addEventListener("change", handleAvatarSelected);
  refs.avatarClearButton.addEventListener("click", clearAvatar);
  refs.resetSession.addEventListener("click", resetSession);
  refs.deleteChatButton.addEventListener("click", deleteActiveChat);

  refs.composer.addEventListener("submit", submitMessage);
  refs.userInput.addEventListener("input", () => autoGrow(refs.userInput));
  refs.userInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && event.ctrlKey) {
      event.preventDefault();
      refs.composer.requestSubmit();
    }
  });
  refs.messageList.addEventListener("wheel", handleMessageWheel, { passive: false });

  window.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") {
      return;
    }
    if (!refs.settingsModal.hidden) {
      closeSessionSettings();
    }
    if (!refs.globalSettingsModal.hidden) {
      closeGlobalSettings();
    }
  });
}

async function init() {
  cacheElements();
  const defaults = await window.vmate.getDefaults();
  loadState(defaults);
  updateStatus("idle", "Idle");
  setActiveSettingsTab(state.activeSettingsTab);
  setActiveGlobalSettingsTab(state.activeGlobalSettingsTab);
  bindEvents();
  renderAll();
  autoGrow(refs.userInput);
}

window.addEventListener("DOMContentLoaded", init);
