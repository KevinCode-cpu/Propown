export type Perspective = "buyer" | "seller";
export type Unit =
  "Dismil" | "Katha" | "Bigha" | "Acre" | "Square Feet" | "Square Metre" | "Hectare";
export type PropertyStatus =
  | "Draft"
  | "Available"
  | "Negotiating"
  | "Reserved"
  | "Awaiting Confirmation"
  | "Sold"
  | "Inactive"
  | "Withdrawn";
export type Coordinates = [number, number];
export type Boundary = { type: "Polygon"; coordinates: number[][][] };
export interface Property {
  photos?: string[];
  id: string;
  title: string;
  category: string;
  locality: string;
  district: string;
  state: string;
  area: number;
  unit: Unit;
  pricePerUnit: number;
  status: PropertyStatus;
  owner: string;
  description: string;
  road: string;
  features: string[];
  approximate: Coordinates;
  confirmed: string;
  published: string;
  distance?: number | null;
}
export interface Profile {
  name: string;
  mobile: string;
  district: string;
  state: string;
  locality: string;
  unit: Unit;
}
export interface Session {
  id: string;
  perspective: Perspective;
  profile: Profile;
}
export interface InterestRequest {
  id: string;
  propertyId: string;
  buyer: string;
  status: "Pending" | "Accepted" | "Rejected" | "Withdrawn" | "Closed";
  created: string;
}
export interface Message {
  id: string;
  sender: string;
  text: string;
  time: string;
  sentAt?: number;
}
export interface Offer {
  id: string;
  author: string;
  area: number;
  unit: Unit;
  price: number;
  status: "Pending" | "Accepted" | "Rejected" | "Withdrawn";
}
export interface Conversation {
  id: string;
  requestId: string;
  propertyId: string;
  buyer: string;
  seller: string;
  closed: boolean;
  messages: Message[];
  offers: Offer[];
}
export interface Deal {
  id: string;
  conversationId: string;
  propertyId: string;
  buyer: string;
  seller: string;
  area: number;
  unit: Unit;
  price: number;
  buyerConfirmed: boolean;
  sellerConfirmed: boolean;
  buyerPaid: boolean;
  sellerPaid: boolean;
  buyerRefund: boolean;
  sellerRefund: boolean;
  cancelled: boolean;
  refundStatus: "None" | "Awaiting Other Party’s Refund Request" | "Processed";
}
export interface Notice {
  id: string;
  recipient: string;
  title: string;
  detail: string;
  read: boolean;
  target: "requests" | "messages" | "deals" | "my-listings";
}
export interface MockState {
  session: Session | null;
  profiles?: Record<string, Profile>;
  notificationPreferences?: Record<string, boolean>;
  location: string;
  unit: Unit;
  properties: Property[];
  propertyBoundaries?: Record<string, Boundary>;
  saved: Record<string, string[]>;
  recentlyViewed?: Record<string, string[]>;
  requests: InterestRequest[];
  conversations: Conversation[];
  deals: Deal[];
  notices: Notice[];
  support: { id: string; reason: string }[];
}
