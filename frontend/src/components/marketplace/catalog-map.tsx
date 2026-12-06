import { importLibrary, setOptions } from "@googlemaps/js-api-loader";
import { useEffect, useRef, useState } from "react";
import type { Coordinates } from "@/services/types";
import PropertyMap from "./map";

type ListingArea = { id: string; center: Coordinates; label: string };
type CatalogMapProps = { center: Coordinates; areas?: ListingArea[] };

const apiKey = import.meta.env["VITE_GOOGLE_MAPS_API_KEY"]?.trim();
const authFailureEvent = "propown-google-maps-auth-failure";
const indiaCenter: Coordinates = [22.8, 79];
let mapsLibrary: Promise<google.maps.MapsLibrary> | undefined;
let authFailed = false;

function loadMaps(key: string) {
  if (!mapsLibrary) {
    const browser = window as Window & { gm_authFailure?: () => void };
    browser.gm_authFailure = () => {
      authFailed = true;
      window.dispatchEvent(new Event(authFailureEvent));
    };
    setOptions({ key, v: "quarterly", region: "IN", authReferrerPolicy: "origin" });
    mapsLibrary = importLibrary("maps");
  }
  return mapsLibrary;
}

function GoogleCatalogMap({
  apiKey,
  center,
  areas,
  onFailure,
}: CatalogMapProps & { apiKey: string; onFailure: (failed: boolean) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const [instance, setInstance] = useState<{
    map: google.maps.Map;
    library: google.maps.MapsLibrary;
  }>();
  const [lat, lng] = areas ? (areas[0]?.center ?? indiaCenter) : center;
  const zoom = areas?.length === 0 ? 5 : 11;

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    if (authFailed) {
      onFailure(true);
      return;
    }

    let active = true;
    let firstTiles: google.maps.MapsEventListener | undefined;
    const fail = () => onFailure(true);
    const timeout = window.setTimeout(fail, 12_000);
    window.addEventListener(authFailureEvent, fail);
    void loadMaps(apiKey)
      .then((library) => {
        if (!active) return;
        const map = new library.Map(element, {
          gestureHandling: "cooperative",
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: false,
          clickableIcons: false,
        });
        firstTiles = map.addListener("tilesloaded", () => {
          window.clearTimeout(timeout);
          firstTiles?.remove();
        });
        setInstance({ map, library });
      })
      .catch(() => {
        if (active) fail();
      });

    return () => {
      active = false;
      window.clearTimeout(timeout);
      window.removeEventListener(authFailureEvent, fail);
      firstTiles?.remove();
      element.replaceChildren();
    };
  }, [apiKey, onFailure]);

  useEffect(() => {
    instance?.map.setCenter({ lat, lng });
    instance?.map.setZoom(zoom);
  }, [instance, lat, lng, zoom]);

  useEffect(() => {
    if (!instance) return;
    const { map, library } = instance;
    const label = new library.InfoWindow();
    const overlays = (areas ?? [{ center: [lat, lng] as Coordinates, label: "" }]).map((area) => {
      const position = { lat: area.center[0], lng: area.center[1] };
      const circle = new library.Circle({
        map,
        center: position,
        radius: 2200,
        clickable: Boolean(area.label),
        strokeColor: "#226849",
        strokeOpacity: 0.9,
        strokeWeight: 2,
        fillColor: "#3b9a72",
        fillOpacity: 0.25,
      });
      const click = circle.addListener("click", () => {
        const title = document.createElement("span");
        title.textContent = area.label;
        label.setContent(title);
        label.setPosition(position);
        label.open({ map, shouldFocus: false });
      });
      return { circle, click };
    });
    return () => {
      label.close();
      for (const { circle, click } of overlays) {
        click.remove();
        circle.setMap(null);
      }
    };
  }, [instance, areas, lat, lng]);

  return (
    <div className="map-container">
      <div className="h-full w-full" ref={host} />
    </div>
  );
}

export default function CatalogMap(props: CatalogMapProps) {
  const [failed, setFailed] = useState(false);
  if (apiKey && !failed) {
    return <GoogleCatalogMap {...props} apiKey={apiKey} onFailure={setFailed} />;
  }
  return <PropertyMap key={props.center.join(",")} {...props} />;
}
