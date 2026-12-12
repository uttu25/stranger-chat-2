import { DurableObject } from "cloudflare:workers";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Route WebSocket connections to the global ChatLobby Durable Object
    if (url.pathname === "/ws") {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
        return new Response("Expected Upgrade: websocket", { status: 426 });
      }

      // Cloudflare automatically provides the visitor's 2-letter ISO country code
      const country = (request.cf?.country || "LOCAL").toUpperCase();

      const id = env.CHAT_LOBBY.idFromName("global-lobby");
      const stub = env.CHAT_LOBBY.get(id);

      const forwardedHeaders = new Headers(request.headers);
      forwardedHeaders.set("X-User-Country", country);

      return stub.fetch(
        new Request(request.url, {
          method: request.method,
          headers: forwardedHeaders,
        })
      );
    }

    // Serve static frontend files from ./public
    return env.ASSETS.fetch(request);
  },
};

export class ChatLobby extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
  }

  async fetch(request) {
    const country = (request.headers.get("X-User-Country") || "UNKNOWN").toUpperCase();
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    // Use WebSocket Hibernation API so idle connections don't burn free-tier duration
    this.ctx.acceptWebSocket(server);

    const userState = {
      id: crypto.randomUUID(),
      country,
      gender: null,
      lookingFor: "any",
      targetCountry: "ANY",
      status: "idle", // "idle" | "waiting" | "matched"
      partnerId: null,
    };

    server.serializeAttachment(userState);

    // Notify this user of their detected country and update everyone's online count
    this.safeSend(server, { type: "location_detected", country });
    this.broadcastOnlineCount();

    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws, rawMessage) {
    let data;
    try {
      data = JSON.parse(typeof rawMessage === "string" ? rawMessage : "");
    } catch {
      return;
    }

    const user = ws.deserializeAttachment();
    if (!user) return;

    switch (data.type) {
      case "find_match": {
        const validGenders = ["male", "female"];
        const validTargets = ["any", "male", "female"];

        if (
          !validGenders.includes(data.gender) ||
          !validTargets.includes(data.lookingFor)
        ) {
          this.safeSend(ws, {
            type: "error_msg",
            message: "Please select valid gender options.",
          });
          return;
        }

        // End any previous active chat first
        this.disconnectPair(ws, user, true);

        user.gender = data.gender;
        user.lookingFor = data.lookingFor;
        user.targetCountry = String(data.targetCountry || "ANY").toUpperCase();
        user.status = "waiting";
        user.partnerId = null;
        ws.serializeAttachment(user);

        this.tryMatch(ws, user);
        break;
      }

      case "send_message": {
        if (user.status !== "matched" || !user.partnerId) return;
        const cleanText = String(data.text || "").trim().slice(0, 1000);
        if (!cleanText) return;

        const partnerWs = this.findSocketById(user.partnerId);
        if (partnerWs) {
          this.safeSend(partnerWs, {
            type: "receive_message",
            text: cleanText,
            timestamp: Date.now(),
          });
        }
        break;
      }

      case "typing": {
        if (user.status !== "matched" || !user.partnerId) return;
        const partnerWs = this.findSocketById(user.partnerId);
        if (partnerWs) {
          this.safeSend(partnerWs, {
            type: "partner_typing",
            isTyping: Boolean(data.isTyping),
          });
        }
        break;
      }

      case "leave_chat": {
        this.disconnectPair(ws, user, true);
        user.status = "idle";
        user.partnerId = null;
        ws.serializeAttachment(user);
        break;
      }
    }
  }

  webSocketClose(ws) {
    const user = ws.deserializeAttachment();
    if (user) {
      this.disconnectPair(ws, user, true);
    }
    this.broadcastOnlineCount(ws);
  }

  webSocketError(ws) {
    const user = ws.deserializeAttachment();
    if (user) {
      this.disconnectPair(ws, user, true);
    }
    this.broadcastOnlineCount(ws);
  }

  isMutualMatch(userA, userB) {
    const aWantsBGender =
      userA.lookingFor === "any" || userA.lookingFor === userB.gender;
    const bWantsAGender =
      userB.lookingFor === "any" || userB.lookingFor === userA.gender;

    const aWantsBCountry =
      userA.targetCountry === "ANY" || userA.targetCountry === userB.country;
    const bWantsACountry =
      userB.targetCountry === "ANY" || userB.targetCountry === userA.country;

    return aWantsBGender && bWantsAGender && aWantsBCountry && bWantsACountry;
  }

  tryMatch(ws, user) {
    const sockets = this.ctx.getWebSockets();

    for (const candidateWs of sockets) {
      if (candidateWs === ws) continue;
      const candidate = candidateWs.deserializeAttachment();
      if (!candidate || candidate.status !== "waiting") continue;

      if (this.isMutualMatch(user, candidate)) {
        user.status = "matched";
        user.partnerId = candidate.id;
        ws.serializeAttachment(user);

        candidate.status = "matched";
        candidate.partnerId = user.id;
        candidateWs.serializeAttachment(candidate);

        this.safeSend(ws, {
          type: "matched",
          partnerGender: candidate.gender,
          partnerCountry: candidate.country,
        });

        this.safeSend(candidateWs, {
          type: "matched",
          partnerGender: user.gender,
          partnerCountry: user.country,
        });
        return;
      }
    }

    this.safeSend(ws, { type: "waiting" });
  }

  disconnectPair(ws, user, notifyPartner) {
    if (user.status !== "matched" || !user.partnerId) return;

    const partnerWs = this.findSocketById(user.partnerId);
    user.status = "idle";
    user.partnerId = null;
    ws.serializeAttachment(user);

    if (partnerWs) {
      const partner = partnerWs.deserializeAttachment();
      if (partner && partner.partnerId === user.id) {
        partner.status = "idle";
        partner.partnerId = null;
        partnerWs.serializeAttachment(partner);
        if (notifyPartner) {
          this.safeSend(partnerWs, { type: "partner_disconnected" });
        }
      }
    }
  }

  findSocketById(targetId) {
    for (const ws of this.ctx.getWebSockets()) {
      const state = ws.deserializeAttachment();
      if (state && state.id === targetId) return ws;
    }
    return null;
  }

  broadcastOnlineCount(excludingWs = null) {
    const sockets = this.ctx.getWebSockets().filter((s) => s !== excludingWs);
    const payload = JSON.stringify({
      type: "online_count",
      count: sockets.length,
    });
    for (const s of sockets) {
      try {
        s.send(payload);
      } catch {
        // Ignore closed sockets
      }
    }
  }

  safeSend(ws, obj) {
    try {
      ws.send(JSON.stringify(obj));
    } catch {
      // Ignore closed sockets
    }
  }
}
