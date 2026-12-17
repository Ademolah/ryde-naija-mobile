import { useEffect, useRef } from "react";
import { Platform, StyleSheet, View } from "react-native";
import MapView, { Marker, Polyline, PROVIDER_DEFAULT } from "react-native-maps";
import { Bike, MapPin } from "lucide-react-native";

export interface Coordinate {
  lat: number;
  lng: number;
}

export interface NearbyCourierMarker {
  riderProfileId: string;
  lat: number;
  lng: number;
}

interface LiveMapProps {
  pickup?: Coordinate;
  dropoff?: Coordinate;
  riderLocation?: Coordinate | null;
  nearbyCouriers?: NearbyCourierMarker[];
  height?: number;
}

// Clean, low-clutter silver map theme (matches Rydenaija editorial aesthetic)
const MINIMAL_MAP_STYLE = [
  { elementType: "geometry", stylers: [{ color: "#F8FAFC" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#64748B" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#FFFFFF" }] },
  { featureType: "road", elementType: "geometry", stylers: [{ color: "#FFFFFF" }] },
  { featureType: "road", elementType: "geometry.stroke", stylers: [{ color: "#E2E8F0" }] },
  { featureType: "road.highway", elementType: "geometry", stylers: [{ color: "#E2E8F0" }] },
  { featureType: "water", elementType: "geometry", stylers: [{ color: "#E2E8F0" }] },
  { featureType: "poi", stylers: [{ visibility: "off" }] },
  { featureType: "transit", stylers: [{ visibility: "off" }] },
];

// Default center: Lagos (Lekki / Victoria Island corridor)
const DEFAULT_CENTER = {
  latitude: 6.4541,
  longitude: 3.4246,
  latitudeDelta: 0.08,
  longitudeDelta: 0.08,
};

export function LiveMap({
  pickup,
  dropoff,
  riderLocation,
  nearbyCouriers = [],
  height = 320,
}: LiveMapProps) {
  const mapRef = useRef<MapView | null>(null);

  useEffect(() => {
    const points: Array<{ latitude: number; longitude: number }> = [];
    if (pickup) points.push({ latitude: pickup.lat, longitude: pickup.lng });
    if (dropoff) points.push({ latitude: dropoff.lat, longitude: dropoff.lng });
    if (riderLocation) {
      points.push({ latitude: riderLocation.lat, longitude: riderLocation.lng });
    }

    if (points.length >= 2 && mapRef.current) {
      mapRef.current.fitToCoordinates(points, {
        edgePadding: { top: 64, right: 48, bottom: 64, left: 48 },
        animated: true,
      });
    } else if (points.length === 1 && mapRef.current) {
      mapRef.current.animateToRegion(
        {
          latitude: points[0].latitude,
          longitude: points[0].longitude,
          latitudeDelta: 0.04,
          longitudeDelta: 0.04,
        },
        400
      );
    }
  }, [pickup, dropoff, riderLocation]);

  return (
    <View
      style={{ height }}
      className="w-full overflow-hidden rounded-3xl border border-surface-border bg-surface-subtle"
    >
      <MapView
        ref={mapRef}
        provider={PROVIDER_DEFAULT}
        style={StyleSheet.absoluteFill}
        initialRegion={DEFAULT_CENTER}
        customMapStyle={Platform.OS === "android" ? MINIMAL_MAP_STYLE : undefined}
        showsCompass={false}
        showsMyLocationButton={false}
        toolbarEnabled={false}
        >

        {/* Clean straight dashed connector line between pickup and drop-off */}
        {pickup && dropoff ? (
          <Polyline
            coordinates={[
              { latitude: pickup.lat, longitude: pickup.lng },
              { latitude: dropoff.lat, longitude: dropoff.lng },
            ]}
            strokeColor="#0B0F19"
            strokeWidth={2.5}
            lineDashPattern={[6, 6]}
          />
        ) : null}

        {/* Pickup Marker */}
        {pickup ? (
          <Marker
            coordinate={{ latitude: pickup.lat, longitude: pickup.lng }}
            tracksViewChanges={false}
          >
            <View className="w-8 h-8 rounded-full bg-emerald-brand border-2 border-surface items-center justify-center">
              <MapPin size={15} color="#FFFFFF" strokeWidth={2.4} />
            </View>
          </Marker>
        ) : null}

        {/* Drop-off Marker */}
        {dropoff ? (
          <Marker
            coordinate={{ latitude: dropoff.lat, longitude: dropoff.lng }}
            tracksViewChanges={false}
          >
            <View className="w-8 h-8 rounded-full bg-obsidian border-2 border-surface items-center justify-center">
              <MapPin size={15} color="#FFFFFF" strokeWidth={2.4} />
            </View>
          </Marker>
        ) : null}

        {/* Nearby Online Riders */}
        {nearbyCouriers.map((c) => (
          <Marker
            key={c.riderProfileId}
            coordinate={{ latitude: c.lat, longitude: c.lng }}
            tracksViewChanges={false}
          >
            <View className="w-7 h-7 rounded-full bg-surface border border-surface-border items-center justify-center">
              <Bike size={13} color="#0B0F19" strokeWidth={2} />
            </View>
          </Marker>
        ))}

        {/* Assigned Live Moving Rider */}
        {riderLocation ? (
          <Marker
            coordinate={{
              latitude: riderLocation.lat,
              longitude: riderLocation.lng,
            }}
            tracksViewChanges={false}
          >
            <View className="w-10 h-10 rounded-full bg-obsidian border-2 border-emerald-brand items-center justify-center">
              <Bike size={18} color="#FFFFFF" strokeWidth={2.2} />
            </View>
          </Marker>
        ) : null}
      </MapView>
    </View>
  );
}