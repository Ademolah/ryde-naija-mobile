import { useCallback, useEffect, useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import MapView, { Marker, Polyline, PROVIDER_DEFAULT } from "react-native-maps";
import Svg, { Polygon } from "react-native-svg";
import {
  Bike,
  MapPin,
  Motorbike,
  Navigation,
  Truck,
  Van,
} from "lucide-react-native";

export type MapVehicleClass = "BIKE" | "MINI_VAN" | "TRUCK";
export type MapBikeType = "MOTORCYCLE" | "BICYCLE";
type VehicleIconKey = "bicycle" | "motorbike" | "van" | "truck" | "navigation";

export interface Coordinate {
  lat: number;
  lng: number;
}

export interface NearbyCourierMarker {
  riderProfileId: string;
  lat: number;
  lng: number;
  vehicleClass?: MapVehicleClass;
  bikeType?: MapBikeType | null;
}

interface LiveMapProps {
  pickup?: Coordinate;
  dropoff?: Coordinate;
  riderLocation?: Coordinate | null;
  riderHeading?: number;
  riderVehicleClass?: MapVehicleClass;
  riderBikeType?: MapBikeType | null;
  nearbyCouriers?: NearbyCourierMarker[];
  height?: number;
  fullBleed?: boolean;
  theme?: "light" | "dark";
  activeLeg?: "pickup" | "dropoff";
  edgeBottomInset?: number;
  edgeTopInset?: number;
  showRecenter?: boolean;
}

function resolveVehicleIconKey(
  vehicleClass?: MapVehicleClass,
  bikeType?: MapBikeType | null
): VehicleIconKey {
  if (vehicleClass === "MINI_VAN") return "van";
  if (vehicleClass === "TRUCK") return "truck";
  if (vehicleClass === "BIKE") {
    return bikeType === "BICYCLE" ? "bicycle" : "motorbike";
  }
  return "navigation";
}

function VehicleIcon({
  kind,
  size,
  color,
  strokeWidth = 2.1,
}: {
  kind: VehicleIconKey;
  size: number;
  color: string;
  strokeWidth?: number;
}) {
  switch (kind) {
    case "bicycle":
      return <Bike size={size} color={color} strokeWidth={strokeWidth} />;
    case "motorbike":
      return <Motorbike size={size} color={color} strokeWidth={strokeWidth} />;
    case "van":
      return <Van size={size} color={color} strokeWidth={strokeWidth} />;
    case "truck":
      return <Truck size={size} color={color} strokeWidth={strokeWidth} />;
    default:
      return (
        <Navigation
          size={Math.max(11, size - 3)}
          color={color}
          fill={color}
          strokeWidth={2}
        />
      );
  }
}

// inDrive-inspired twilight dark theme (Android Google Maps)
const INDRIVE_DARK_MAP_STYLE = [
  { elementType: "geometry", stylers: [{ color: "#222730" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#9AA6B5" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#1A1E26" }] },
  {
    featureType: "administrative.locality",
    elementType: "labels.text.fill",
    stylers: [{ color: "#D5DDE7" }],
  },
  {
    featureType: "administrative.neighborhood",
    elementType: "labels.text.fill",
    stylers: [{ color: "#BAC5D3" }],
  },
  {
    featureType: "landscape.natural",
    elementType: "geometry",
    stylers: [{ color: "#1F252D" }],
  },
  {
    featureType: "landscape.man_made",
    elementType: "geometry.fill",
    stylers: [{ color: "#2B313C" }],
  },
  {
    featureType: "landscape.man_made",
    elementType: "geometry.stroke",
    stylers: [{ color: "#495260" }],
  },
  {
    featureType: "poi.park",
    elementType: "geometry",
    stylers: [{ color: "#1F352E" }],
  },
  {
    featureType: "poi",
    elementType: "labels",
    stylers: [{ visibility: "off" }],
  },
  {
    featureType: "water",
    elementType: "geometry",
    stylers: [{ color: "#1A6E9E" }],
  },
  {
    featureType: "water",
    elementType: "labels.text.fill",
    stylers: [{ color: "#7CC4EA" }],
  },
  {
    featureType: "water",
    elementType: "labels.text.stroke",
    stylers: [{ color: "#142636" }],
  },
  {
    featureType: "road.local",
    elementType: "geometry.fill",
    stylers: [{ color: "#353D49" }],
  },
  {
    featureType: "road.local",
    elementType: "geometry.stroke",
    stylers: [{ color: "#1B2028" }],
  },
  {
    featureType: "road.arterial",
    elementType: "geometry.fill",
    stylers: [{ color: "#414B59" }],
  },
  {
    featureType: "road.arterial",
    elementType: "geometry.stroke",
    stylers: [{ color: "#1C212A" }],
  },
  {
    featureType: "road.highway",
    elementType: "geometry.fill",
    stylers: [{ color: "#7C6536" }],
  },
  {
    featureType: "road.highway",
    elementType: "geometry.stroke",
    stylers: [{ color: "#46391F" }],
  },
  {
    featureType: "road.highway.controlled_access",
    elementType: "geometry.fill",
    stylers: [{ color: "#8E7239" }],
  },
  {
    featureType: "road.highway.controlled_access",
    elementType: "geometry.stroke",
    stylers: [{ color: "#4A3B1E" }],
  },
  {
    featureType: "road",
    elementType: "labels.text.fill",
    stylers: [{ color: "#CBD5E1" }],
  },
  {
    featureType: "road",
    elementType: "labels.text.stroke",
    stylers: [{ color: "#1A1E26" }],
  },
  {
    featureType: "transit",
    stylers: [{ visibility: "off" }],
  },
];

// Crisp daylight theme with matching building depth and water contrast
const INDRIVE_LIGHT_MAP_STYLE = [
  { elementType: "geometry", stylers: [{ color: "#EEF2F6" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#334155" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#FFFFFF" }] },
  {
    featureType: "landscape.man_made",
    elementType: "geometry.fill",
    stylers: [{ color: "#E2E8F0" }],
  },
  {
    featureType: "landscape.man_made",
    elementType: "geometry.stroke",
    stylers: [{ color: "#CBD5E1" }],
  },
  {
    featureType: "poi.park",
    elementType: "geometry",
    stylers: [{ color: "#BBF7D0" }],
  },
  {
    featureType: "poi",
    elementType: "labels",
    stylers: [{ visibility: "off" }],
  },
  {
    featureType: "water",
    elementType: "geometry",
    stylers: [{ color: "#7DD3FC" }],
  },
  {
    featureType: "water",
    elementType: "labels.text.fill",
    stylers: [{ color: "#0369A1" }],
  },
  {
    featureType: "road.local",
    elementType: "geometry.fill",
    stylers: [{ color: "#FFFFFF" }],
  },
  {
    featureType: "road.local",
    elementType: "geometry.stroke",
    stylers: [{ color: "#DCE3EC" }],
  },
  {
    featureType: "road.arterial",
    elementType: "geometry.fill",
    stylers: [{ color: "#FFFFFF" }],
  },
  {
    featureType: "road.arterial",
    elementType: "geometry.stroke",
    stylers: [{ color: "#CBD5E1" }],
  },
  {
    featureType: "road.highway",
    elementType: "geometry.fill",
    stylers: [{ color: "#FCD34D" }],
  },
  {
    featureType: "road.highway",
    elementType: "geometry.stroke",
    stylers: [{ color: "#D97706" }],
  },
  {
    featureType: "transit",
    stylers: [{ visibility: "off" }],
  },
];

// Default center: Lagos (Lekki / Victoria Island corridor)
const DEFAULT_CENTER = {
  latitude: 6.4541,
  longitude: 3.4246,
  latitudeDelta: 0.06,
  longitudeDelta: 0.06,
};

function useBriefMarkerTracking(triggerKey: string | boolean): boolean {
  const [tracking, setTracking] = useState(Boolean(triggerKey));

  useEffect(() => {
    if (!triggerKey) {
      setTracking(false);
      return;
    }
    setTracking(true);
    const timer = setTimeout(() => {
      setTracking(false);
    }, 350);
    return () => clearTimeout(timer);
  }, [triggerKey]);

  return tracking;
}

function NearbyCourierPin({
  courier,
  isDark,
}: {
  courier: NearbyCourierMarker;
  isDark: boolean;
}) {
  const iconKey = resolveVehicleIconKey(courier.vehicleClass, courier.bikeType);
  const tracksChanges = useBriefMarkerTracking(
    `${courier.riderProfileId}-${iconKey}`
  );

  return (
    <Marker
      coordinate={{ latitude: courier.lat, longitude: courier.lng }}
      anchor={{ x: 0.5, y: 0.5 }}
      tracksViewChanges={tracksChanges}
    >
      <View
        style={[
          styles.nearbyPuck,
          {
            backgroundColor: isDark ? "#1D2128" : "#FFFFFF",
            borderColor: isDark ? "#475569" : "#CBD5E1",
          },
        ]}
      >
        <VehicleIcon
          kind={iconKey}
          size={14}
          color={isDark ? "#E2E8F0" : "#0B0F19"}
          strokeWidth={2.1}
        />
      </View>
    </Marker>
  );
}

export function LiveMap({
  pickup,
  dropoff,
  riderLocation,
  riderHeading,
  riderVehicleClass,
  riderBikeType,
  nearbyCouriers = [],
  height,
  fullBleed = false,
  theme = "light",
  activeLeg = "pickup",
  edgeBottomInset = 0,
  edgeTopInset = 0,
  showRecenter,
}: LiveMapProps) {
  const mapRef = useRef<MapView | null>(null);
  const lastFitKeyRef = useRef<string | null>(null);
  const isDark = theme === "dark";

  const riderIconKey = resolveVehicleIconKey(riderVehicleClass, riderBikeType);
  const hasValidHeading =
    typeof riderHeading === "number" && Number.isFinite(riderHeading);
  const hasRider = Boolean(riderLocation);

  // Brief rasterization window so Android Google Maps captures SVG icons cleanly, then caches them
  const vehicleTracksChanges = useBriefMarkerTracking(
    hasRider ? `puck-${riderIconKey}` : false
  );
  const pointerTracksChanges = useBriefMarkerTracking(
    hasRider && hasValidHeading
  );

  const fitMap = useCallback(() => {
    const points: Array<{ latitude: number; longitude: number }> = [];
    if (activeLeg === "pickup" && pickup) {
      points.push({ latitude: pickup.lat, longitude: pickup.lng });
    }
    if (dropoff) {
      points.push({ latitude: dropoff.lat, longitude: dropoff.lng });
    }
    if (riderLocation) {
      points.push({ latitude: riderLocation.lat, longitude: riderLocation.lng });
    }
    if (points.length === 0 && pickup) {
      points.push({ latitude: pickup.lat, longitude: pickup.lng });
    }

    if (!mapRef.current) return;

    if (points.length >= 2) {
      mapRef.current.fitToCoordinates(points, {
        edgePadding: {
          top: fullBleed ? 96 : 56,
          right: 52,
          bottom: fullBleed ? 72 : 56,
          left: 52,
        },
        animated: true,
      });
    } else if (points.length === 1) {
      mapRef.current.animateToRegion(
        {
          latitude: points[0].latitude,
          longitude: points[0].longitude,
          latitudeDelta: 0.025,
          longitudeDelta: 0.025,
        },
        400
      );
    }
  }, [activeLeg, pickup, dropoff, riderLocation, fullBleed]);

  // Refit only when coordinates appear/change or the leg flips — never fight user pans on 4s GPS ticks
  const fitKey = [
    activeLeg,
    pickup ? `${pickup.lat.toFixed(4)},${pickup.lng.toFixed(4)}` : "",
    dropoff ? `${dropoff.lat.toFixed(4)},${dropoff.lng.toFixed(4)}` : "",
    riderLocation ? "has-rider" : "no-rider",
  ].join("|");

  useEffect(() => {
    if (lastFitKeyRef.current === fitKey) return;
    lastFitKeyRef.current = fitKey;
    fitMap();
  }, [fitKey, fitMap]);

  const activeTarget = activeLeg === "dropoff" ? dropoff : pickup;
  const shouldShowRecenter = showRecenter ?? fullBleed;

  return (
    <View
      style={[
        height !== undefined ? { height } : { flex: 1 },
        { backgroundColor: isDark ? "#222730" : "#EEF2F6" },
      ]}
      className={
        fullBleed
          ? "w-full overflow-hidden"
          : "w-full overflow-hidden rounded-3xl border border-surface-border"
      }
    >
      <MapView
        ref={mapRef}
        provider={PROVIDER_DEFAULT}
        style={StyleSheet.absoluteFill}
        initialRegion={DEFAULT_CENTER}
        userInterfaceStyle={theme}
        customMapStyle={
          Platform.OS === "android"
            ? isDark
              ? INDRIVE_DARK_MAP_STYLE
              : INDRIVE_LIGHT_MAP_STYLE
            : undefined
        }
        mapPadding={
          edgeBottomInset > 0 || edgeTopInset > 0
            ? {
                top: edgeTopInset,
                right: 0,
                bottom: edgeBottomInset,
                left: 0,
              }
            : undefined
        }
        showsCompass={false}
        showsMyLocationButton={false}
        showsBuildings
        toolbarEnabled={false}
      >
        {/* Base Pickup -> Dropoff Corridor */}
        {pickup && dropoff ? (
          <>
            <Polyline
              coordinates={[
                { latitude: pickup.lat, longitude: pickup.lng },
                { latitude: dropoff.lat, longitude: dropoff.lng },
              ]}
              strokeColor={
                isDark ? "rgba(15, 23, 42, 0.7)" : "rgba(255, 255, 255, 0.85)"
              }
              strokeWidth={activeLeg === "pickup" ? 8 : 5}
              lineCap="round"
              lineJoin="round"
            />
            <Polyline
              coordinates={[
                { latitude: pickup.lat, longitude: pickup.lng },
                { latitude: dropoff.lat, longitude: dropoff.lng },
              ]}
              strokeColor={
                activeLeg === "pickup"
                  ? isDark
                    ? "#F8FAFC"
                    : "#0B0F19"
                  : isDark
                    ? "rgba(148, 163, 184, 0.45)"
                    : "#94A3B8"
              }
              strokeWidth={activeLeg === "pickup" ? 4 : 2.5}
              lineDashPattern={activeLeg === "dropoff" ? [6, 8] : undefined}
              lineCap="round"
              lineJoin="round"
            />
          </>
        ) : null}

        {/* Active Rider Approach / Navigation Line */}
        {riderLocation && activeTarget ? (
          <>
            <Polyline
              coordinates={[
                { latitude: riderLocation.lat, longitude: riderLocation.lng },
                { latitude: activeTarget.lat, longitude: activeTarget.lng },
              ]}
              strokeColor="rgba(16, 185, 129, 0.28)"
              strokeWidth={10}
              lineCap="round"
              lineJoin="round"
            />
            <Polyline
              coordinates={[
                { latitude: riderLocation.lat, longitude: riderLocation.lng },
                { latitude: activeTarget.lat, longitude: activeTarget.lng },
              ]}
              strokeColor="#10B981"
              strokeWidth={4}
              lineDashPattern={activeLeg === "pickup" ? [8, 6] : undefined}
              lineCap="round"
              lineJoin="round"
            />
          </>
        ) : null}

        {/* Pickup Anchor Marker */}
        {pickup ? (
          <Marker
            coordinate={{ latitude: pickup.lat, longitude: pickup.lng }}
            anchor={{ x: 0.5, y: 0.5 }}
            tracksViewChanges={false}
          >
            <View
              style={{
                width: 24,
                height: 24,
                borderRadius: 12,
                backgroundColor: isDark
                  ? "rgba(59, 130, 246, 0.24)"
                  : "rgba(5, 150, 105, 0.22)",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <View
                style={{
                  width: 14,
                  height: 14,
                  borderRadius: 7,
                  backgroundColor: isDark ? "#3B82F6" : "#059669",
                  borderWidth: 2.5,
                  borderColor: "#FFFFFF",
                }}
              />
            </View>
          </Marker>
        ) : null}

        {/* Drop-off Marker */}
        {dropoff ? (
          <Marker
            coordinate={{ latitude: dropoff.lat, longitude: dropoff.lng }}
            anchor={{ x: 0.5, y: 0.9 }}
            tracksViewChanges={false}
          >
            <View style={{ alignItems: "center" }}>
              <View
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 19,
                  backgroundColor: isDark ? "#FFFFFF" : "#0B0F19",
                  borderWidth: 3,
                  borderColor: isDark ? "#1B1F26" : "#FFFFFF",
                  alignItems: "center",
                  justifyContent: "center",
                  elevation: 6,
                }}
              >
                <MapPin
                  size={17}
                  color={isDark ? "#111827" : "#FFFFFF"}
                  strokeWidth={2.5}
                />
              </View>
              <View
                style={{
                  width: 3,
                  height: 8,
                  backgroundColor: isDark ? "#FFFFFF" : "#0B0F19",
                  borderBottomLeftRadius: 2,
                  borderBottomRightRadius: 2,
                }}
              />
            </View>
          </Marker>
        ) : null}

        {/* Nearby Online Riders */}
        {nearbyCouriers.map((c) => (
          <NearbyCourierPin
            key={`${c.riderProfileId}-${resolveVehicleIconKey(c.vehicleClass, c.bikeType)}`}
            courier={c}
            isDark={isDark}
          />
        ))}

        {/* Orbiting Direction Arrow (rotates smoothly with GPS heading) */}
        {riderLocation && hasValidHeading ? (
          <Marker
            key="rider-heading-pointer"
            coordinate={{
              latitude: riderLocation.lat,
              longitude: riderLocation.lng,
            }}
            anchor={{ x: 0.5, y: 0.5 }}
            rotation={riderHeading}
            flat
            zIndex={9}
            tracksViewChanges={pointerTracksChanges}
          >
            <View style={styles.pointerFrame} pointerEvents="none">
              <Svg width={64} height={64} viewBox="0 0 64 64">
                <Polygon
                  points="32,2 25,13 39,13"
                  fill="#10B981"
                  stroke="#FFFFFF"
                  strokeWidth={1.5}
                  strokeLinejoin="round"
                />
              </Svg>
            </View>
          </Marker>
        ) : null}

        {/* Upright Vehicle Marker (stays readable at every compass heading) */}
        {riderLocation ? (
          <Marker
            key={`rider-puck-${riderIconKey}`}
            coordinate={{
              latitude: riderLocation.lat,
              longitude: riderLocation.lng,
            }}
            anchor={{ x: 0.5, y: 0.5 }}
            zIndex={10}
            tracksViewChanges={vehicleTracksChanges}
          >
            <View style={styles.riderHalo}>
              <View style={styles.riderPuck}>
                <VehicleIcon
                  kind={riderIconKey}
                  size={19}
                  color="#FFFFFF"
                  strokeWidth={2.1}
                />
              </View>
            </View>
          </Marker>
        ) : null}
      </MapView>

      {/* Floating Recenter Button */}
      {shouldShowRecenter ? (
        <Pressable
          onPress={fitMap}
          accessibilityLabel="Recenter map"
          style={[
            styles.recenterButton,
            {
              bottom: edgeBottomInset + 16,
              backgroundColor: isDark ? "#1D2128" : "#FFFFFF",
              borderColor: isDark ? "rgba(255,255,255,0.14)" : "#E2E8F0",
            },
          ]}
        >
          <Navigation
            size={18}
            color={isDark ? "#FFFFFF" : "#0B0F19"}
            strokeWidth={2.2}
          />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  nearbyPuck: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    elevation: 3,
    shadowColor: "#000000",
    shadowOpacity: 0.16,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
  },
  pointerFrame: {
    width: 64,
    height: 64,
    alignItems: "center",
    justifyContent: "center",
  },
  riderHalo: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "rgba(16, 185, 129, 0.22)",
    alignItems: "center",
    justifyContent: "center",
  },
  riderPuck: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "#0B0F19",
    borderWidth: 2.5,
    borderColor: "#10B981",
    alignItems: "center",
    justifyContent: "center",
    elevation: 6,
    shadowColor: "#000000",
    shadowOpacity: 0.28,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  recenterButton: {
    position: "absolute",
    right: 16,
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    elevation: 6,
    shadowColor: "#000000",
    shadowOpacity: 0.28,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
});
