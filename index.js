// WebSocket hub client.
// Browsers connect only to the relay.
// No browser-to-browser libp2p dialing.
// UI does not show peer/client IDs anywhere.
// Supports text messages and short voice notes.
// Voice notes are also saved to backend DB.

if (!sessionStorage.getItem('authToken')) {
  window.location.href = '/index.html';
  throw new Error('Unauthorized');
}

// In production the API and relay are served from the same origin as this page.
// In dev the API goes through the Vite proxy and the relay runs on port 8080.
const SAME_ORIGIN_WS = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
const RELAY_WS = import.meta.env.VITE_RELAY_WS_URL || (import.meta.env.DEV ? 'ws://localhost:8080' : SAME_ORIGIN_WS);
const MESSAGES_API = import.meta.env.VITE_API_URL || '';

console.log('[Gost config]', {
  RELAY_WS,
  MESSAGES_API
});

function authHeader() {
  return { Authorization: `Bearer ${sessionStorage.getItem('authToken')}` };
}

// The sign-in token lasts one hour.
function signInAgain() {
  sessionStorage.clear();
  window.location.href = '/index.html';
}

const MAX_VOICE_MS = 30_000;
const MAX_VOICE_BYTES = 1_200_000;

const $ = id => document.getElementById(id);

const $topic = () => $('topic-input');
const $msgInput = () => $('message-input');
const $sendBtn = () => $('send-button');
const $voiceBtn = () => $('voice-button');
const $output = () => $('output');

let statusLabel = '';
let memberCount = 0;

// True while the reader is at the newest message. Scrolling up turns it off.
let pinned = true;

function scrollToNewest() {
  $('stream').scrollTop = $('stream').scrollHeight;
}

$('stream').addEventListener('scroll', event => {
  const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
  pinned = scrollHeight - scrollTop - clientHeight < 80;
});

// Keeps the newest message in view when a phone keyboard opens.
new ResizeObserver(() => { if (pinned) scrollToNewest(); }).observe($('stream'));

function append(element) {
  if (element.classList.contains('mine')) pinned = true;
  $output().appendChild(element);
  if (pinned) scrollToNewest();
}

// A line about the chat itself. type: info, warn or error.
function log(text, type = 'info') {
  const line = document.createElement('p');
  line.className = `note ${type}`;
  line.textContent = text;
  append(line);
}

function renderBubble(content, isMe, sentAt) {
  const bubble = document.createElement('div');
  bubble.className = isMe ? 'msg mine' : 'msg';

  const date = new Date(sentAt || Date.now());
  const time = document.createElement('time');
  time.dateTime = date.toISOString();
  time.textContent = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  bubble.append(content, time);
  append(bubble);
}

function renderMessage(text, isMe, sentAt) {
  renderBubble(document.createTextNode(text), isMe, sentAt);
}

function renderStatus() {
  const people = memberCount === 1 ? 'Only you here' : `${memberCount} people here`;
  $('status-text').textContent = statusLabel || people;
}

// Connected shows how many people are here, anything else shows the label.
function setStatus(state, label = '') {
  statusLabel = label;
  $('status-dot').className = `dot ${state}`;
  renderStatus();
}

function makeClientId() {
  return crypto.randomUUID
    ? crypto.randomUUID()
    : `client-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function makeMessageId() {
  return crypto.randomUUID
    ? crypto.randomUUID()
    : `msg-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function setInputEnabled(enabled) {
  $msgInput().disabled = !enabled;
  $sendBtn().disabled = !enabled;
  $voiceBtn().disabled = !enabled;

  if (enabled) $msgInput().focus();
}

function renderPeers(count = 1) {
  memberCount = count;
  renderStatus();
}

function updateCharCount() {
  $('char-count').textContent = `${$msgInput().value.length} / 500`;
}

function renderVoiceNote(base64, mimeType = 'audio/webm', isMe = false, sentAt) {
  const audio = document.createElement('audio');
  audio.controls = true;
  audio.preload = 'metadata';
  audio.src = `data:${mimeType};base64,${base64}`;
  audio.setAttribute('aria-label', isMe ? 'Your voice note' : 'Voice note');

  renderBubble(audio, isMe, sentAt);
}

async function loadHistory(topic) {
  try {
    const res = await fetch(`${MESSAGES_API}/messages/${encodeURIComponent(topic)}`, {
      headers: authHeader()
    });
    if (!res.ok) return;

    const history = await res.json();
    if (!Array.isArray(history) || history.length === 0) return;

    log('Messages from the last 24 hours');

    history.forEach(m => {
      const isMe = m.peerId === myClientId;

      if (m.type === 'voice') {
        renderVoiceNote(m.audio, m.mimeType, isMe, m.timestamp);
        return;
      }

      renderMessage(m.message, isMe, m.timestamp);
    });
  } catch {
    // Optional history.
  }
}

function saveMessage(topic, message) {
  fetch(`${MESSAGES_API}/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeader()
    },
    body: JSON.stringify({
      topic,
      peerId: myClientId,
      type: 'text',
      message
    })
  }).catch(() => {});
}

function saveVoiceNote(topic, audio, mimeType, durationMs) {
  fetch(`${MESSAGES_API}/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeader()
    },
    body: JSON.stringify({
      topic,
      peerId: myClientId,
      type: 'voice',
      audio,
      mimeType,
      durationMs
    })
  }).catch(() => {});
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onloadend = () => {
      const result = String(reader.result || '');
      resolve(result.split(',')[1] || '');
    };

    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function getSupportedAudioMimeType() {
  const types = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus'
  ];

  if (!window.MediaRecorder) return '';

  return types.find(type => MediaRecorder.isTypeSupported(type)) || '';
}

const myClientId = makeClientId();

let socket = null;
let currentTopic = null;
let manuallyClosed = false;
let reconnectTimer = null;
let reconnectAttempt = 0;
let disconnectedAt = 0;

let mediaRecorder = null;
let voiceStream = null;
let voiceChunks = [];
let isRecording = false;
let voiceStartedAt = 0;
let voiceStopTimer = null;

const seenMessages = new Set();

function cleanupVoiceRecorder() {
  if (voiceStopTimer) {
    clearTimeout(voiceStopTimer);
    voiceStopTimer = null;
  }

  if (voiceStream) {
    voiceStream.getTracks().forEach(track => track.stop());
    voiceStream = null;
  }

  mediaRecorder = null;
  voiceChunks = [];
  isRecording = false;

  setRecording(false);
}

function setRecording(recording) {
  const label = recording ? 'Stop and send voice note' : 'Record voice note';
  $voiceBtn().classList.toggle('recording', recording);
  $voiceBtn().title = label;
  $voiceBtn().setAttribute('aria-label', label);
  $('composer-hint').textContent = recording
    ? 'Recording. Press stop to send.'
    : 'Voice notes can be up to 30 seconds.';
}

function resetUI() {
  currentTopic = null;
  manuallyClosed = true;
  disconnectedAt = 0;
  reconnectAttempt = 0;

  cleanupVoiceRecorder();

  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  if (socket) {
    try {
      socket.close(1000, 'manual disconnect');
    } catch {}
    socket = null;
  }

  setInputEnabled(false);
  $msgInput().value = '';
  updateCharCount();
  $output().replaceChildren();

  $('chat').hidden = true;
  $('lobby').hidden = false;
  $topic().focus();
}

function connectHub(topic) {
  manuallyClosed = false;
  currentTopic = topic;
  const rejoining = disconnectedAt > 0;

  if (socket) {
    try {
      socket.close(1000, 'switch topic');
    } catch {}
  }

  setStatus(rejoining ? 'waiting' : 'connecting', rejoining ? 'Reconnecting…' : 'Connecting…');

  const ws = new WebSocket(RELAY_WS);
  socket = ws;

  socket.addEventListener('open', () => {
    reconnectAttempt = 0;

    socket.send(JSON.stringify({
      type: 'join',
      topic,
      clientId: myClientId,
      token: sessionStorage.getItem('authToken'),
      missedMs: disconnectedAt ? Date.now() - disconnectedAt : 0
    }));
    disconnectedAt = 0;
  });

  socket.addEventListener('message', event => {
    let msg;

    try {
      msg = JSON.parse(event.data);
    } catch {
      console.error('[relay] unreadable message');
      return;
    }

    if (msg.type === 'joined') {
      renderPeers(msg.memberCount);
      setStatus('connected');
      setInputEnabled(true);
      return;
    }

    if (msg.type === 'peer-joined') {
      renderPeers(msg.memberCount);
      log('Someone joined');
      return;
    }

    if (msg.type === 'peer-left') {
      renderPeers(msg.memberCount);
      log('Someone left');
      return;
    }

    if (msg.type === 'message') {
      if (msg.topic !== currentTopic) return;
      if (seenMessages.has(msg.messageId)) return;

      seenMessages.add(msg.messageId);
      renderMessage(msg.text, false, msg.createdAt);
      return;
    }

    if (msg.type === 'voice') {
      if (msg.topic !== currentTopic) return;
      if (seenMessages.has(msg.messageId)) return;

      seenMessages.add(msg.messageId);
      renderVoiceNote(msg.audio, msg.mimeType, false, msg.createdAt);
      return;
    }

    if (msg.type === 'error') {
      log(msg.message, 'error');
    }
  });

  socket.addEventListener('close', event => {
    if (socket !== ws) return; // Replaced by a newer connection, or left.

    setInputEnabled(false);

    if (event.code === 4401) {
      signInAgain();
      return;
    }

    if (manuallyClosed || !currentTopic) return;

    // The relay replays what was sent while we were away.
    disconnectedAt = disconnectedAt || Date.now();
    setStatus('waiting', 'Reconnecting…');

    const delay = Math.min(5000, 500 * 2 ** reconnectAttempt);
    reconnectAttempt += 1;

    reconnectTimer = setTimeout(() => {
      if (currentTopic && !manuallyClosed) {
        connectHub(currentTopic);
      }
    }, delay);
  });

  socket.addEventListener('error', () => {
    if (socket !== ws) return;
    setStatus('error', 'Connection problem');
  });
}

async function startVoiceRecording() {
  if (!currentTopic || !socket || socket.readyState !== WebSocket.OPEN) {
    log('Not connected yet. Try again in a moment.', 'warn');
    return;
  }

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
    log('This browser can’t record voice notes.', 'warn');
    return;
  }

  try {
    const mimeType = getSupportedAudioMimeType();

    voiceStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    voiceChunks = [];

    const options = mimeType ? { mimeType } : undefined;
    mediaRecorder = new MediaRecorder(voiceStream, options);

    mediaRecorder.addEventListener('dataavailable', event => {
      if (event.data && event.data.size > 0) {
        voiceChunks.push(event.data);
      }
    });

    mediaRecorder.addEventListener('stop', async () => {
      const finalMimeType = mediaRecorder?.mimeType || mimeType || 'audio/webm';
      const durationMs = Date.now() - voiceStartedAt;
      const blob = new Blob(voiceChunks, { type: finalMimeType });

      if (blob.size <= 0) {
        cleanupVoiceRecorder();
        log('Nothing was recorded. Try again.', 'warn');
        return;
      }

      if (blob.size > MAX_VOICE_BYTES) {
        cleanupVoiceRecorder();
        log('That voice note is too long to send. Record a shorter one.', 'warn');
        return;
      }

      try {
        const base64 = await blobToBase64(blob);
        sendVoiceNote(base64, finalMimeType, durationMs);
      } catch (err) {
        console.error('[voice encode error]', err);
        log('Could not send that voice note. Record it again.', 'error');
      } finally {
        cleanupVoiceRecorder();
      }
    });

    mediaRecorder.start();
    isRecording = true;
    voiceStartedAt = Date.now();

    setRecording(true);

    voiceStopTimer = setTimeout(() => {
      stopVoiceRecording();
    }, MAX_VOICE_MS);
  } catch (err) {
    console.error('[voice permission error]', err);
    cleanupVoiceRecorder();
    log('Can’t use the microphone. Allow it in your browser’s site settings, then try again.', 'error');
  }
}

function stopVoiceRecording() {
  if (!mediaRecorder || mediaRecorder.state !== 'recording') return;
  mediaRecorder.stop();
}

function sendVoiceNote(base64, mimeType, durationMs) {
  if (!currentTopic || !socket || socket.readyState !== WebSocket.OPEN) {
    log('Not connected yet. Try again in a moment.', 'warn');
    return;
  }

  const messageId = makeMessageId();

  try {
    socket.send(JSON.stringify({
      type: 'voice',
      topic: currentTopic,
      clientId: myClientId,
      messageId,
      audio: base64,
      mimeType,
      durationMs
    }));

    seenMessages.add(messageId);
    renderVoiceNote(base64, mimeType, true);
    saveVoiceNote(currentTopic, base64, mimeType, durationMs);
  } catch (err) {
    console.error('[voice send error]', err);
    log('Voice note not sent. Try again.', 'error');
  }
}

$('topic-form').addEventListener('submit', async event => {
  event.preventDefault();
  const topic = $topic().value.trim();
  if (!topic) return;

  seenMessages.clear();
  $output().replaceChildren();
  pinned = true;
  currentTopic = topic;
  setStatus('connecting', 'Connecting…');
  $('current-topic').textContent = topic;
  $('lobby').hidden = true;
  $('chat').hidden = false;

  await loadHistory(topic);
  if (currentTopic === topic) connectHub(topic); // Unless they left meanwhile.
});

$('random-topic').addEventListener('click', () => {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  $topic().value = [...bytes].map(byte => (byte % 36).toString(36)).join('');
  $topic().focus();
});

$('copy-topic').addEventListener('click', async event => {
  const button = event.currentTarget;

  try {
    await navigator.clipboard.writeText(currentTopic);
    button.textContent = 'Copied';
  } catch {
    button.textContent = 'Can’t copy';
  }

  setTimeout(() => { button.textContent = 'Copy name'; }, 1500);
});

$('end-button').addEventListener('click', resetUI);
$('signout-button').addEventListener('click', signInAgain);

async function sendMessage() {
  const topic = currentTopic;
  const message = $msgInput().value.trim();

  if (!topic || !message) return;

  if (!socket || socket.readyState !== WebSocket.OPEN) {
    log('Not connected yet. Try again in a moment.', 'warn');
    return;
  }

  const messageId = makeMessageId();

  try {
    socket.send(JSON.stringify({
      type: 'message',
      topic,
      clientId: myClientId,
      messageId,
      text: message
    }));

    seenMessages.add(messageId);
    renderMessage(message, true);
    saveMessage(topic, message);

    $msgInput().value = '';

    updateCharCount();
  } catch (err) {
    console.error('[send error]', err);
    log('Message not sent. Try again.', 'error');
  }
}

$('message-form').addEventListener('submit', event => {
  event.preventDefault();
  sendMessage();
});

$voiceBtn().addEventListener('click', () => {
  if (isRecording) stopVoiceRecording();
  else startVoiceRecording();
});

$msgInput().addEventListener('input', updateCharCount);

window.addEventListener('beforeunload', () => {
  cleanupVoiceRecorder();
});

$topic().focus();
