import { useEffect, useRef, useState } from "react";
import {
  MapContainer,
  TileLayer,
  Circle,
  CircleMarker,
  GeoJSON,
  Polygon,
  Tooltip,
  useMap,
  useMapEvents,
} from "react-leaflet";
import L from "leaflet";
import "leaflet-draw";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { Boundary, Coordinates } from "@/services/types";
function BoundaryEditor({
  boundary,
  onBoundary,
}: {
  boundary: Boundary | null;
  onBoundary: (boundary: Boundary | null) => void;
}) {
  const map = useMap();
  useEffect(() => {
    const group = new L.FeatureGroup();
    if (boundary) L.geoJSON(boundary).eachLayer((layer) => group.addLayer(layer));
    map.addLayer(group);
    const edit = { featureGroup: group, poly: { allowIntersection: false } };
    const control = new L.Control.Draw({
      edit,
      draw: {
        polygon: false,
        polyline: false,
        circle: false,
        rectangle: false,
        marker: false,
        circlemarker: false,
      },
    });
    map.addControl(control);
    const save = () => {
      const layer = group.getLayers().at(-1);
      if (layer instanceof L.Polygon) {
        const geo = layer.toGeoJSON();
        onBoundary(geo.geometry as Boundary);
      } else onBoundary(null);
    };
    map.on("draw:edited", save);
    map.on("draw:deleted", save);
    return () => {
      map.off("draw:edited", save);
      map.off("draw:deleted", save);
      map.removeControl(control);
      map.removeLayer(group);
    };
  }, [map, onBoundary, boundary]);
  return null;
}
function BoundaryClicks({ onPoint }: { onPoint: (point: Coordinates) => void }) {
  useMapEvents({ click: ({ latlng }) => onPoint([latlng.lat, latlng.lng]) });
  return null;
}
function SelectedCenter({
  onChange,
  exact,
}: {
  onChange: (center: Coordinates) => void;
  exact: boolean;
}) {
  const map = useMap();
  useEffect(() => {
    const moved = () => {
      const center = map.getCenter().wrap();
      onChange(
        exact
          ? [center.lat, center.lng]
          : [Math.round(center.lat * 10) / 10, Math.round(center.lng * 10) / 10],
      );
    };
    map.on("moveend", moved);
    return () => {
      map.off("moveend", moved);
    };
  }, [map, onChange, exact]);
  return null;
}
export default function PropertyMap({
  center,
  editable = false,
  onBoundary,
  onCenterChange,
  exactCenter = false,
  boundary = null,
  areas,
  zoom,
  showTiles = true,
}: {
  center: [number, number];
  editable?: boolean;
  onBoundary?: (boundary: Boundary | null) => void;
  onCenterChange?: (center: [number, number]) => void;
  exactCenter?: boolean;
  boundary?: Boundary | null;
  areas?: { id: string; center: Coordinates; label: string }[];
  zoom?: number;
  showTiles?: boolean;
}) {
  const [vertices, setVertices] = useState<Coordinates[] | null>(null);
  const preview = useRef<L.Polygon>(null);
  const [initialView] = useState(() =>
    (editable || exactCenter) && boundary
      ? {
          bounds: L.geoJSON(boundary).getBounds(),
          boundsOptions: { maxZoom: 17, padding: L.point(20, 20) },
        }
      : { center, zoom: zoom ?? (editable ? 14 : 11) },
  );
  function finishBoundary() {
    if (!vertices || vertices.length < 3 || !onBoundary || !preview.current) return;
    const polygon = preview.current as L.Polygon & { intersects: () => boolean };
    if (
      polygon.intersects() ||
      !L.GeometryUtil.geodesicArea(vertices.map(([lat, lng]) => ({ lat, lng })))
    ) {
      toast.error("Choose a boundary with an area and no crossing edges.");
      return;
    }
    const { geometry } = polygon.toGeoJSON();
    if (geometry.type !== "Polygon") return;
    onBoundary(geometry);
    setVertices(null);
  }
  return (
    <>
      <div className="map-container">
        <MapContainer {...initialView} scrollWheelZoom={false} doubleClickZoom={!editable}>
          {showTiles && (
            <TileLayer
              attribution={
                '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
              }
              url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
          )}
          {onCenterChange && <SelectedCenter onChange={onCenterChange} exact={exactCenter} />}
          {exactCenter && <CircleMarker center={center} radius={6} interactive={false} />}
          {vertices ? (
            <>
              <BoundaryClicks
                onPoint={(point) =>
                  setVertices((previous) =>
                    previous && !previous.some(([lat, lng]) => lat === point[0] && lng === point[1])
                      ? [...previous, point]
                      : previous,
                  )
                }
              />
              {vertices.map((point) => (
                <CircleMarker key={point.join(",")} center={point} radius={4} interactive={false} />
              ))}
              <Polygon ref={preview} positions={vertices} interactive={false} />
            </>
          ) : editable && onBoundary ? (
            <BoundaryEditor boundary={boundary} onBoundary={onBoundary} />
          ) : boundary && exactCenter ? (
            <GeoJSON data={boundary} />
          ) : areas ? (
            areas.map((area) => (
              <Circle key={area.id} center={area.center} radius={2200}>
                <Tooltip>{area.label}</Tooltip>
              </Circle>
            ))
          ) : !exactCenter ? (
            <Circle center={center} radius={2200} />
          ) : null}
        </MapContainer>
      </div>
      {editable && onBoundary && (
        <div className="actions mt-3">
          {vertices ? (
            <>
              <Button
                type="button"
                size="sm"
                disabled={vertices.length < 3}
                onClick={finishBoundary}
              >
                Finish drawing
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => setVertices(null)}>
                Cancel drawing
              </Button>
              <span className="text-xs text-muted-foreground">
                Tap or click each corner on the map.
              </span>
            </>
          ) : (
            <Button type="button" variant="outline" size="sm" onClick={() => setVertices([])}>
              Draw a polygon
            </Button>
          )}
        </div>
      )}
    </>
  );
}
