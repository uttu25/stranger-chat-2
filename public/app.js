const setupView = document.getElementById("setupView");
const chatView = document.getElementById("chatView");
const locationBadge = document.getElementById("locationBadge");
const onlineBadge = document.getElementById("onlineBadge");
const targetCountrySelect = document.getElementById("targetCountry");
const startBtn = document.getElementById("startBtn");
const matchInfo = document.getElementById("matchInfo");
const messagesEl = document.getElementById("messages");
const typingIndicator = document.getElementById("typingIndicator");
const chatForm = document.getElementById("chatForm");
const messageInput = document.getElementById("messageInput");
const sendBtn = document.getElementById("sendBtn");
const nextBtn = document.getElementById("nextBtn");
const stopBtn = document.getElementById("stopBtn");

let ws = null;
let myGender = "male";
let lookingFor = "any";
let isConnectedToPartner = false;
let typingTimeout = null;

function connectWebSocket() {
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  ws = new WebSocket(`${protocol}//${location.host}/ws`);

  ws.addEventListener("message", (event) => {
    let data;
    try {
      data = JSON.parse(event.data);
    } catch {
      return;
    }

    switch (data.type) {
      case "online_count":
        onlineBadge.textContent = `${data.count} online`;
        break;

      case "location_detected":
        locationBadge.textContent = `Your Country: ${data.country}`;
        startBtn.disabled = false;
        startBtn.textContent = "Start Chatting";
        break;

      case "matched": {
        messagesEl.innerHTML = "";
        const genderLabel =
          data.partnerGender.charAt(0).toUpperCase() + data.partnerGender.slice(1);
        matchInfo.textContent = `Matched with: ${genderLabel} • ${data.partnerCountry}`;
        addMessage(
          `Connected with a ${genderLabel} from ${data.partnerCountry}. Say hi!`,
          "system"
        );
        setChatEnabled(true);
        break;
      }

      case "receive_message":
        typingIndicator.classList.add("hidden");
        addMessage(data.text, "stranger");
        break;

      case "partner_typing":
        typingIndicator.classList.toggle("hidden", !data.isTyping);
        break;

      case "partner_disconnected":
        setChatEnabled(false);
        typingIndicator.classList.add("hidden");
        matchInfo.textContent = "Stranger disconnected";
        addMessage(
          'Stranger has left the chat. Click "Next" to find someone new.',
          "system"
        );
        break;

      case "error_msg":
        alert(data.message);
        break;
    }
  });

  ws.addEventListener("close", () => {
    setChatEnabled(false);
    startBtn.disabled = true;
    startBtn.textContent = "Reconnecting...";
    setTimeout(connectWebSocket, 1500);
  });
}

function sendEvent(payload) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function bindToggleGroup(groupId, onChange) {
  const group = document.getElementById(groupId);
  group.addEventListener("click", (e) => {
    const btn = e.target.closest(".toggle-btn");
    if (!btn) return;
    group.querySelectorAll(".toggle-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    onChange(btn.dataset.value);
  });
}

bindToggleGroup("myGenderGroup", (val) => (myGender = val));
bindToggleGroup("lookingForGroup", (val) => (lookingFor = val));

function addMessage(text, type) {
  const div = document.createElement("div");
  div.className = `msg ${type}`;
  div.textContent = text; // Safe against XSS
  messagesEl.appendChild(div);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function setChatEnabled(enabled) {
  isConnectedToPartner = enabled;
  messageInput.disabled = !enabled;
  sendBtn.disabled = !enabled;
  if (enabled) messageInput.focus();
}

function startSearch() {
  messagesEl.innerHTML = "";
  typingIndicator.classList.add("hidden");
  setChatEnabled(false);

  setupView.classList.add("hidden");
  chatView.classList.remove("hidden");

  matchInfo.textContent = "Searching for a match...";
  addMessage("Looking for someone matching your filters...", "system");

  sendEvent({
    type: "find_match",
    gender: myGender,
    lookingFor,
    targetCountry: targetCountrySelect.value,
  });
}

startBtn.addEventListener("click", startSearch);

nextBtn.addEventListener("click", () => {
  sendEvent({ type: "leave_chat" });
  startSearch();
});

stopBtn.addEventListener("click", () => {
  sendEvent({ type: "leave_chat" });
  setChatEnabled(false);
  chatView.classList.add("hidden");
  setupView.classList.remove("hidden");
});

chatForm.addEventListener("submit", (e) => {
  e.preventDefault();
  if (!isConnectedToPartner) return;

  const text = messageInput.value.trim();
  if (!text) return;

  addMessage(text, "me");
  sendEvent({ type: "send_message", text });
  sendEvent({ type: "typing", isTyping: false });
  messageInput.value = "";
});

messageInput.addEventListener("input", () => {
  if (!isConnectedToPartner) return;
  sendEvent({ type: "typing", isTyping: true });
  clearTimeout(typingTimeout);
  typingTimeout = setTimeout(() => sendEvent({ type: "typing", isTyping: false }), 1200);
});

connectWebSocket();
