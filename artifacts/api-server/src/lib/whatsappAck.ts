// WhatsApp now sends some contacts' statuses as a top-level <status> stanza.
// Baileys 7.0.0-rc13 has no handler for it, so it is never acknowledged and the
// server ends the stream about 50 minutes later (Account closed, statusCode 500).
// Upstream: WhiskeySockets/Baileys#2858 (fix in #2883, not released yet).
// We ack it ourselves, the same ack Baileys builds for its other stanzas
// (Utils/stanza-ack.js buildAckStanza), with no error code.

export interface StanzaNode {
  tag: string;
  attrs: Record<string, string | undefined>;
}

export function statusAck(node: StanzaNode): { tag: "ack"; attrs: Record<string, string> } | null {
  const { id, from, participant, recipient, type } = node.attrs ?? {};
  if (node.tag !== "status" || !id || !from) return null;
  return {
    tag: "ack",
    attrs: {
      id,
      to: from,
      class: "status",
      ...(participant ? { participant } : {}),
      ...(recipient ? { recipient } : {}),
      ...(type ? { type } : {}),
    },
  };
}
