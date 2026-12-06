import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const maps = vi.hoisted(() => ({
  setCenter: vi.fn(),
  addCircle: vi.fn(),
  setOptions: vi.fn(),
  load: vi.fn(),
}));

vi.mock("@googlemaps/js-api-loader", () => ({
  setOptions: maps.setOptions,
  importLibrary: maps.load,
}));

vi.mock("@/components/marketplace/map", () => ({
  default: () => <div>OpenStreetMap fallback</div>,
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  vi.resetModules();
});

it("uses the fallback without loading Google when the browser key is absent", async () => {
  vi.stubEnv("VITE_GOOGLE_MAPS_API_KEY", "");
  const { default: CatalogMap } = await import("@/components/marketplace/catalog-map");
  render(<CatalogMap center={[23.6, 85.5]} />);
  expect(screen.getByText("OpenStreetMap fallback")).toBeInTheDocument();
  expect(maps.load).not.toHaveBeenCalled();
});

it("centers Google Maps on public listing coordinates and falls back if authorization fails", async () => {
  vi.stubEnv("VITE_GOOGLE_MAPS_API_KEY", "maps-test-key");
  maps.load.mockResolvedValue({
    Map: class {
      setCenter = maps.setCenter;
      setZoom() {}
      addListener() {
        return { remove() {} };
      }
    },
    InfoWindow: class {
      close() {}
    },
    Circle: class {
      constructor(options: google.maps.CircleOptions) {
        maps.addCircle(options);
      }
      addListener() {
        return { remove() {} };
      }
      setMap() {}
    },
  });

  const { default: CatalogMap } = await import("@/components/marketplace/catalog-map");
  render(
    <CatalogMap
      center={[23.45, 85.32]}
      areas={[{ id: "listing-1", center: [23.6, 85.5], label: "Example listing" }]}
    />,
  );

  await waitFor(() => expect(maps.setCenter).toHaveBeenCalledWith({ lat: 23.6, lng: 85.5 }));
  expect(maps.setCenter).not.toHaveBeenCalledWith({ lat: 23.45, lng: 85.32 });
  expect(maps.addCircle).toHaveBeenCalledWith(
    expect.objectContaining({ center: { lat: 23.6, lng: 85.5 }, radius: 2200 }),
  );
  const { gm_authFailure } = window as Window & { gm_authFailure?: () => void };
  expect(gm_authFailure).toBeTypeOf("function");
  act(() => gm_authFailure?.());
  expect(screen.getByText("OpenStreetMap fallback")).toBeInTheDocument();
});
