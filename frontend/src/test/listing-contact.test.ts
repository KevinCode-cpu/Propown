import { describe, expect, it } from "vitest";
import { listingContactIssue } from "@/services/listing-contact";

const listing = {
  title: "Residential plot no. 118/4 near Kuju",
  description: "Level land with a 20 ft road. Asking price ₹1,00,00,000.",
  road: "Road no. 6, 30 ft wide",
  features: "Electricity nearby, level terrain",
  state: "Jharkhand",
  district: "Ramgarh",
  locality: "Kuju",
};

describe("listing contact validation", () => {
  it("points the seller to property information for mobile numbers in text", () => {
    expect(listingContactIssue({ ...listing, road: "Call +91 98765-01234" })).toMatchObject({
      step: 0,
      message: expect.stringContaining("road accessibility"),
    });
    expect(
      listingContactIssue({
        ...listing,
        description: "An open field. девять восемь семь шесть пять ноль один два три четыре",
      }),
    ).toMatchObject({ step: 0, message: expect.stringContaining("description") });
  });

  it("checks location text and numbers split across listing fields", () => {
    expect(listingContactIssue({ ...listing, district: "Ramgarh ९८७६५०१२३४" })).toMatchObject({
      step: 2,
      message: expect.stringContaining("district"),
    });
    expect(
      listingContactIssue({ ...listing, description: "An open field. 98765", features: "01234" }),
    ).toMatchObject({ step: 0, message: expect.stringContaining("split across listing fields") });
  });

  it("allows ordinary plot details and prices", () => {
    expect(listingContactIssue(listing)).toBeNull();
  });
});
