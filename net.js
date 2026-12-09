'use strict';
/* 온라인 방 연결 (PeerJS · WebRTC)
 * 방장 폰이 게임을 돌리는 서버 역할을 하고, 참가자는 화면 상태를 받아 그리며 자기 선택만 보낸다.
 * PeerJS 공개 중개 서버(0.peerjs.com)는 처음 서로 찾을 때만 쓰고, 게임 데이터는 폰끼리 직접 오간다. */
(function () {
  const PREFIX = 'cheonha-room-';
  const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 헷갈리는 0/O, 1/I 제외
  const makeCode = () => Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');

  const ERR = {
    'peer-unavailable': '방을 찾을 수 없습니다. 코드를 확인하세요.',
    'network': '중개 서버에 연결하지 못했습니다. 인터넷 연결을 확인하세요.',
    'server-error': '중개 서버에 연결하지 못했습니다. 잠시 뒤 다시 해 보세요.',
    'socket-error': '중개 서버와 연결이 끊겼습니다.',
    'socket-closed': '중개 서버와 연결이 끊겼습니다.',
    'browser-incompatible': '이 브라우저는 온라인 대전을 지원하지 않습니다.',
    'webrtc': '상대 기기와 직접 연결하지 못했습니다. 같은 와이파이에서 다시 해 보세요.',
  };
  const errText = (e) => ERR[e && e.type] || `연결 오류 (${(e && e.type) || e})`;

  const listeners = {};
  function emit(type, ...a) { (listeners[type] || []).forEach((fn) => { try { fn(...a); } catch (e) { console.error(e); } }); }

  const NET = {
    role: null, // 'host' | 'guest' | null
    code: null,
    peer: null,
    conns: new Map(), // 방장: 참가자 peer id → 연결
    conn: null, // 참가자: 방장과의 연결
    available: () => typeof globalThis.Peer === 'function',
    on(type, fn) { (listeners[type] ||= []).push(fn); },

    /** 방 만들기. 성공하면 'hostReady'(code), 실패하면 'error'(메시지) */
    host() {
      NET.close();
      NET.role = 'host';
      const tryOpen = (left) => {
        const code = makeCode();
        const peer = new Peer(PREFIX + code);
        NET.peer = peer;
        peer.on('open', () => { NET.code = code; emit('hostReady', code); });
        peer.on('connection', (conn) => {
          conn.on('open', () => { NET.conns.set(conn.peer, conn); emit('join', conn.peer, conn.metadata || {}); });
          conn.on('data', (d) => emit('msg', conn.peer, d));
          const gone = () => { if (NET.conns.get(conn.peer) === conn) { NET.conns.delete(conn.peer); emit('leave', conn.peer); } };
          conn.on('close', gone);
          conn.on('error', gone);
        });
        peer.on('disconnected', () => { if (NET.peer === peer && !peer.destroyed) peer.reconnect(); });
        peer.on('error', (e) => {
          if (NET.peer !== peer) return;
          if (e.type === 'unavailable-id' && left > 0) { peer.destroy(); tryOpen(left - 1); return; }
          if (e.type === 'peer-unavailable') return; // 나간 참가자에게 보내려다 난 오류
          if (!NET.code) { NET.close(); emit('error', errText(e)); }
        });
      };
      tryOpen(4);
    },

    /** 방 참가. 연결되면 'connected', 끊기면 'closed', 실패하면 'error'(메시지) */
    join(code, meta) {
      NET.close();
      NET.role = 'guest';
      NET.code = code;
      const peer = new Peer();
      NET.peer = peer;
      let opened = false;
      const fail = (msg) => { if (NET.peer !== peer) return; NET.close(); emit('error', msg); };
      const timer = setTimeout(() => { if (!opened) fail('연결 시간이 초과됐습니다. 코드와 인터넷 연결을 확인하세요.'); }, 15000);
      peer.on('open', () => {
        const conn = peer.connect(PREFIX + code, { reliable: true, metadata: meta });
        NET.conn = conn;
        conn.on('open', () => { opened = true; clearTimeout(timer); emit('connected'); });
        conn.on('data', (d) => emit('msg', 'host', d));
        const gone = () => { if (NET.conn === conn && opened) { NET.conn = null; emit('closed'); } };
        conn.on('close', gone);
        conn.on('error', gone);
      });
      peer.on('error', (e) => { if (!opened) { clearTimeout(timer); fail(errText(e)); } });
    },

    send(id, msg) {
      const c = NET.role === 'host' ? NET.conns.get(id) : NET.conn;
      if (c && c.open) { try { c.send(msg); } catch (e) { console.warn(e); } }
    },
    toHost(msg) { NET.send('host', msg); },
    broadcast(msg) { for (const id of NET.conns.keys()) NET.send(id, msg); },
    drop(id) {
      const c = NET.conns.get(id);
      NET.conns.delete(id);
      if (c) setTimeout(() => c.close(), 300); // 마지막 메시지가 닿을 시간을 준다
    },

    close() {
      const peer = NET.peer;
      NET.peer = null;
      NET.conn = null;
      NET.conns.clear();
      NET.role = null;
      NET.code = null;
      if (peer && !peer.destroyed) { try { peer.destroy(); } catch (e) { /* 무시 */ } }
    },
  };

  globalThis.NET = NET;
})();
