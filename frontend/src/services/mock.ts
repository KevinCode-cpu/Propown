import type { MockState, Property } from "./types";
export const emptyMarketplace = (): MockState => ({
  session: null,
  location: "",
  unit: "Dismil",
  properties: [],
  saved: {},
  requests: [],
  conversations: [],
  deals: [],
  notices: [],
  support: [],
});

export function withDemoSamplePhoto(property: Property): Property {
  if (
    property.photos !== undefined ||
    property.owner !== "seller-1024" ||
    !/^[1-6]$/.test(property.id)
  ) {
    return property;
  }
  return { ...property, photos: [`/sample-plots/sample-${property.id}.jpg`] };
}

export function seedState(): MockState {
  const rows = [
    ["1", "Residential plot in Ramgarh", "Residential", "Chitarpur", "Ramgarh", 15, 150000, 3.2],
    [
      "2",
      "Open agricultural land in Hazaribagh",
      "Agricultural",
      "Ichak",
      "Hazaribagh",
      60,
      45000,
      12.4,
    ],
    [
      "3",
      "Roadside commercial plot in Ranchi",
      "Commercial",
      "Ormanjhi",
      "Ranchi",
      20,
      250000,
      6.1,
    ],
    ["4", "A quiet corner to call your own", "Residential", "Kuju", "Ramgarh", 12, 125000, 8.7],
    ["5", "Fertile farmland near Bokaro", "Agricultural", "Chas", "Bokaro", 80, 35000, 18.2],
    [
      "6",
      "Industrial land with highway access",
      "Industrial",
      "Govindpur",
      "Dhanbad",
      40,
      180000,
      22.1,
    ],
  ] as const;
  const properties = rows.map(
    ([id, title, category, locality, district, area, pricePerUnit, distance]) =>
      withDemoSamplePhoto({
        id,
        title,
        category,
        locality,
        district,
        area,
        pricePerUnit,
        distance,
        state: "Jharkhand",
        unit: "Dismil",
        status: "Available",
        owner: "seller-1024",
        description:
          "An open, well-connected parcel of land with road access and a peaceful surrounding neighbourhood. Suitable for buyers planning a long-term investment. Schedule an independent visit and verify the property documents before purchase.",
        road: "20 ft approach road",
        features: ["Road access", "Electricity nearby", "Level terrain"],
        approximate:
          district === "Ranchi"
            ? [23.4, 85.4]
            : district === "Hazaribagh"
              ? [24, 85.4]
              : [23.6, 85.5],
        confirmed: "04 Dec 2026",
        published: `2026-12-0${id}`,
      }),
  );
  return {
    ...emptyMarketplace(),
    location: "Ramgarh",
    properties,
    notices: [
      {
        id: "n1",
        recipient: "seller-1024",
        title: "Keep your listing up to date",
        detail: "Confirm whether your Ramgarh property is still available.",
        read: false,
        target: "my-listings",
      },
    ],
  };
}
