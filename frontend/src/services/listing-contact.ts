import { containsContact } from "./contact-moderation";

type ListingText = {
  title: string;
  description: string;
  road: string;
  features: string | string[];
  state: string;
  district: string;
  locality: string;
};

export function listingContactIssue(listing: ListingText) {
  const fields = [
    { label: "the property title", value: listing.title, step: 0 },
    { label: "road accessibility", value: listing.road, step: 0 },
    { label: "the property description", value: listing.description, step: 0 },
    {
      label: "additional features",
      value: Array.isArray(listing.features) ? listing.features.join(", ") : listing.features,
      step: 0,
    },
    { label: "the state", value: listing.state, step: 2 },
    { label: "the district", value: listing.district, step: 2 },
    { label: "the locality", value: listing.locality, step: 2 },
  ];
  const hasContact = (value: string) => containsContact(value, [], "", { includeContext: false });
  const field = fields.find(({ value }) => hasContact(value));
  if (field) {
    return {
      step: field.step,
      message: `Remove phone numbers, contact details and web links from ${field.label}.`,
    };
  }
  if (hasContact(fields.map(({ value }) => value).join("\n"))) {
    return {
      step: hasContact(
        fields
          .filter(({ step }) => step === 0)
          .map(({ value }) => value)
          .join("\n"),
      )
        ? 0
        : 2,
      message: "Remove contact details or web links split across listing fields.",
    };
  }
  return null;
}
