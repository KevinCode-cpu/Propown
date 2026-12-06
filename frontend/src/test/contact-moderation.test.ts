import { describe, expect, it } from "vitest";
import cases from "../../../backend/tests/contact-cases.json";
import { containsContact } from "@/services/contact-moderation";
import { authService, chatService, requestService, store } from "@/services/store";

describe("chat contact protection", () => {
  it.each(cases)("$name", ({ text, recent, profile_name, blocked }) => {
    expect(containsContact(text, recent, profile_name)).toBe(blocked);
  });

  it("blocks a seller's split Russian phone number in demo chat before storing it", () => {
    store.reset();
    authService.login("buyer");
    requestService.send("1");
    authService.login("seller");
    requestService.respond(store.get().requests[0]!.id, "Accepted");
    const chat = store.get().conversations[0]!;
    chatService.send(chat.id, "шесть ноль ноль один");
    authService.login("buyer");
    chatService.send(chat.id, "Is there a road beside the plot?");
    authService.login("seller");
    expect(() => chatService.send(chat.id, "семь четыре шесть четыре восемь девять")).toThrow(
      "Contact details",
    );
    expect(store.get().conversations[0]!.messages).toHaveLength(2);
  });
});
