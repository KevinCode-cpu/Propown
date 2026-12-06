import { Link } from "@tanstack/react-router";
import { ArrowRight, LockKeyhole, Send } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { AccountLayout } from "@/components/marketplace/shell";
import { Dialog, Empty, act } from "@/components/marketplace/shared";
import { chatService, useMarketplace } from "@/services/store";
import { currency, units } from "@/services/rules";
import type { Unit } from "@/services/types";
export function MessagesPage({ id }: { id?: string }) {
  const s = useMarketplace();
  const [text, setText] = useState("");
  const [offerOpen, setOfferOpen] = useState(false);
  const [area, setArea] = useState(20);
  const [price, setPrice] = useState(100000);
  const [unit, setUnit] = useState<Unit>("Dismil");
  const u = s.session;
  const chats = s.conversations.filter((c) => c.buyer === u?.id || c.seller === u?.id);
  const chat = id ? chats.find((c) => c.id === id) : chats[0];
  const property = s.properties.find((p) => p.id === chat?.propertyId);
  const deal = s.deals.find((d) => d.conversationId === chat?.id && !d.cancelled);
  return (
    <AccountLayout>
      <div className="page-heading">
        <div>
          <h1>Messages.</h1>
          <p className="subtitle">Keep the conversation direct. Keep your identity private.</p>
        </div>
      </div>
      {chats.length === 0 ? (
        <Empty
          title="No conversations yet"
          description="An accepted interest request opens an anonymous conversation."
        >
          <Button asChild>
            <Link to="/requests">View Requests</Link>
          </Button>
        </Empty>
      ) : (
        <div className="chat-layout">
          <aside className="chat-list">
            <h3>Conversations</h3>
            {chats.map((c) => (
              <Link key={c.id} to="/messages/$conversationId" params={{ conversationId: c.id }}>
                {u?.id === c.buyer ? "Seller #1024" : "Buyer #2056"}
                <small>{s.properties.find((p) => p.id === c.propertyId)?.title}</small>
                {c.closed && <small>Closed</small>}
              </Link>
            ))}
          </aside>
          {!chat ? (
            <Empty
              title="Conversation unavailable"
              description="This conversation does not belong to your account."
            />
          ) : (
            <div className="chat-main">
              <div className="chat-header">
                <div>
                  <h3>{u?.id === chat.buyer ? "Seller #1024" : "Buyer #2056"}</h3>
                  <p className="text-[10px] text-muted-foreground mt-1">{property?.title}</p>
                </div>
                <span className="badge">
                  <LockKeyhole size={12} />
                  Anonymous conversation
                </span>
              </div>
              <div className="chat-messages">
                {chat.messages.length === 0 && (
                  <p className="text-xs text-muted-foreground text-center my-5">
                    Start a conversation about the property.
                  </p>
                )}
                {chat.messages.map((m) => (
                  <div className={`chat-bubble ${m.sender === u?.id ? "mine" : ""}`} key={m.id}>
                    {m.text}
                    <small>{m.time} · Delivered in demo</small>
                  </div>
                ))}
                {chat.offers.map((o) => (
                  <div className="offer-card" key={o.id}>
                    <div className="flex justify-between gap-3">
                      <h3>Structured offer</h3>
                      <span className="badge">{o.status}</span>
                    </div>
                    <p className="subtitle text-xs">
                      {o.area} {o.unit} × {currency(o.price)} / unit
                    </p>
                    <strong className="text-xl block mt-2">{currency(o.area * o.price)}</strong>
                    <div className="actions">
                      {o.status === "Pending" &&
                        !chat.closed &&
                        !deal &&
                        (o.author === u?.id ? (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              act(() => chatService.respondOffer(chat.id, o.id, "Withdrawn"))
                            }
                          >
                            Withdraw Offer
                          </Button>
                        ) : (
                          <>
                            <Button
                              size="sm"
                              onClick={() =>
                                act(
                                  () => chatService.respondOffer(chat.id, o.id, "Accepted"),
                                  "Offer accepted. Both parties must now explicitly confirm.",
                                )
                              }
                            >
                              Accept Offer
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                act(() => chatService.respondOffer(chat.id, o.id, "Rejected"))
                              }
                            >
                              Reject
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setArea(o.area);
                                setPrice(o.price);
                                setUnit(o.unit);
                                setOfferOpen(true);
                              }}
                            >
                              Counteroffer
                            </Button>
                          </>
                        ))}
                    </div>
                  </div>
                ))}
                {deal && (
                  <div className="offer-card">
                    <h3>Negotiated deal · {currency(deal.area * deal.price)}</h3>
                    <p className="subtitle text-xs">
                      Buyer confirmation: {deal.buyerConfirmed ? "Confirmed" : "Pending"}
                      <br />
                      Seller confirmation: {deal.sellerConfirmed ? "Confirmed" : "Pending"}
                    </p>
                    <Button asChild className="mt-4">
                      <Link to="/deals/$dealId" params={{ dealId: deal.id }}>
                        View Deal & Confirm <ArrowRight />
                      </Link>
                    </Button>
                  </div>
                )}
              </div>
              <div className="px-4 py-3 border-t border-border flex items-center justify-between gap-2 flex-wrap">
                <div className="actions">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={chat.closed || !!deal}
                    onClick={() => {
                      setArea(property?.area ?? 20);
                      setPrice(property?.pricePerUnit ?? 100000);
                      setUnit(property?.unit ?? "Dismil");
                      setOfferOpen(true);
                    }}
                  >
                    Make Offer
                  </Button>
                  {property && (
                    <Button variant="link" size="sm" asChild>
                      <Link to="/properties/$propertyId" params={{ propertyId: property.id }}>
                        Property Details
                      </Link>
                    </Button>
                  )}
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => act(() => chatService.end(chat.id), "Chat ended")}
                >
                  End Chat
                </Button>
                <Button variant="ghost" size="sm" asChild>
                  <Link to="/help">Report User</Link>
                </Button>
              </div>
              <form
                className="chat-compose"
                onSubmit={(e) => {
                  e.preventDefault();
                  act(() => {
                    chatService.send(chat.id, text);
                    setText("");
                  });
                }}
              >
                <input
                  aria-label="Message"
                  placeholder={chat.closed ? "Conversation closed" : "Write a message…"}
                  disabled={chat.closed}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
                <Button
                  type="submit"
                  size="icon"
                  aria-label="Send message"
                  disabled={chat.closed || !text.trim()}
                >
                  <Send />
                </Button>
              </form>
              <p className="text-[9px] text-muted-foreground px-4 pb-3">
                Demo moderation is not a security guarantee. Live messages require backend approval.
              </p>
            </div>
          )}
        </div>
      )}
      {offerOpen && chat && (
        <Dialog title="Make a structured offer" onClose={() => setOfferOpen(false)}>
          <p>{property?.title}</p>
          <div className="form-field">
            <label htmlFor="offer-unit">Measurement unit</label>
            <select
              id="offer-unit"
              value={unit}
              onChange={(e) => {
                const u = units.find((u) => u === e.target.value);
                if (u) setUnit(u);
              }}
            >
              {units.map((u) => (
                <option key={u}>{u}</option>
              ))}
            </select>
          </div>
          <div className="field-grid">
            <div className="form-field">
              <label htmlFor="offer-area">Land area</label>
              <input
                id="offer-area"
                type="number"
                min="0.01"
                step="any"
                value={area}
                onChange={(e) => setArea(Number(e.target.value))}
              />
            </div>
            <div className="form-field">
              <label htmlFor="offer-price">Price per unit (₹)</label>
              <input
                id="offer-price"
                type="number"
                min="1"
                value={price}
                onChange={(e) => setPrice(Number(e.target.value))}
              />
            </div>
          </div>
          <p>
            Total offer: <strong>{currency(area * price)}</strong>
          </p>
          <div className="actions">
            <Button variant="outline" onClick={() => setOfferOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() =>
                act(() => {
                  chatService.offer(chat.id, area, price, unit);
                  setOfferOpen(false);
                }, "Offer sent")
              }
            >
              Send Offer
            </Button>
          </div>
        </Dialog>
      )}
    </AccountLayout>
  );
}
